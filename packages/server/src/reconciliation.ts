import { audit, many, newId, one, type Pool, type Q } from "./db.js";
import { alertStore } from "./email.js";
import { fail, reasonOf } from "./errors.js";
import type { Payments } from "./payments.js";
import type { Intent, PaymentProvider, ProviderRefund, ProviderTransaction } from "./providers.js";

/**
 * Compares a period of our records with the provider's own list and writes down every difference.
 *
 * Two things are kept apart on purpose:
 *   Payments.sync()        brings ONE payment in line with the provider. It runs after webhooks and polls, many times a day.
 *   Reconciliation.run()   checks ALL payments and refunds of a period, and finds what no webhook ever told us about.
 *
 * The run repairs only what the normal payment path would have done anyway: it confirms a payment the provider has, or books the real
 * state of a refund. It never invents money. Everything else becomes an open issue that a person has to look at.
 */
export const ISSUE_KINDS = {
  missing_confirmation: "The provider has the money, but we never confirmed the payment",
  unknown_payment: "The provider has a payment that we do not know",
  missing_at_provider: "We confirmed a payment that the provider does not have",
  reversed: "We confirmed a payment that the provider has reversed or cancelled",
  amount_mismatch: "The amounts are different",
  duplicate_payment: "The customer paid more than once for the same checkout",
  payment_without_order: "A confirmed payment has no order and was not refunded",
  order_total_mismatch: "The payments of an order do not add up to its total",
  refund_not_recorded: "The provider has a refund that we had not recorded",
  refund_state: "A refund has another state at the provider",
  refund_missing_at_provider: "We recorded a refund that the provider does not have",
  refund_amount_mismatch: "The amounts of a refund are different",
} as const;
export type IssueKind = keyof typeof ISSUE_KINDS;
interface Found {
  kind: IssueKind;
  status: "recovered" | "open";
  message?: string;
  paymentId?: string;
  refundId?: string;
  providerRef?: string;
  ours?: object;
  theirs?: object;
}
/** A payment that is a few minutes old may simply not have been reported yet. */
const SETTLE_MINUTES = 15;

/** A lost connection also gives up its lock. The query that notices it reports the error. */
const ignore = () => undefined;

export class Reconciliation {
  constructor(
    private pool: Pool,
    private payments: Payments,
    private log: (message: string) => void = console.error,
  ) {}

  async run(storeId: string, providerName: string, range: { from: Date; to: Date }, actor = "system"): Promise<string> {
    const provider = this.payments.provider(providerName);
    if (range.from >= range.to) fail("VALIDATION_ERROR", "from must be before to");
    if (range.to.getTime() - range.from.getTime() > 92 * 86_400_000) fail("VALIDATION_ERROR", "Check at most three months at once");
    const id = newId("rec");
    await this.pool.query(
      "INSERT INTO reconciliation_runs (id,store_id,provider,range_from,range_to,started_by) VALUES ($1,$2,$3,$4,$5,$6)",
      [id, storeId, providerName, range.from, range.to, actor],
    );
    await audit(this.pool, storeId, actor, "reconciliation.started", id, { provider: providerName, from: range.from, to: range.to });
    try {
      const found: Found[] = [];
      const checkedPayments = await this.comparePayments(storeId, provider, range, found);
      const checkedRefunds = await this.compareRefunds(storeId, provider, range, found);
      await this.ownBooks(storeId, provider, range, found);
      for (const f of found)
        await this.pool.query(
          `INSERT INTO reconciliation_issues (id,store_id,run_id,kind,status,payment_id,refund_id,provider_ref,ours,theirs,message) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [
            newId("iss"),
            storeId,
            id,
            f.kind,
            f.status,
            f.paymentId ?? null,
            f.refundId ?? null,
            f.providerRef ?? null,
            f.ours ?? null,
            f.theirs ?? null,
            f.message ?? ISSUE_KINDS[f.kind],
          ],
        );
      await this.pool.query(
        "UPDATE reconciliation_runs SET status='completed', payments_checked=$2, refunds_checked=$3, finished_at=now() WHERE id=$1",
        [id, checkedPayments, checkedRefunds],
      );
      const open = found.filter((f) => f.status === "open");
      if (open.length)
        await alertStore(
          this.pool,
          storeId,
          "payment_review",
          {
            text: `The daily comparison with ${providerName} found ${open.length} difference${open.length > 1 ? "s" : ""} that need${open.length > 1 ? "" : "s"} a decision. First one: ${open[0]!.message ?? ISSUE_KINDS[open[0]!.kind]}.`,
          },
          `reconciliation:${id}`,
        );
    } catch (e) {
      await this.pool.query("UPDATE reconciliation_runs SET status='failed', error=$2, finished_at=now() WHERE id=$1", [
        id,
        reasonOf(e).slice(0, 500),
      ]);
      throw e;
    }
    return id;
  }

  private async comparePayments(
    storeId: string,
    provider: PaymentProvider,
    range: { from: Date; to: Date },
    found: Found[],
  ): Promise<number> {
    const theirs = new Map<string, ProviderTransaction>();
    if (provider.listTransactions) for (const t of await provider.listTransactions(range)) theirs.set(t.ref, t);
    const settled = new Date(Date.now() - SETTLE_MINUTES * 60_000);
    const ours = await many(
      this.pool,
      "SELECT * FROM payments WHERE store_id=$1 AND provider=$2 AND created_at >= $3 AND created_at < $4 ORDER BY created_at",
      [storeId, provider.name, range.from, range.to],
    );
    const known = new Set<string>();
    for (const p of ours) {
      if (!p.provider_ref) continue;
      known.add(p.provider_ref);
      let t = theirs.get(p.provider_ref);
      if (!t) {
        // Lists can lag behind or have other limits, so each missing payment is looked up by itself before anybody is alarmed.
        const intent: Intent | null = await provider.retrieveIntent(p.provider_ref).catch(() => null);
        if (intent)
          t = {
            ref: p.provider_ref,
            amount: intent.amount ?? p.amount,
            currency: intent.currency,
            status: intent.status,
            createdAt: p.created_at,
          };
      }
      const mine = { status: p.status, amount: p.amount, currency: p.currency };
      if (!t) {
        if (p.status === "succeeded")
          found.push({ kind: "missing_at_provider", status: "open", paymentId: p.id, providerRef: p.provider_ref, ours: mine });
        continue;
      }
      const other = { status: t.status, amount: t.amount, currency: t.currency };
      const same = t.amount === p.amount && t.currency.toLowerCase() === p.currency;
      if (t.status === "succeeded" && !same)
        found.push({ kind: "amount_mismatch", status: "open", paymentId: p.id, providerRef: t.ref, ours: mine, theirs: other });
      else if (t.status === "succeeded" && p.status !== "succeeded" && p.created_at < settled) {
        const fixed = await this.attempt(() => this.payments.sync(provider.name, t.ref));
        const now = (await one(this.pool, "SELECT status, order_id FROM payments WHERE id=$1", [p.id]))!;
        found.push({
          kind: "missing_confirmation",
          status: fixed && now.status === "succeeded" ? "recovered" : "open",
          paymentId: p.id,
          providerRef: t.ref,
          ours: mine,
          theirs: other,
          message: now.order_id ? "The provider had the money and we had not confirmed it. The order was created now." : undefined,
        });
      } else if (p.status === "succeeded" && (t.status === "reversed" || t.status === "cancelled" || t.status === "failed"))
        found.push({ kind: "reversed", status: "open", paymentId: p.id, providerRef: t.ref, ours: mine, theirs: other });
    }
    for (const t of theirs.values()) {
      if (known.has(t.ref) || t.status !== "succeeded" || t.createdAt > settled) continue;
      const row = await one(this.pool, "SELECT id, store_id, provider_ref FROM payments WHERE provider=$1 AND (provider_ref=$2 OR id=$3)", [
        provider.name,
        t.ref,
        t.paymentId ?? null,
      ]);
      if (row && (row.store_id !== storeId || row.provider_ref === t.ref)) continue; // Another store on this server, or a payment from just outside the period.
      if (row) {
        const fixed = await this.attempt(() =>
          this.payments.receive(provider.name, { id: `reconciled_${t.ref}`, type: "payment.updated", ref: t.ref, paymentId: row.id }),
        );
        const now = (await one(this.pool, "SELECT status FROM payments WHERE id=$1", [row.id]))!;
        found.push({
          kind: "missing_confirmation",
          status: fixed && now.status === "succeeded" ? "recovered" : "open",
          paymentId: row.id,
          providerRef: t.ref,
          theirs: { status: t.status, amount: t.amount, currency: t.currency },
          message: "We had lost the provider's reference. The payment was found by our own id.",
        });
      } else
        found.push({
          kind: "unknown_payment",
          status: "open",
          providerRef: t.ref,
          theirs: { status: t.status, amount: t.amount, currency: t.currency },
        });
    }
    return ours.length;
  }

  private async compareRefunds(
    storeId: string,
    provider: PaymentProvider,
    range: { from: Date; to: Date },
    found: Found[],
  ): Promise<number> {
    const ours = await many(
      this.pool,
      `SELECT r.*, p.provider_ref AS payment_ref FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.store_id=$1 AND p.provider=$2 AND r.kind='refund' AND r.created_at >= $3 AND r.created_at < $4 ORDER BY r.created_at`,
      [storeId, provider.name, range.from, range.to],
    );
    if (!provider.listRefunds) return 0;
    const theirs = new Map<string, ProviderRefund>((await provider.listRefunds(range)).map((r) => [r.ref, r]));
    for (const t of theirs.values()) {
      const pay = await one(this.pool, "SELECT * FROM payments WHERE provider=$1 AND provider_ref=$2", [provider.name, t.paymentRef]);
      if (!pay || pay.store_id !== storeId) continue;
      const row = await one(this.pool, "SELECT * FROM refunds WHERE payment_id=$1 AND (provider_ref=$2 OR id=$3)", [
        pay.id,
        t.ref,
        t.refundId ?? null,
      ]);
      const other = { status: t.status, amount: t.amount };
      if (row && row.amount !== t.amount)
        found.push({
          kind: "refund_amount_mismatch",
          status: "open",
          paymentId: pay.id,
          refundId: row.id,
          providerRef: t.ref,
          ours: { status: row.status, amount: row.amount },
          theirs: other,
        });
      else if (!row || row.status !== t.status) {
        const fixed = await this.attempt(() =>
          this.payments.refundReported(provider, pay, { ref: t.ref, status: t.status, amount: t.amount, refundId: t.refundId }),
        );
        const now = await one(this.pool, "SELECT id, status FROM refunds WHERE payment_id=$1 AND provider_ref=$2", [pay.id, t.ref]);
        found.push({
          kind: row ? "refund_state" : "refund_not_recorded",
          status: fixed && now?.status === t.status ? "recovered" : "open",
          paymentId: pay.id,
          refundId: now?.id,
          providerRef: t.ref,
          ours: row ? { status: row.status, amount: row.amount } : undefined,
          theirs: other,
        });
      }
    }
    for (const r of ours) {
      if (r.status !== "succeeded" || (r.provider_ref && theirs.has(r.provider_ref))) continue;
      const exists =
        r.provider_ref && provider.retrieveRefund
          ? await provider.retrieveRefund({ ref: r.provider_ref, paymentRef: r.payment_ref }).catch(() => null)
          : null;
      if (exists?.status !== "succeeded")
        found.push({
          kind: "refund_missing_at_provider",
          status: "open",
          paymentId: r.payment_id,
          refundId: r.id,
          providerRef: r.provider_ref ?? undefined,
          ours: { status: r.status, amount: r.amount },
        });
    }
    return ours.length;
  }

  /** Checks that need no provider: our own rows have to agree with each other. */
  private async ownBooks(storeId: string, provider: PaymentProvider, range: { from: Date; to: Date }, found: Found[]) {
    const p = [storeId, provider.name, range.from, range.to];
    for (const d of await many(
      this.pool,
      `SELECT checkout_id, array_agg(id ORDER BY created_at) AS ids, count(*)::int AS n FROM payments WHERE store_id=$1 AND provider=$2 AND created_at >= $3 AND created_at < $4 AND status='succeeded' GROUP BY 1 HAVING count(*) > 1`,
      p,
    )) {
      const extra = await many(
        this.pool,
        `SELECT p.id, p.amount, (SELECT COALESCE(sum(r.amount),0)::bigint FROM refunds r WHERE r.payment_id=p.id AND r.status='succeeded') AS returned FROM payments p WHERE p.id = ANY($1) AND p.order_id IS NULL`,
        [d.ids],
      );
      const open = extra.filter((x) => x.returned < x.amount);
      found.push({
        kind: "duplicate_payment",
        status: open.length ? "open" : "recovered",
        paymentId: (open[0] ?? extra[0])?.id,
        ours: { checkoutId: d.checkout_id, payments: d.ids },
        message: open.length ? undefined : "The customer paid more than once. The extra payment was refunded.",
      });
    }
    for (const x of await many(
      this.pool,
      `SELECT p.id, p.amount, p.provider_ref FROM payments p WHERE p.store_id=$1 AND p.provider=$2 AND p.created_at >= $3 AND p.created_at < $4 AND p.status='succeeded' AND p.order_id IS NULL AND p.updated_at < now() - interval '1 hour'
        AND p.amount > (SELECT COALESCE(sum(r.amount),0) FROM refunds r WHERE r.payment_id=p.id AND r.status<>'failed')`,
      p,
    ))
      found.push({
        kind: "payment_without_order",
        status: "open",
        paymentId: x.id,
        providerRef: x.provider_ref,
        ours: { amount: x.amount },
      });
    for (const o of await many(
      this.pool,
      `SELECT o.id, o.number, o.total, COALESCE(sum(p.amount),0)::bigint AS paid FROM orders o LEFT JOIN payments p ON p.order_id=o.id AND p.status='succeeded' WHERE o.store_id=$1 AND o.created_at >= $2 AND o.created_at < $3 GROUP BY o.id HAVING o.total - o.amount_due - o.uncollected <> COALESCE(sum(p.amount),0)`,
      [storeId, range.from, range.to],
    ))
      found.push({ kind: "order_total_mismatch", status: "open", ours: { orderId: o.id, number: o.number, total: o.total, paid: o.paid } });
  }
  private async attempt(run: () => Promise<unknown>): Promise<boolean> {
    try {
      await run();
      return true;
    } catch (e) {
      this.log(`reconciliation: ${reasonOf(e)}`);
      return false;
    }
  }

  /** Once a day for every store and provider that had payments recently. Any number of servers may call this; one of them does the work. */
  async runDue(): Promise<number> {
    const due = await many(
      this.pool,
      `SELECT DISTINCT p.store_id, p.provider FROM payments p WHERE p.created_at > now() - interval '3 days' AND p.provider NOT IN ('gift_card','free')
      AND NOT EXISTS (SELECT 1 FROM reconciliation_runs r WHERE r.store_id=p.store_id AND r.provider=p.provider AND r.started_by='system' AND r.started_at > now() - interval '24 hours') LIMIT 20`,
    );
    let done = 0;
    for (const d of due) {
      if (!this.payments.names().includes(d.provider)) continue;
      const client = await this.pool.connect();
      client.on("error", ignore);
      try {
        // The lock lives on this connection, so it ends with the work or with the process.
        const key = `reconcile:${d.store_id}:${d.provider}`;
        if (!(await client.query("SELECT pg_try_advisory_lock(hashtext($1)) AS ok", [key])).rows[0].ok) continue;
        try {
          const again = (
            await client.query(
              "SELECT 1 FROM reconciliation_runs WHERE store_id=$1 AND provider=$2 AND started_by='system' AND started_at > now() - interval '24 hours'",
              [d.store_id, d.provider],
            )
          ).rowCount;
          if (!again) {
            await this.run(d.store_id, d.provider, { from: new Date(Date.now() - 3 * 86_400_000), to: new Date() });
            done++;
          }
        } finally {
          await client.query("SELECT pg_advisory_unlock(hashtext($1))", [key]);
        }
      } catch (e) {
        this.log(`reconciliation of ${d.provider} failed: ${reasonOf(e)}`);
      } finally {
        client.off("error", ignore);
        client.release();
      }
    }
    return done;
  }
}

// ---- For staff ----
const RUN = `SELECT r.id, r.provider, r.range_from AS "from", r.range_to AS "to", r.status, r.payments_checked AS "paymentsChecked", r.refunds_checked AS "refundsChecked", r.error, r.started_by AS "startedBy", r.started_at AS "startedAt", r.finished_at AS "finishedAt",
  (SELECT count(*)::int FROM reconciliation_issues i WHERE i.run_id=r.id AND i.status='open') AS open, (SELECT count(*)::int FROM reconciliation_issues i WHERE i.run_id=r.id AND i.status='recovered') AS recovered FROM reconciliation_runs r`;
const ISSUE = `SELECT i.id, i.run_id AS "runId", r.provider, i.kind, i.status, i.message, i.payment_id AS "paymentId", i.refund_id AS "refundId", i.provider_ref AS "providerRef", i.ours, i.theirs, i.note, i.resolved_by AS "resolvedBy", i.resolved_at AS "resolvedAt", i.created_at AS "createdAt"
  FROM reconciliation_issues i JOIN reconciliation_runs r ON r.id=i.run_id`;
export const listRuns = (q: Q, storeId: string, f: { limit: number; offset: number }) =>
  many(q, `${RUN} WHERE r.store_id=$1 ORDER BY r.started_at DESC, r.id LIMIT $2 OFFSET $3`, [storeId, f.limit, f.offset]);
export async function getRun(q: Q, storeId: string, id: string) {
  const run = (await one(q, `${RUN} WHERE r.store_id=$1 AND r.id=$2`, [storeId, id])) ?? fail("NOT_FOUND", "Reconciliation not found");
  return {
    ...run,
    issues: await many(q, `${ISSUE} WHERE i.store_id=$1 AND i.run_id=$2 ORDER BY i.status='open' DESC, i.created_at, i.id`, [storeId, id]),
  };
}
export const listIssues = (q: Q, storeId: string, f: { status?: string; limit: number; offset: number }) =>
  many(q, `${ISSUE} WHERE i.store_id=$1 AND ($2::text IS NULL OR i.status=$2) ORDER BY i.created_at DESC, i.id LIMIT $3 OFFSET $4`, [
    storeId,
    f.status ?? null,
    f.limit,
    f.offset,
  ]);
export async function resolveIssue(pool: Pool, storeId: string, id: string, note: string, actor: string) {
  const res = await pool.query(
    "UPDATE reconciliation_issues SET status='resolved', note=$3, resolved_by=$4, resolved_at=now() WHERE store_id=$1 AND id=$2 AND status='open'",
    [storeId, id, note, actor],
  );
  if (!res.rowCount) fail("NOT_FOUND", "There is no open issue with this id");
  await audit(pool, storeId, actor, "reconciliation.resolved", id, { note });
}
