import { newId, one, type Pool } from "./db.js";
import { fail } from "./errors.js";

export type IntentStatus = "pending" | "succeeded" | "cancelled" | "failed";
export type RefundStatus = "pending" | "succeeded" | "failed";
export interface Intent {
  ref: string;
  clientSecret: string;
  status: IntentStatus;
  amount: number;
  currency: string;
}
export interface ProviderEvent {
  id: string;
  /** Provider reference of the payment intent the event is about. */
  ref: string;
  type: "payment.updated" | "refund.updated";
  /** refundId is the idempotencyKey we passed to refund(), when the provider echoes it back. */
  refund?: { ref: string; status: RefundStatus; amount: number; refundId?: string };
}
export interface PaymentProvider {
  readonly name: string;
  createIntent(input: { amount: number; currency: string; idempotencyKey: string; metadata: Record<string, string> }): Promise<Intent>;
  retrieveIntent(ref: string): Promise<Intent>;
  /** Must resolve with the final state; if the intent already succeeded it returns "succeeded". */
  cancelIntent(ref: string): Promise<IntentStatus>;
  refund(input: { ref: string; amount: number; currency: string; idempotencyKey: string }): Promise<{ ref: string; status: RefundStatus }>;
  /** Must throw on an invalid signature. Returns null for events we do not handle. */
  parseWebhook?(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): ProviderEvent | null;
}

/** Development and test provider. Its state lives in the database so restarts do not lose it. */
export class MockProvider implements PaymentProvider {
  readonly name = "mock";
  constructor(private pool: Pool) {}
  async createIntent(i: { amount: number; currency: string; idempotencyKey: string }): Promise<Intent> {
    const ref = `mock_${i.idempotencyKey}`;
    await this.pool.query("INSERT INTO mock_intents VALUES ($1,$2,$3,'pending') ON CONFLICT DO NOTHING", [ref, i.amount, i.currency]);
    return this.retrieveIntent(ref);
  }
  async retrieveIntent(ref: string): Promise<Intent> {
    const row = await one(this.pool, "SELECT * FROM mock_intents WHERE ref=$1", [ref]);
    if (!row) fail("PAYMENT_FAILED", "Unknown payment intent");
    return { ref, clientSecret: `${ref}_secret`, status: row.status, amount: row.amount, currency: row.currency };
  }
  async cancelIntent(ref: string): Promise<IntentStatus> {
    await this.pool.query("UPDATE mock_intents SET status='cancelled' WHERE ref=$1 AND status='pending'", [ref]);
    return (await this.retrieveIntent(ref)).status;
  }
  async refund() {
    return { ref: newId("mockre"), status: "succeeded" as const };
  }
  async complete(ref: string, outcome: "succeeded" | "failed"): Promise<void> {
    await this.pool.query("UPDATE mock_intents SET status=$2 WHERE ref=$1 AND status='pending'", [ref, outcome]);
  }
}

/** Completes checkouts whose total is zero. It only ever confirms payments that our own database says are worth nothing. */
export class FreeProvider implements PaymentProvider {
  readonly name = "free";
  constructor(private pool: Pool) {}
  async createIntent(i: { idempotencyKey: string; amount: number; currency: string }): Promise<Intent> {
    return this.intent(`free_${i.idempotencyKey}`, i.amount, i.currency);
  }
  async retrieveIntent(ref: string): Promise<Intent> {
    const row = await one(this.pool, "SELECT amount, currency FROM payments WHERE provider='free' AND provider_ref=$1", [ref]);
    return row ? this.intent(ref, row.amount, row.currency) : fail("PAYMENT_FAILED", "Unknown payment intent");
  }
  private intent(ref: string, amount: number, currency: string): Intent {
    if (amount !== 0) fail("PAYMENT_FAILED", "Only zero-total checkouts can complete without payment");
    return { ref, clientSecret: "", status: "succeeded", amount, currency };
  }
  async cancelIntent(): Promise<IntentStatus> {
    return "cancelled";
  }
  async refund(): Promise<never> {
    return fail("PAYMENT_FAILED", "Nothing was paid");
  }
}
