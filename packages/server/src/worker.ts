import type { Pool } from "./db.js";
import { deliverDue } from "./email.js";
import { type DeliveryOptions, deliverWebhooks } from "./events.js";
import type { Payments } from "./payments.js";
import type { PluginHost } from "./plugins.js";

export interface Worker {
  /** Runs every job once. Useful in tests and for cron-style hosting. */
  runOnce(): Promise<void>;
  start(): void;
  /** Stops scheduling and waits for the jobs that are running. */
  stop(): Promise<void>;
}

/** Every job claims its rows in the database, so any number of server instances may run workers at the same time. */
export function createWorker(o: {
  pool: Pool;
  payments: Payments;
  plugins: PluginHost;
  webhooks: DeliveryOptions;
  log: (error: unknown) => void;
}): Worker {
  const jobs: [name: string, everyMs: number, run: () => Promise<unknown>][] = [
    ["webhooks", 2_000, () => deliverWebhooks(o.pool, o.webhooks)],
    ["events", 2_000, () => o.plugins.dispatchEvents(o.pool)],
    [
      "emails",
      5_000,
      async () => {
        if (o.plugins.email) await deliverDue(o.pool, o.plugins.email);
      },
    ],
    ["expiry", 60_000, () => o.payments.expireDue()],
    ["cleanup", 3_600_000, () => cleanup(o.pool)],
  ];
  const timers = new Set<NodeJS.Timeout>();
  const running = new Set<Promise<unknown>>();
  let stopped = false;
  const loop = (every: number, run: () => Promise<unknown>) => {
    // The next run is scheduled only after this one ends, so a slow job never overlaps itself.
    const timer = setTimeout(() => {
      timers.delete(timer);
      const p: Promise<unknown> = run()
        .catch(o.log)
        .finally(() => {
          running.delete(p);
          if (!stopped) loop(every, run);
        });
      running.add(p);
    }, every);
    timers.add(timer);
  };
  return {
    async runOnce() {
      for (const [, , run] of jobs) await run();
    },
    start() {
      stopped = false;
      for (const [, every, run] of jobs) loop(every, run);
    },
    async stop() {
      stopped = true;
      for (const t of timers) clearTimeout(t);
      timers.clear();
      await Promise.all(running);
    },
  };
}

export async function cleanup(pool: Pool): Promise<void> {
  await pool.query("UPDATE carts SET status='expired' WHERE status='active' AND expires_at <= now()");
  // Carts that never led to a checkout are deleted a month after they expire.
  await pool.query(
    "DELETE FROM carts c WHERE status IN ('expired','merged') AND expires_at < now() - interval '30 days' AND NOT EXISTS (SELECT 1 FROM checkouts k WHERE k.cart_id=c.id)",
  );
  for (const table of ["sessions", "admin_sessions"]) await pool.query(`DELETE FROM ${table} WHERE expires_at <= now()`);
  await pool.query("DELETE FROM auth_tokens WHERE expires_at < now() - interval '7 days'");
  await pool.query("DELETE FROM rate_limits WHERE reset_at <= now()");
  await pool.query(
    "DELETE FROM events e WHERE handled_at < now() - interval '30 days' AND NOT EXISTS (SELECT 1 FROM webhook_deliveries d WHERE d.event_id=e.id AND d.status='pending')",
  );
}
