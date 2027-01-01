import type { Pool } from "./db.js";
import { deliverDue } from "./email.js";
import { type DeliveryOptions, deliverWebhooks } from "./events.js";
import type { Payments } from "./payments.js";
import type { PluginHost } from "./plugins.js";
import type { Reconciliation } from "./reconciliation.js";

export interface Worker {
  /** Runs every job once. Useful in tests and for cron-style hosting. */
  runOnce(): Promise<void>;
  start(): void;
  /** Stops scheduling and waits for the jobs that are running. */
  stop(): Promise<void>;
  /** When each job last finished without an error. Shown on the metrics page. */
  lastSuccess(): Record<string, number>;
}

/** Every job claims its rows in the database, so any number of server instances may run workers at the same time. */
export function createWorker(o: {
  pool: Pool;
  payments: Payments;
  reconciliation: Reconciliation;
  plugins: PluginHost;
  webhooks: DeliveryOptions;
  flushUsage: () => Promise<void>;
  log: (error: unknown) => void;
}): Worker {
  let stopped = false;
  /** Repeats a job as long as it finds full batches, so a rush of orders is not handled at the speed of the timer. */
  const drain = (batch: number, run: () => Promise<number>) => async () => {
    for (let round = 0; round < 100 && !stopped; round++) if ((await run()) < batch) return;
  };
  const jobs: [name: string, everyMs: number, run: () => Promise<unknown>][] = [
    ["webhooks", 2_000, drain(20, () => deliverWebhooks(o.pool, o.webhooks))],
    ["events", 2_000, drain(50, () => o.plugins.dispatchEvents(o.pool))],
    ["emails", 5_000, drain(10, async () => (o.plugins.email ? deliverDue(o.pool, o.plugins.email) : 0))],
    ["payments", 30_000, () => o.payments.work()],
    ["expiry", 60_000, () => o.payments.expireDue()],
    ["usage", 60_000, o.flushUsage],
    ["reconciliation", 3_600_000, () => o.reconciliation.runDue()],
    ["cleanup", 3_600_000, () => cleanup(o.pool)],
  ];
  const timers = new Set<NodeJS.Timeout>();
  const running = new Set<Promise<unknown>>();
  const finished: Record<string, number> = {};
  const timed = async (name: string, run: () => Promise<unknown>) => {
    await run();
    finished[name] = Date.now();
  };
  const loop = (name: string, every: number, run: () => Promise<unknown>) => {
    // The next run is scheduled only after this one ends, so a slow job never overlaps itself.
    const timer = setTimeout(() => {
      timers.delete(timer);
      const p: Promise<unknown> = timed(name, run)
        .catch(o.log)
        .finally(() => {
          running.delete(p);
          if (!stopped) loop(name, every, run);
        });
      running.add(p);
    }, every);
    timers.add(timer);
  };
  return {
    async runOnce() {
      for (const [name, , run] of jobs) await timed(name, run);
    },
    start() {
      stopped = false;
      for (const [name, every, run] of jobs) loop(name, every, run);
      // Work that was left behind by a stopped or crashed server should not wait for the first interval.
      const first = o.payments
        .work()
        .catch(o.log)
        .finally(() => running.delete(first));
      running.add(first);
    },
    async stop() {
      stopped = true;
      for (const t of timers) clearTimeout(t);
      timers.clear();
      await Promise.all(running);
    },
    lastSuccess: () => ({ ...finished }),
  };
}

export async function cleanup(pool: Pool): Promise<void> {
  await pool.query("UPDATE carts SET status='expired' WHERE status='active' AND expires_at <= now()");
  // Carts that never led to a checkout are deleted a month after they expire.
  await pool.query(
    "DELETE FROM carts c WHERE status IN ('expired','merged') AND expires_at < now() - interval '30 days' AND NOT EXISTS (SELECT 1 FROM checkouts k WHERE k.cart_id=c.id)",
  );
  for (const table of ["sessions", "admin_sessions", "order_links"]) await pool.query(`DELETE FROM ${table} WHERE expires_at <= now()`);
  await pool.query("DELETE FROM auth_tokens WHERE expires_at < now() - interval '7 days'");
  await pool.query("DELETE FROM rate_limits WHERE reset_at <= now()");
  await pool.query(
    "DELETE FROM events e WHERE handled_at < now() - interval '30 days' AND NOT EXISTS (SELECT 1 FROM webhook_deliveries d WHERE d.event_id=e.id AND d.status='pending')",
  );
  // Sent emails only keep the recipient and the template name. Half a year is enough to answer "did I get an email?".
  await pool.query("DELETE FROM emails WHERE status<>'queued' AND next_attempt_at < now() - interval '180 days'");
  // payment_events is never cleaned up: it is what makes an old, repeated message harmless.
}
