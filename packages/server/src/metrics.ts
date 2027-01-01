import { monitorEventLoopDelay } from "node:perf_hooks";
import { many, one, type Pool } from "./db.js";
import type { Worker } from "./worker.js";

const BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
/** Numbers for Prometheus and anything that reads its text format. They contain no customer data and no ids. */
export class Metrics {
  private requests = new Map<string, { count: number; sum: number; buckets: number[] }>();
  private delay = monitorEventLoopDelay({ resolution: 20 });
  constructor(private pool: Pool) {
    this.delay.enable();
  }
  observe(method: string, route: string, status: number, seconds: number) {
    const key = `method="${method}",route="${route}",status="${Math.floor(status / 100)}xx"`;
    const entry = this.requests.get(key) ?? { count: 0, sum: 0, buckets: BUCKETS.map(() => 0) };
    entry.count++;
    entry.sum += seconds;
    BUCKETS.forEach((limit, i) => {
      if (seconds <= limit) entry.buckets[i]! += 1;
    });
    this.requests.set(key, entry);
  }
  close() {
    this.delay.disable();
  }
  async text(worker: Worker): Promise<string> {
    const out: string[] = [];
    const gauge = (name: string, help: string, values: [labels: string, value: number][]) => {
      out.push(
        `# HELP xevnox_${name} ${help}`,
        `# TYPE xevnox_${name} gauge`,
        ...values.map(([labels, v]) => `xevnox_${name}${labels ? `{${labels}}` : ""} ${v}`),
      );
    };
    out.push("# HELP xevnox_request_seconds Time to answer a request", "# TYPE xevnox_request_seconds histogram");
    for (const [labels, r] of this.requests) {
      out.push(...BUCKETS.map((limit, i) => `xevnox_request_seconds_bucket{${labels},le="${limit}"} ${r.buckets[i]}`));
      out.push(
        `xevnox_request_seconds_bucket{${labels},le="+Inf"} ${r.count}`,
        `xevnox_request_seconds_sum{${labels}} ${r.sum}`,
        `xevnox_request_seconds_count{${labels}} ${r.count}`,
      );
    }
    const memory = process.memoryUsage();
    gauge("memory_bytes", "Memory of this process", [
      ['kind="rss"', memory.rss],
      ['kind="heap"', memory.heapUsed],
    ]);
    gauge("event_loop_delay_seconds", "How late timers fire. High values mean the process is overloaded", [
      ['quantile="0.99"', this.delay.percentile(99) / 1e9],
    ]);
    gauge("database_connections", "Connections of this process", [
      ['state="total"', this.pool.totalCount],
      ['state="idle"', this.pool.idleCount],
      ['state="waiting"', this.pool.waitingCount],
    ]);
    gauge(
      "worker_last_success_seconds",
      "Unix time at which a background job last finished",
      Object.entries(worker.lastSuccess()).map(([job, at]) => [`job="${job}"`, at / 1000]),
    );
    const waiting = await many(
      this.pool,
      `SELECT 'webhooks' AS queue, count(*)::int AS n FROM webhook_deliveries WHERE status='pending' UNION ALL SELECT 'events', count(*)::int FROM events WHERE handled_at IS NULL
      UNION ALL SELECT 'emails', count(*)::int FROM emails WHERE status='queued' UNION ALL SELECT 'payment_events', count(*)::int FROM payment_events WHERE status='received'
      UNION ALL SELECT 'payments', count(*)::int FROM payments WHERE status='pending' UNION ALL SELECT 'refunds', count(*)::int FROM refunds WHERE status='pending'`,
    );
    gauge(
      "queue_length",
      "Work that is waiting or in progress",
      waiting.map((r) => [`queue="${r.queue}"`, r.n]),
    );
    const backup = await one(this.pool, "SELECT extract(epoch FROM max(finished_at))::float8 AS at FROM backup_runs");
    if (backup?.at) gauge("backup_last_success_seconds", "Unix time of the newest finished backup", [["", backup.at]]);
    const failed = await one(
      this.pool,
      `SELECT (SELECT count(*)::int FROM payment_events WHERE status='failed') AS payment_events, (SELECT count(*)::int FROM refunds WHERE status='failed') AS refunds, (SELECT count(*)::int FROM emails WHERE status='failed') AS emails,
      (SELECT count(*)::int FROM webhook_deliveries WHERE status='failed') AS webhooks, (SELECT count(*)::int FROM reconciliation_issues WHERE status='open') AS payment_differences`,
    );
    gauge(
      "needs_attention",
      "Things that will not fix themselves",
      Object.entries(failed!).map(([kind, n]) => [`kind="${kind}"`, n as number]),
    );
    return `${out.join("\n")}\n`;
  }
}
