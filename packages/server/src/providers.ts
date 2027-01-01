import { createHash } from "node:crypto";
import { many, one, type Pool } from "./db.js";
import { CommerceError, fail, reasonOf } from "./errors.js";

export type IntentStatus = "pending" | "succeeded" | "cancelled" | "failed";
export type RefundStatus = "pending" | "succeeded" | "failed";

/** What the customer has to do next. A storefront shows it; it never proves that anything was paid. */
export type PaymentAction =
  | { type: "redirect"; url: string }
  /** The browser posts these fields to the provider's page. */
  | { type: "form"; url: string; fields: Record<string, string> }
  | {
      type: "instructions";
      reference: string;
      amount: number;
      currency: string;
      details: { label: string; value: string }[];
      expiresAt: string | null;
    };

export interface Intent {
  ref: string;
  clientSecret: string;
  status: IntentStatus;
  /** null when the provider's status call does not report an amount. "succeeded" then counts only for a provider with amountSignedByUs. */
  amount: number | null;
  /** The provider says "paid" but leaves out something that proves it is this payment, for example "the order number". Nothing is confirmed then. */
  incomplete?: string;
  currency: string;
  /** Our payment id, if the provider returns what we sent. Checked against our record before anything is confirmed. */
  paymentId?: string;
  action?: PaymentAction;
  /** Why it failed, in words that may be shown to the customer. */
  failure?: string;
}
export interface ProviderEvent {
  /** Must be the same every time the provider repeats this event. */
  id: string;
  /** Provider reference of the payment the event is about. */
  ref: string;
  type: "payment.updated" | "refund.updated" | "dispute.updated";
  paymentId?: string;
  /** When the message itself states an amount, it must match our payment or the event is refused. */
  amount?: number;
  currency?: string;
  /** refundId is the idempotencyKey we passed to refund(), when the provider echoes it back. */
  refund?: { ref: string; status: RefundStatus; amount: number; refundId?: string };
  dispute?: { ref: string; status: "open" | "won" | "lost"; amount: number };
}
export interface CreateIntentInput {
  amount: number;
  currency: string;
  /** Our payment id. Calling again with the same key must never start a second charge. */
  idempotencyKey: string;
  metadata: Record<string, string>;
  customer: { email: string; name?: string; phone?: string };
  /** Fields the storefront collected for this provider, such as a wallet number. Validate them. */
  details: Record<string, string>;
  /** Where the provider's page sends the customer back to. Undefined when the server does not know its public address. */
  returnUrl?: string;
  expiresAt: Date;
  /** True when this payment was requested before. A provider that cannot recognise repeats must then only look, and not ask for money again. */
  repeated: boolean;
}
export interface ProviderTransaction {
  ref: string;
  amount: number;
  currency: string;
  status: IntentStatus | "reversed";
  createdAt: Date;
  paymentId?: string;
}
export interface ProviderRefund {
  ref: string;
  paymentRef: string;
  amount: number;
  status: RefundStatus;
  createdAt: Date;
  refundId?: string;
}

export interface PaymentProvider {
  readonly name: string;
  /** Lower-case codes. Undefined means every currency. */
  readonly currencies?: readonly string[];
  /** Keeps stock reserved for this long instead of the usual 30 minutes. */
  readonly holdMinutes?: number;
  /** false: a payment the customer walked away from cannot be called off. We give up on it, and return the money if it arrives after all. */
  readonly cancellable?: boolean;
  /**
   * true only when the provider's documentation says that its status call has no amount, and our signature covered the amount when the
   * payment was created, so that nobody could have changed it on the way. Everybody else must report what was paid.
   */
  readonly amountSignedByUs?: boolean;
  /** Names of `details` the storefront must collect, with a label for the form. */
  readonly fields?: readonly { name: string; label: string; pattern?: string }[];
  /** For providers where the merchant chooses the reference. It is saved before the first call, so a crash cannot lose it. */
  reference?(idempotencyKey: string): string;
  createIntent(input: CreateIntentInput): Promise<Intent>;
  retrieveIntent(ref: string): Promise<Intent>;
  /** Must resolve with the final state; if the intent already succeeded it returns "succeeded". */
  cancelIntent(ref: string): Promise<IntentStatus>;
  /** Leave it out when the provider has no refund API. Staff then send the money themselves and confirm it in the dashboard. */
  refund?(input: {
    ref: string;
    amount: number;
    currency: string;
    idempotencyKey: string;
  }): Promise<{ ref: string; status: RefundStatus; failure?: string }>;
  retrieveRefund?(input: { ref: string; paymentRef: string }): Promise<{ status: RefundStatus; failure?: string }>;
  /** Must throw on an invalid signature. Returns null for events we do not handle. Also used for the page a provider sends the customer back to. */
  parseWebhook?(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): ProviderEvent | null;
  /** Body sent back to the provider after a webhook was stored. */
  readonly webhookReply?: unknown;
  /** Asks for something harmless, so that `doctor` can find a wrong key before a customer does. Answers with what was found, such as "test mode". */
  check?(): Promise<string>;
  /** Used by reconciliation. Without them only payments we already know about can be compared. */
  listTransactions?(range: { from: Date; to: Date }): Promise<ProviderTransaction[]>;
  listRefunds?(range: { from: Date; to: Date }): Promise<ProviderRefund[]>;
}
/**
 * Something that a provider's code threw. Its status code is left behind: "401" from a payment gateway means that the shop's key is wrong,
 * and is no answer to the customer's request.
 */
export class ProviderError extends Error {
  constructor(
    readonly provider: string,
    cause: unknown,
  ) {
    super(reasonOf(cause), { cause });
    this.name = "ProviderError";
  }
}
const NO_CONNECTION = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);
/** True when no connection was made at all. A lost answer is something else: then the provider may well have acted. */
export function neverSent(e: unknown): boolean {
  for (let at = e as any, depth = 0; at && depth < 6; at = at.cause, depth++) if (NO_CONNECTION.has(at.code)) return true;
  return false;
}
const CALLS = ["createIntent", "retrieveIntent", "cancelIntent", "refund", "retrieveRefund", "listTransactions", "listRefunds"];
/** The same provider, with its failures told apart from ours. A CommerceError passes as it is, because it is written for the customer. */
export const guarded = (provider: PaymentProvider): PaymentProvider =>
  new Proxy(provider, {
    get(target, key) {
      const value = Reflect.get(target, key);
      if (typeof value !== "function" || !CALLS.includes(String(key))) return value;
      return async (...args: unknown[]) => {
        try {
          return await value.apply(target, args);
        } catch (e) {
          throw e instanceof CommerceError ? e : new ProviderError(target.name, e);
        }
      };
    },
  });
/** Used by the engine itself, so no plugin may claim them. */
export const RESERVED_PROVIDERS = ["mock", "free", "gift_card", "bank_transfer", "cash_on_delivery"];

const shortHash = (value: string, length: number) => {
  // Without 0, 1, I and O, because people type these references by hand.
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  return [...createHash("sha256").update(value).digest().subarray(0, length)].map((b) => alphabet[b % 32]).join("");
};

/** Development and test provider. It keeps its own books in the database, like a real provider keeps them on its side. */
export class MockProvider implements PaymentProvider {
  readonly name = "mock";
  constructor(private pool: Pool) {}
  async createIntent(i: CreateIntentInput): Promise<Intent> {
    const ref = `mock_${i.idempotencyKey}`;
    await this.pool.query(
      "INSERT INTO mock_intents (ref,amount,currency,status,reference,store_id) VALUES ($1,$2,$3,'pending',$4,$5) ON CONFLICT DO NOTHING",
      [ref, i.amount, i.currency, i.metadata.paymentId, i.metadata.storeId],
    );
    return this.retrieveIntent(ref);
  }
  async retrieveIntent(ref: string): Promise<Intent> {
    const row = await one(this.pool, "SELECT * FROM mock_intents WHERE ref=$1", [ref]);
    if (!row) fail("PAYMENT_FAILED", "Unknown payment intent");
    return {
      ref,
      clientSecret: `${ref}_secret`,
      status: row.status === "reversed" ? "cancelled" : row.status,
      amount: row.amount,
      currency: row.currency,
      paymentId: row.reference ?? undefined,
      ...(row.status === "failed" && { failure: "The card was declined" }),
    };
  }
  async cancelIntent(ref: string): Promise<IntentStatus> {
    await this.pool.query("UPDATE mock_intents SET status='cancelled' WHERE ref=$1 AND status='pending'", [ref]);
    return (await this.retrieveIntent(ref)).status;
  }
  async refund(i: { ref: string; amount: number; idempotencyKey: string }) {
    const row = await one(
      this.pool,
      `INSERT INTO mock_refunds (ref,intent_ref,idempotency_key,amount,status) VALUES ($1,$2,$3,$4,'succeeded')
      ON CONFLICT (idempotency_key) DO UPDATE SET amount=mock_refunds.amount RETURNING ref, status`,
      [`mockre_${i.idempotencyKey}`, i.ref, i.idempotencyKey, i.amount],
    );
    return { ref: row.ref as string, status: row.status as RefundStatus };
  }
  async retrieveRefund(i: { ref: string }) {
    const row = await one(this.pool, "SELECT status FROM mock_refunds WHERE ref=$1", [i.ref]);
    return { status: (row?.status ?? "failed") as RefundStatus };
  }
  async listTransactions(r: { from: Date; to: Date }): Promise<ProviderTransaction[]> {
    return many(
      this.pool,
      `SELECT ref, amount, currency, status, created_at AS "createdAt", reference AS "paymentId" FROM mock_intents WHERE created_at >= $1 AND created_at < $2`,
      [r.from, r.to],
    );
  }
  async listRefunds(r: { from: Date; to: Date }): Promise<ProviderRefund[]> {
    return many(
      this.pool,
      `SELECT ref, intent_ref AS "paymentRef", amount, status, created_at AS "createdAt", idempotency_key AS "refundId" FROM mock_refunds WHERE created_at >= $1 AND created_at < $2`,
      [r.from, r.to],
    );
  }
  async complete(ref: string, outcome: "succeeded" | "failed"): Promise<void> {
    await this.pool.query("UPDATE mock_intents SET status=$2 WHERE ref=$1 AND status='pending'", [ref, outcome]);
  }
}

export interface BankDetails {
  bankName: string;
  accountTitle: string;
  iban: string;
  instructions?: string;
  holdHours?: number;
}

/**
 * The customer transfers the money themselves and a member of staff confirms that it arrived.
 * No bank is asked automatically, so the confirmation is only as reliable as the person making it. It is written to the audit log.
 */
export class BankTransferProvider implements PaymentProvider {
  readonly name = "bank_transfer";
  constructor(private pool: Pool) {}
  reference(idempotencyKey: string) {
    return `BT-${shortHash(idempotencyKey, 10)}`;
  }
  async details(storeId: string): Promise<BankDetails | null> {
    return (await one(this.pool, "SELECT bank_transfer FROM stores WHERE id=$1", [storeId]))?.bank_transfer ?? null;
  }
  async createIntent(i: CreateIntentInput): Promise<Intent> {
    const ref = this.reference(i.idempotencyKey);
    const bank = (await this.details(i.metadata.storeId!)) ?? fail("VALIDATION_ERROR", "This store does not accept bank transfers");
    await this.pool.query(
      "INSERT INTO manual_transfers (ref,store_id,direction,amount,currency) VALUES ($1,$2,'in',$3,$4) ON CONFLICT DO NOTHING",
      [ref, i.metadata.storeId, i.amount, i.currency],
    );
    return {
      ...(await this.retrieveIntent(ref)),
      action: {
        type: "instructions",
        reference: ref,
        amount: i.amount,
        currency: i.currency,
        expiresAt: i.expiresAt.toISOString(),
        details: [
          { label: "Bank", value: bank.bankName },
          { label: "Account title", value: bank.accountTitle },
          { label: "IBAN or account number", value: bank.iban },
          ...(bank.instructions ? [{ label: "Note", value: bank.instructions }] : []),
        ],
      },
    };
  }
  async retrieveIntent(ref: string): Promise<Intent> {
    const row =
      (await one(this.pool, "SELECT * FROM manual_transfers WHERE ref=$1 AND direction='in'", [ref])) ??
      fail("PAYMENT_FAILED", "Unknown bank transfer");
    return {
      ref,
      clientSecret: "",
      status: row.status,
      amount: row.amount,
      currency: row.currency,
      ...(row.status === "failed" && { failure: row.note || "The transfer was not received" }),
    };
  }
  async cancelIntent(ref: string): Promise<IntentStatus> {
    await this.pool.query("UPDATE manual_transfers SET status='cancelled' WHERE ref=$1 AND status='pending'", [ref]);
    return (await this.retrieveIntent(ref)).status;
  }
}

/** Stored in stores.cash_on_delivery. */
export interface CashRules {
  /** The most that a courier should collect for one order, in minor units. */
  maxAmount?: number;
  /** Only parcels to these countries. Undefined means everywhere the store ships to. */
  countries?: string[];
  /** How many unpaid orders one email address or phone number may have at a time. */
  maxOpenOrders: number;
}
/** +92 300 1234567 and 0300-1234567 are the same phone. */
const PHONE = "^[+]?[0-9][0-9 \\(\\)\\-]{6,24}$";
export const isPhone = (value: string | undefined): value is string => !!value && new RegExp(PHONE).test(value.trim());

/**
 * The customer pays when the parcel arrives. This is the only method where the order comes before the money, so it never goes through
 * the usual way from "paid" to "ordered": Payments.start places the order, and Payments.collectCash books the money that staff received.
 * Without a refund function, because cash goes back by hand: staff send it and confirm that in the dashboard.
 */
export class CashOnDeliveryProvider implements PaymentProvider {
  readonly name = "cash_on_delivery";
  readonly fields = [{ name: "phone", label: "Phone number for the courier", pattern: PHONE.slice(1, -1) }];
  constructor(private pool: Pool) {}
  reference(idempotencyKey: string) {
    return `COD-${shortHash(idempotencyKey, 10)}`;
  }
  async createIntent(i: CreateIntentInput): Promise<Intent> {
    return this.retrieveIntent(this.reference(i.idempotencyKey));
  }
  /** Our own record is the only one there is. */
  async retrieveIntent(ref: string): Promise<Intent> {
    const row =
      (await one(this.pool, "SELECT status, amount, currency FROM payments WHERE provider=$1 AND provider_ref=$2", [this.name, ref])) ??
      fail("PAYMENT_FAILED", "Unknown cash payment");
    return { ref, clientSecret: "", status: row.status, amount: row.amount, currency: row.currency };
  }
  async cancelIntent(ref: string): Promise<IntentStatus> {
    return (await this.retrieveIntent(ref)).status;
  }
}
