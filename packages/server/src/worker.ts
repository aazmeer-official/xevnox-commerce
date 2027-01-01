import { backupAge, backupIsLate } from "./backups.js";
import type { Pool } from "./db.js";
import { deliverDue } from "./email.js";
import { type DeliveryOptions, deliverWebhooks } from "./events.js";
import type { Payments } from "./payments.js";
import { runBilling } from "./platform.js";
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
  /** Who looks after the server. Told once a day while backups that used to come stay away. */
  operatorEmail?: string;
  log: (error: unknown) => void;
}): Worker {
  let stopped = false;
  /** Repeats a job as long as it finds full batches, so a rush of orders is not handled at the speed of the timer. */
  const drain = (batch: number, run: () => Promise<number>) => async () => {
    for (let round = 0; round < 100 && !stopped; round++) if ((await run()) < batch) return;
  };
  /** Somebody who never made a backup with our script may have another way, so only a series that ends is reported. */
  async function watchBackups() {
    const hours = await backupAge(o.pool);
    if (hours === null || !backupIsLate(hours)) return;
    const text = `The newest backup is ${Math.floor(hours)} hours old. Look at the service that makes backups, and at the space left on the disk.`;
    if (o.operatorEmail && o.plugins.email)
      await o.plugins.email.send(
        { to: o.operatorEmail, subject: "Backups have stopped", text, html: `<p>${text}</p>` },
        `xevnox-backups-${new Date().toISOString().slice(0, 10)}`, // The same all day, so the provider sends it once.
      );
    throw new Error(text); // Also in the log, and for whoever listens to onError.
  }
  const jobs: [name: string, everyMs: number, run: () => Promise<unknown>][] = [
    ["webhooks", 2_000, drain(20, () => deliverWebhooks(o.pool, o.webhooks))],
    ["events", 2_000, drain(50, () => o.plugins.dispatchEvents(o.pool))],
    ["emails", 5_000, drain(10, async () => (o.plugins.email ? deliverDue(o.pool, o.plugins.email) : 0))],
    ["payments", 30_000, () => o.payments.work()],
    ["expiry", 60_000, () => o.payments.expireDue()],
    ["usage", 60_000, o.flushUsage],
    ["reconciliation", 3_600_000, () => o.reconciliation.runDue()],
    ["cleanup", 3_600_000, () => cleanup(o.pool)],
    ["backups", 3_600_000, watchBackups],
    ["billing", 600_000, () => runBilling(o.pool)],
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

const PORTION = 2000;
export async function cleanup(pool: Pool): Promise<void> {
  await pool.query("UPDATE carts SET status='expired' WHERE status='active' AND expires_at <= now()");
  /** In portions. One statement for a long backlog would run into the time limit every hour and never delete anything. */
  const remove = async (table: string, where: string) => {
    for (let round = 0, n = PORTION; n === PORTION && round < 200; round++)
      n = (await pool.query(`DELETE FROM ${table} WHERE ctid = ANY(ARRAY(SELECT t.ctid FROM ${table} t WHERE ${where} LIMIT ${PORTION}))`))
        .rowCount!;
  };
  // Carts that never led to a checkout are deleted a month after they expire.
  await remove(
    "carts",
    "status IN ('expired','merged') AND expires_at < now() - interval '30 days' AND NOT EXISTS (SELECT 1 FROM checkouts k WHERE k.cart_id=t.id)",
  );
  for (const table of ["sessions", "admin_sessions", "order_links", "admin_reset_tokens"]) await remove(table, "expires_at <= now()");
  await remove("auth_tokens", "expires_at < now() - interval '7 days'");
  await remove("rate_limits", "reset_at <= now()");
  await remove(
    "events",
    "handled_at < now() - interval '30 days' AND NOT EXISTS (SELECT 1 FROM webhook_deliveries d WHERE d.event_id=t.id AND d.status='pending')",
  );
  // Sent emails only keep the recipient and the template name. Half a year is enough to answer "did I get an email?".
  await remove("emails", "status<>'queued' AND next_attempt_at < now() - interval '180 days'");
  // payment_events is never cleaned up: it is what makes an old, repeated message harmless.
}
