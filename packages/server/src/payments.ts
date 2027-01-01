import type pg from "pg";
import { claimCouponsAgain } from "./cart.js";
import { amountDue, type Line, physical, releaseCheckout } from "./checkout.js";
import { audit, many, newId, one, type Pool, type Q, sha256, tx } from "./db.js";
import { alertStore, DELETED_EMAIL, enqueue } from "./email.js";
import { fail, isCode, reasonOf } from "./errors.js";
import { emit } from "./events.js";
import { blockOrderCards, credit, holdAgain, isCardProblem } from "./gift-cards.js";
import { reserve } from "./inventory.js";
import { formatAmount } from "./money.js";
import { finishCancel, getOrder, lockOrder, placeOrder, updatePaymentStatus } from "./orders.js";
import {
  BankTransferProvider,
  CashOnDeliveryProvider,
  type CashRules,
  guarded,
  type IntentStatus,
  isPhone,
  neverSent,
  type PaymentProvider,
  type ProviderEvent,
  type RefundStatus,
} from "./providers.js";
import { settleReturn } from "./returns.js";
import { assertTransition, canTransition, orderTransitions, paymentTransitions, refundTransitions } from "./states.js";

/*
 * How money moves, and why it is safe:
 *
 *   One row in payments pays one part of a checkout: any number of gift cards and one provider payment. amountDue() is what is left.
 *   sync() is the only path that turns provider money into an order. It asks the provider; it never believes a browser or a webhook body.
 *   receive() stores every provider message before acting on it. The primary key (provider, event id) makes repeats harmless.
 *   Refunds are rows first and calls second, so a crash leaves something to resume. settle() is the only place a refund changes state.
 *   Every external call uses an idempotency key that was committed before the call, and no transaction is open while it runs.
 *   Whatever is interrupted is picked up by work(), which the background worker runs on every server.
 */
export interface PaymentsOptions {
  /** Public address of this API. Needed by providers that send the customer back to the shop. */
  publicUrl?: string;
  /** Names of providers a store has switched off. */
  disabled?: (storeId: string) => Promise<ReadonlySet<string>>;
  log?: (message: string) => void;
}
export interface RefundResult {
  key: string;
  amount: number;
  status: RefundStatus;
  refunds: { id: string; paymentId: string; provider: string; amount: number; status: RefundStatus; failure: string | null }[];
}
export interface RefundRequest {
  amount: number;
  key: string;
  reason?: string;
  paymentId?: string;
}
export const MAX_EVENT_ATTEMPTS = 12;
/** Longer than any provider call may take, so a request that is still running is never mistaken for a lost one. */
const UNANSWERED_AFTER_MS = 2 * 60_000;
/** Another payment for a cart that is ordered now. Its provider is asked to forget it. */
interface Pointless {
  provider: string;
  ref: string;
}
type Outcome =
  | { state: "open" }
  /** `pointless`: other open requests for the same cart. Their providers are told after the commit. */
  | { state: "done"; pointless?: { provider: string; ref: string }[] }
  | { state: "surplus" | "mismatch"; paymentId: string; problem?: string };
interface Part {
  paymentId: string;
  amount: number;
}
/**
 * One cart becomes one order, also when its customer started to pay, began again and then both payments arrive.
 * Called before a checkout is locked. The lock on the cart makes two checkouts of the same cart wait for each other.
 */
async function cartIsOrdered(c: Q, cartId: string) {
  await c.query("SELECT 1 FROM carts WHERE id=$1 FOR NO KEY UPDATE", [cartId]);
  return !!(await one(c, "SELECT 1 FROM orders o JOIN checkouts k ON k.id=o.checkout_id WHERE k.cart_id=$1 LIMIT 1", [cartId]));
}

export class Payments {
  private providers: Map<string, PaymentProvider>;
  /** Gateways where a customer can still confirm a request that we have given up. */
  private uncancellable: string[];
  readonly bank: BankTransferProvider;
  private cash: CashOnDeliveryProvider;
  private log: (message: string) => void;
  constructor(
    private pool: Pool,
    providers: PaymentProvider[],
    private options: PaymentsOptions = {},
  ) {
    this.bank = new BankTransferProvider(pool);
    this.cash = new CashOnDeliveryProvider(pool);
    this.providers = new Map([...providers.map(guarded), this.bank, this.cash].map((p) => [p.name, p]));
    this.uncancellable = providers.filter((p) => p.cancellable === false).map((p) => p.name);
    this.log = options.log ?? console.error;
  }
  provider(name: string): PaymentProvider {
    return this.providers.get(name) ?? fail("VALIDATION_ERROR", `Payment provider "${name}" is not configured`);
  }
  /** What a storefront may offer for this store and currency. */
  async offered(storeId: string): Promise<PaymentProvider[]> {
    const store = await one(this.pool, "SELECT currency, bank_transfer, cash_on_delivery FROM stores WHERE id=$1", [storeId]);
    const off = (await this.options.disabled?.(storeId)) ?? new Set<string>();
    return [...this.providers.values()].filter(
      (p) =>
        !off.has(p.name) &&
        (!p.currencies || p.currencies.includes(store.currency)) &&
        (p !== this.bank || store.bank_transfer) &&
        (p !== this.cash || store.cash_on_delivery),
    );
  }
  /** Every configured provider, also the ones a store switched off. Used by settings and reconciliation. */
  names(): string[] {
    return [...this.providers.keys()];
  }

  // ---- Taking a payment ----
  async start(storeId: string, checkoutId: string, token: string, requested: string, details: Record<string, string> = {}) {
    const offered = new Set((await this.offered(storeId)).map((p) => p.name));
    let step = await this.begin(storeId, checkoutId, token, requested, offered, details);
    // Pressed again long after a request that nobody ever answered: a new payment with a new reference, and the old one is still watched.
    const unanswered = step.payment && Object.keys(details).length > 0 && this.unanswered(step.payment) ? step.payment : null;
    if (step.inTheWay || unanswered) {
      await this.giveUp(step.inTheWay ?? unanswered);
      step = await this.begin(storeId, checkoutId, token, requested, offered, details);
      if (step.inTheWay) fail("CONFLICT", "Another payment for this checkout was started at the same moment");
    }
    const { co, payment } = step;
    // Gift cards or a full discount covered everything, and the order exists already.
    if (!payment)
      return {
        id: null,
        provider: "free",
        providerRef: "",
        clientSecret: "",
        status: "succeeded" as const,
        amount: 0,
        currency: co.currency as string,
        action: null,
        failure: null,
      };
    // The order exists and its money does not. "pending" is the whole truth until staff have the cash.
    if (payment.provider === this.cash.name) {
      await this.callOff(step.pointless ?? []);
      return {
        id: payment.id as string,
        provider: this.cash.name,
        providerRef: payment.provider_ref as string,
        clientSecret: "",
        status: payment.status as IntentStatus,
        amount: payment.amount as number,
        currency: payment.currency as string,
        action: null,
        failure: null,
      };
    }
    const provider = this.provider(payment.provider);
    const store = (await one(this.pool, "SELECT payment_return_url, timezone FROM stores WHERE id=$1", [storeId]))!;
    const create = async () => {
      // Exactly one caller gets past this, however many arrive together: the others wait for the row and then see that it is taken. Written
      // down before the request leaves, so a crash in between counts as "requested", because nobody can know whether it went out.
      const claim = await this.pool.query(
        `UPDATE payments SET data=data || jsonb_build_object('requested', true, 'requestedAt', now()) WHERE id=$1 AND status='pending' AND data->>'requested' IS DISTINCT FROM 'true'`,
        [payment.id],
      );
      const first = claim.rowCount === 1;
      try {
        const intent = await provider.createIntent({
          amount: payment.amount,
          currency: payment.currency,
          idempotencyKey: payment.id,
          metadata: { storeId, checkoutId, paymentId: payment.id },
          details,
          expiresAt: co.expires_at,
          repeated: !first,
          customer: {
            email: co.email,
            name: co.shipping_address.name ?? co.billing_address.name,
            phone: co.shipping_address.phone ?? co.billing_address.phone,
          },
          returnUrl:
            this.options.publicUrl && store.payment_return_url
              ? `${this.options.publicUrl.replace(/\/$/, "")}/payments/${provider.name}/return`
              : undefined,
        });
        if (first) await this.pool.query(`UPDATE payments SET data=data || '{"answered":true}' WHERE id=$1`, [payment.id]);
        return intent;
      } catch (e) {
        // The customer's input was refused, or there was no connection: in both cases nothing was sent, so the next try is a first one again.
        if (first && (isCode(e, "VALIDATION_ERROR") || neverSent(e)))
          await this.pool.query("UPDATE payments SET data=data - 'requested' - 'requestedAt' WHERE id=$1", [payment.id]);
        throw e;
      }
    };
    const intent = payment.provider_ref && !provider.reference ? await provider.retrieveIntent(payment.provider_ref) : await create();
    await this.pool.query("UPDATE payments SET provider_ref=$2, client_secret=$3, updated_at=now() WHERE id=$1", [
      payment.id,
      intent.ref,
      intent.clientSecret,
    ]);
    // Whoever closes the page still needs the account number. Sent once per payment, however often the page is opened.
    if (intent.action?.type === "instructions")
      await enqueue(
        this.pool,
        storeId,
        co.email,
        "payment_instructions",
        {
          amount: payment.amount,
          currency: payment.currency,
          reference: intent.action.reference,
          details: intent.action.details,
          until: new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: store.timezone }).format(
            co.expires_at,
          ),
        },
        `payment_instructions:${payment.id}`,
      );
    // Some providers answer at once. The order is created from a fresh look at the provider, exactly as after a webhook.
    if (intent.status !== "pending") await this.sync(provider.name, intent.ref);
    return {
      id: payment.id as string,
      provider: provider.name,
      providerRef: intent.ref,
      clientSecret: intent.clientSecret,
      status: intent.status,
      amount: payment.amount as number,
      currency: payment.currency as string,
      action: intent.action ?? null,
      failure: intent.failure ?? null,
    };
  }

  /**
   * The server or the line died between our note and the provider's answer, so this payment may never have reached anybody. Only matters
   * for providers that cannot recognise repeats: from them we would otherwise only ever ask, and the customer could not try again.
   */
  private unanswered(payment: any): boolean {
    return (
      this.uncancellable.includes(payment.provider) &&
      payment.data.requested === true &&
      !payment.data.answered &&
      !!payment.data.requestedAt &&
      Date.now() - Date.parse(payment.data.requestedAt) > UNANSWERED_AFTER_MS
    );
  }
  /** Commits our row before the provider is called: its id is the idempotency key, so a retry after a crash cannot create a second charge. */
  private begin(
    storeId: string,
    checkoutId: string,
    token: string,
    requested: string,
    offered: ReadonlySet<string>,
    details: Record<string, string>,
  ): Promise<{ co: any; payment?: any; inTheWay?: any; pointless?: Pointless[] }> {
    return tx(this.pool, async (c) => {
      const found =
        (await one(c, "SELECT cart_id FROM checkouts WHERE store_id=$1 AND id=$2 AND token_hash=$3", [
          storeId,
          checkoutId,
          sha256(token),
        ])) ?? fail("CHECKOUT_NOT_FOUND", "Checkout not found");
      const ordered = await cartIsOrdered(c, found.cart_id);
      const co = await one(c, "SELECT * FROM checkouts WHERE id=$1 FOR UPDATE", [checkoutId]);
      if (ordered && co.status !== "completed")
        fail("CONFLICT", "An earlier payment for this cart has gone through, so it is ordered already. The confirmation is in your inbox.");
      if (co.status === "completed" && requested === this.cash.name) {
        // The answer to the first request was lost on its way. The same question gets the same answer, and no second order.
        const placed = await one(c, "SELECT * FROM payments WHERE checkout_id=$1 AND provider=$2 AND order_id IS NOT NULL", [
          checkoutId,
          requested,
        ]);
        if (placed) return { co, payment: placed };
      }
      if (co.expires_at <= new Date() || co.status === "expired") fail("CHECKOUT_EXPIRED", "Checkout has expired");
      if (!["pending", "awaiting_payment"].includes(co.status)) fail("INVALID_STATE_TRANSITION", `Checkout is ${co.status}`);
      const due = await amountDue(c, co);
      if (co.status === "pending") await c.query("UPDATE checkouts SET status='awaiting_payment' WHERE id=$1", [co.id]);
      co.status = "awaiting_payment";
      if (due === 0) {
        await placeOrder(c, co, null, this.options.publicUrl);
        return { co };
      }
      if (!offered.has(requested)) fail("VALIDATION_ERROR", `Payment provider "${requested}" is not configured`);
      const open = await one(c, "SELECT * FROM payments WHERE checkout_id=$1 AND status='pending' FOR UPDATE", [co.id]);
      if (open) return open.provider === requested ? { co, payment: open } : { co, inTheWay: open };
      const provider = this.provider(requested);
      if (provider === this.cash) await this.assertCash(c, co, due, details.phone);
      const id = newId("pay");
      const payment = await one(
        c,
        `INSERT INTO payments (id,store_id,checkout_id,provider,provider_ref,amount,currency,status) VALUES ($1,$2,$3,$4,$5,$6,$7,'pending') RETURNING *`,
        [id, storeId, co.id, requested, provider.reference?.(id) ?? null, due, co.currency],
      );
      const hold =
        provider === this.bank
          ? ((await one(c, "SELECT bank_transfer FROM stores WHERE id=$1", [storeId])).bank_transfer.holdHours ?? 48) * 60
          : provider.holdMinutes;
      if (hold)
        co.expires_at = (
          await one(
            c,
            "UPDATE checkouts SET expires_at=GREATEST(expires_at, now() + make_interval(mins => $2)) WHERE id=$1 RETURNING expires_at",
            [co.id, hold],
          )
        ).expires_at;
      await emit(
        c,
        storeId,
        "payment.created",
        { payment: { id, provider: requested, amount: due, currency: co.currency, checkoutId: co.id } },
        `payment.created:${id}`,
      );
      if (provider === this.cash) {
        const pointless = await this.abandonOthers(c, co.cart_id, id);
        await placeOrder(c, co, id, this.options.publicUrl, due);
        return { co, payment, pointless };
      }
      return { co, payment };
    });
  }

  /**
   * Whether the courier may collect this order. A refused parcel costs the store the way there and back, so the store sets limits, and one
   * person cannot order without end. The phone number is completed in the checkout, because the courier calls it.
   */
  private async assertCash(c: pg.PoolClient, co: any, due: number, typed: string | undefined): Promise<void> {
    const rules: CashRules =
      (await one(c, "SELECT cash_on_delivery FROM stores WHERE id=$1", [co.store_id])).cash_on_delivery ??
      fail("VALIDATION_ERROR", "This store does not accept cash on delivery");
    const lines = co.lines as Line[];
    if (physical(lines).length !== lines.length)
      fail(
        "VALIDATION_ERROR",
        "Cash on delivery is only possible when everything in the order is sent as a parcel. Choose another payment.",
      );
    if (rules.countries && !rules.countries.includes(co.shipping_address.country))
      fail("VALIDATION_ERROR", "Cash on delivery is not possible in this country. Choose another payment.");
    if (rules.maxAmount !== undefined && due > rules.maxAmount)
      fail(
        "VALIDATION_ERROR",
        `Cash on delivery is possible up to ${formatAmount(rules.maxAmount, co.currency)}. Choose another payment.`,
        {
          maxAmount: rules.maxAmount,
        },
      );
    const phone = (typed?.trim() || co.shipping_address.phone) as string | undefined;
    if (!isPhone(phone)) fail("VALIDATION_ERROR", "Enter a phone number, so that the courier can reach you", { field: "phone" });
    // The same person ordering twice at once has to wait here, or both orders would count as the last one allowed.
    const digits = phone.replace(/\D/g, "").slice(-10);
    for (const key of [`email:${co.email.toLowerCase()}`, `phone:${digits}`])
      await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 14))", [`cash:${co.store_id}:${key}`]);
    const { n } = (await one(
      c,
      `SELECT count(*)::int AS n FROM orders WHERE store_id=$1 AND amount_due > 0 AND status<>'cancelled'
      AND (lower(email)=lower($2) OR right(regexp_replace(shipping_address->>'phone','\\D','','g'),10)=$3)`,
      [co.store_id, co.email, digits],
    ))!;
    if (n >= rules.maxOpenOrders)
      fail(
        "CONFLICT",
        "You have orders on their way that are not paid yet. Choose another payment, or order again once they have arrived.",
      );
    co.shipping_address = { ...co.shipping_address, phone };
    await c.query("UPDATE checkouts SET shipping_address=$2 WHERE id=$1", [co.id, co.shipping_address]);
  }

  /** The customer chose another method. Should the first payment arrive after all, it is surplus money and goes back. */
  private async giveUp(payment: any): Promise<void> {
    const provider = this.provider(payment.provider);
    if (payment.provider_ref) {
      const status = await provider.cancelIntent(payment.provider_ref);
      if (status === "succeeded") {
        await this.sync(payment.provider, payment.provider_ref);
        fail("CONFLICT", "The first payment has gone through. Your order is being created.");
      }
      if (status === "pending" && provider.cancellable !== false)
        fail("CONFLICT", "The first payment is still being processed. Please wait for its result.");
    }
    await this.abandon(this.pool, "id", payment.id);
  }
  /**
   * Our side of giving up. Where the request cannot be called off, the customer may still confirm it on the phone, and some gateways
   * never tell us. So those are asked about for two more days, less and less often. After that only the daily comparison looks.
   */
  private async abandon(q: Q, by: "id" | "checkout_id", id: string) {
    await q.query(
      `UPDATE payments SET status='cancelled', updated_at=now(), next_check_at=now() + interval '1 minute',
      watch_until=CASE WHEN provider = ANY($2) AND provider_ref IS NOT NULL THEN now() + interval '2 days' END WHERE ${by}=$1 AND status='pending'`,
      [id, this.uncancellable],
    );
  }

  /**
   * Brings one payment in line with what its provider says. Safe to call any number of times and from any number of places at once:
   * the checkout row lock lets one caller in, and everybody after it sees that the work is done.
   */
  async sync(providerName: string, ref: string): Promise<void> {
    const intent = await this.provider(providerName).retrieveIntent(ref);
    const result = await tx(this.pool, (c) => this.apply(c, providerName, ref, intent));
    if (result.state === "done") await this.callOff(result.pointless ?? []);
    if (result.state === "surplus") await this.returnSurplus(result.paymentId);
    if (result.state === "mismatch")
      fail("PAYMENT_FAILED", "The provider reports different payment details, so nothing was confirmed", { problem: result.problem });
  }
  private async callOff(pointless: Pointless[]): Promise<void> {
    for (const other of pointless)
      try {
        // Paid in the same moment? Then it is found here and goes back.
        if ((await this.provider(other.provider).cancelIntent(other.ref)) === "succeeded") await this.sync(other.provider, other.ref);
      } catch (e) {
        this.log(`${other.provider} payment ${other.ref} could not be called off: ${reasonOf(e)}`);
      }
  }
  /** The cart is ordered, so nobody needs to wait for its other payments. Answers with those that the provider has to be told about. */
  private async abandonOthers(c: Q, cartId: string, paymentId: string): Promise<Pointless[]> {
    const others = await many<{ id: string; provider: string; ref: string | null }>(
      c,
      `SELECT p.id, p.provider, p.provider_ref AS ref FROM payments p JOIN checkouts k ON k.id=p.checkout_id
      WHERE k.cart_id=$1 AND p.id<>$2 AND p.status='pending'`,
      [cartId, paymentId],
    );
    for (const p of others) await this.abandon(c, "id", p.id);
    return others.flatMap(({ provider, ref }) => (ref ? [{ provider, ref }] : []));
  }
  private async apply(
    c: pg.PoolClient,
    providerName: string,
    ref: string,
    intent: Awaited<ReturnType<PaymentProvider["retrieveIntent"]>>,
  ): Promise<Outcome> {
    const found = await one(
      c,
      "SELECT p.id, p.checkout_id, k.cart_id FROM payments p JOIN checkouts k ON k.id=p.checkout_id WHERE p.provider=$1 AND p.provider_ref=$2",
      [providerName, ref],
    );
    if (!found) fail("NOT_FOUND", "Unknown payment reference");
    const ordered = await cartIsOrdered(c, found.cart_id);
    const co = await one(c, "SELECT * FROM checkouts WHERE id=$1 FOR UPDATE", [found.checkout_id]);
    const pay = await one(c, "SELECT * FROM payments WHERE id=$1 FOR UPDATE", [found.id]);
    const event = { payment: { id: pay.id, provider: pay.provider, amount: pay.amount, currency: pay.currency, checkoutId: co.id } };
    if (intent.status !== "succeeded") {
      // We had given it up already, and now the gateway has too.
      if (intent.status !== "pending" && pay.watch_until) await c.query("UPDATE payments SET watch_until=NULL WHERE id=$1", [pay.id]);
      if (intent.status === "pending" || !canTransition(paymentTransitions, pay.status, intent.status)) return { state: "open" };
      await c.query("UPDATE payments SET status=$2, failure=$3, updated_at=now() WHERE id=$1", [
        pay.id,
        intent.status,
        intent.failure ?? null,
      ]);
      if (intent.status === "failed") {
        await emit(c, pay.store_id, "payment.failed", { ...event, reason: intent.failure ?? null }, `payment.failed:${pay.id}`);
        if (co.status === "awaiting_payment")
          await enqueue(
            c,
            co.store_id,
            co.email,
            "payment_failed",
            { amount: pay.amount, currency: pay.currency },
            `payment_failed:${pay.id}`,
          );
      }
      return { state: "open" };
    }
    if (pay.status === "succeeded") return pay.order_id ? { state: "done" } : { state: "surplus", paymentId: pay.id };

    const problem =
      intent.amount !== null && intent.amount !== pay.amount
        ? "amount"
        : intent.currency.toLowerCase() !== pay.currency
          ? "currency"
          : intent.ref !== ref || (intent.paymentId && intent.paymentId !== pay.id)
            ? "reference"
            : null;
    if (problem) {
      await this.refuse(c, pay, problem, {
        expected: { amount: pay.amount, currency: pay.currency },
        received: { amount: intent.amount, currency: intent.currency },
      });
      return { state: "mismatch", paymentId: pay.id, problem };
    }
    // "Paid" without saying how much, or for what, proves nothing. Neither confirmed nor refused: the next answer may be whole.
    const missing = intent.incomplete ?? (intent.amount === null && !this.provider(providerName).amountSignedByUs ? "the amount" : null);
    if (missing) {
      await alertStore(
        c,
        pay.store_id,
        "payment_review",
        {
          text: `${pay.provider} says that payment ${pay.id} (reference ${ref}) was paid, but its answer leaves out ${missing}. The order was not created. Look at the payment in the provider's dashboard. The server keeps asking.`,
        },
        `incomplete:${pay.id}`,
      );
      return { state: "open" };
    }
    await c.query("UPDATE payments SET status='succeeded', failure=NULL, watch_until=NULL, updated_at=now() WHERE id=$1", [pay.id]);
    await emit(c, pay.store_id, "payment.succeeded", event, `payment.succeeded:${pay.id}`);
    // A customer who has deleted the account in the meantime left no address to send anything to.
    if (ordered || co.email === DELETED_EMAIL) {
      // When another checkout of the same cart was faster, nothing that this one holds is needed any more.
      if (co.status === "awaiting_payment") await releaseCheckout(c, co, "cancelled");
      return { state: "surplus", paymentId: pay.id };
    }
    if (co.status === "expired" || co.status === "cancelled") {
      // The money is late. The order is still created if the coupon, the goods and the gift cards are available again.
      await c.query("SAVEPOINT late");
      try {
        // The customer may have begun again with the same cart. What the new checkout holds is needed for the one that is paid.
        const other = await one(
          c,
          "SELECT * FROM checkouts WHERE cart_id=$1 AND id<>$2 AND status IN ('pending','awaiting_payment') FOR UPDATE",
          [co.cart_id, co.id],
        );
        if (other) await releaseCheckout(c, other, "cancelled");
        await claimCouponsAgain(c, co as { id: string; email: string });
        await reserve(c, co.store_id, physical(co.lines as Line[]));
        await holdAgain(c, co.store_id, co.id);
      } catch (e) {
        if (!isCode(e, "INSUFFICIENT_STOCK") && !isCode(e, "INVALID_COUPON") && !isCardProblem(e)) throw e;
        await c.query("ROLLBACK TO SAVEPOINT late");
        return { state: "surplus", paymentId: pay.id };
      }
    }
    if ((await amountDue(c, co)) !== pay.amount) throw new Error(`Payment ${pay.id} does not match what is left to pay`);
    const pointless = await this.abandonOthers(c, co.cart_id, pay.id);
    await placeOrder(c, co, pay.id, this.options.publicUrl);
    return { state: "done", pointless };
  }
  /** Something about the money is not as agreed. Nothing is confirmed, and a person has to look at it. */
  private async refuse(c: Q, pay: any, problem: string, data: object) {
    await c.query(
      "UPDATE payments SET status=CASE WHEN status='pending' THEN 'failed' ELSE status END, failure=$2, watch_until=NULL, updated_at=now() WHERE id=$1",
      [pay.id, `The provider reported a different ${problem}`],
    );
    await audit(c, pay.store_id, "system", "payment.mismatch", pay.id, { problem, ...data });
    await alertStore(
      c,
      pay.store_id,
      "payment_review",
      {
        text: `Payment ${pay.id} (${pay.provider}) was not confirmed because the provider reported a different ${problem}. Compare it in the provider's dashboard before you do anything else.`,
      },
      `mismatch:${pay.id}:${problem}`,
    );
  }

  /** Money that belongs to no order: the customer paid twice, or too late for the last item. It is refunded without anybody asking. */
  private async returnSurplus(paymentId: string): Promise<void> {
    const pay = await one(
      this.pool,
      `SELECT p.*, (SELECT count(*)::int FROM refunds r WHERE r.payment_id=p.id AND r.status='failed') AS failures,
      p.amount - (SELECT COALESCE(sum(r.amount),0)::bigint FROM refunds r WHERE r.payment_id=p.id AND r.status<>'failed') AS remaining FROM payments p WHERE id=$1`,
      [paymentId],
    );
    if (pay?.status !== "succeeded" || pay.order_id || pay.remaining <= 0 || pay.failures >= 3) return;
    await this.refundPayment(
      pay.store_id,
      pay.id,
      pay.remaining,
      `surplus_${pay.id}_${pay.failures}`,
      "system",
      "Paid twice, or after the checkout had ended",
    );
  }

  // ---- Ending a checkout ----
  /** Calls off the payment first and releases the stock only when no money can arrive unnoticed. */
  async close(checkoutId: string, to: "expired" | "cancelled"): Promise<void> {
    const pay = await one(this.pool, "SELECT * FROM payments WHERE checkout_id=$1 AND status='pending' AND provider_ref IS NOT NULL", [
      checkoutId,
    ]);
    if (pay) {
      const provider = this.provider(pay.provider);
      const status = await provider.cancelIntent(pay.provider_ref);
      if (status === "succeeded") return this.sync(pay.provider, pay.provider_ref);
      if (status === "pending" && provider.cancellable !== false) fail("CONFLICT", "Payment is still processing");
    }
    await tx(this.pool, async (c) => {
      const co = await one(c, "SELECT * FROM checkouts WHERE id=$1 FOR UPDATE", [checkoutId]);
      if (!co || !["pending", "awaiting_payment"].includes(co.status)) return;
      await this.abandon(c, "checkout_id", checkoutId);
      await releaseCheckout(c, co, to);
    });
  }
  /** Also recovers lost webhooks: closing a checkout whose payment did succeed creates the order. */
  async expireDue(): Promise<number> {
    const due = await many(
      this.pool,
      "SELECT id FROM checkouts WHERE status IN ('pending','awaiting_payment') AND expires_at <= now() ORDER BY expires_at LIMIT 100",
    );
    let done = 0;
    for (const { id } of due) {
      try {
        await this.close(id, "expired");
        done++;
      } catch (e) {
        this.log(`expiry of ${id} failed: ${reasonOf(e)}`);
        // Let others go first next time, so one stuck checkout cannot block the queue.
        await this.pool.query(
          "UPDATE checkouts SET expires_at=now() + interval '5 minutes' WHERE id=$1 AND status='awaiting_payment' AND expires_at <= now()",
          [id],
        );
      }
    }
    return done;
  }

  // ---- Refunds ----
  /**
   * Gives back part or all of an order. Without a paymentId the provider payment is used first and gift cards after it.
   * A function decides inside the same transaction, while the order is locked, and may answer null when nothing is to be paid.
   */
  async refundOrder(storeId: string, orderId: string, request: RefundRequest, actor?: string): Promise<RefundResult>;
  async refundOrder(
    storeId: string,
    orderId: string,
    request: (c: pg.PoolClient) => Promise<RefundRequest | null>,
    actor?: string,
  ): Promise<RefundResult | null>;
  async refundOrder(
    storeId: string,
    orderId: string,
    request: RefundRequest | ((c: pg.PoolClient) => Promise<RefundRequest | null>),
    actor = "system",
  ): Promise<RefundResult | null> {
    const key = await tx(this.pool, async (c) => {
      const o = await lockOrder(c, storeId, orderId);
      const input = typeof request === "function" ? await request(c) : request;
      if (!input) return null;
      const payments = (await this.lockPayments(c, orderId)).filter((p) => !input.paymentId || p.id === input.paymentId);
      if (!payments.length) fail("NOT_FOUND", "This payment does not belong to the order");
      if (
        await this.repeated(
          c,
          storeId,
          input.key,
          input.amount,
          payments.map((p) => p.id),
        )
      )
        return input.key;
      if (o.status === "cancelling") fail("CONFLICT", "This order is being cancelled and its refund is already running");
      const parts = await this.split(c, payments, input.amount);
      await this.assertCardsReturned(c, storeId, orderId, parts, payments);
      await this.record(c, storeId, parts, input.key, actor, input.reason);
      return input.key;
    });
    return key === null ? null : this.run(storeId, key);
  }
  async refundPayment(
    storeId: string,
    paymentId: string,
    amount: number,
    key: string,
    actor = "system",
    reason?: string,
  ): Promise<RefundResult> {
    const pay = await one(this.pool, "SELECT order_id, status FROM payments WHERE store_id=$1 AND id=$2", [storeId, paymentId]);
    if (pay?.status !== "succeeded") fail("PAYMENT_FAILED", "Only successful payments can be refunded");
    if (pay.order_id) return this.refundOrder(storeId, pay.order_id, { amount, key, reason, paymentId }, actor);
    await tx(this.pool, async (c) => {
      const row = (await one(c, "SELECT * FROM payments WHERE id=$1 FOR UPDATE", [paymentId]))!;
      if (await this.repeated(c, storeId, key, amount, [paymentId])) return;
      await this.record(c, storeId, await this.split(c, [row], amount), key, actor, reason);
    });
    return this.run(storeId, key);
  }

  private lockPayments = (c: pg.PoolClient, orderId: string) =>
    many(c, "SELECT * FROM payments WHERE order_id=$1 AND status='succeeded' ORDER BY provider='gift_card', created_at, id FOR UPDATE", [
      orderId,
    ]);
  /** True when this key was used before for the same request. The stored refunds are then continued instead of made again. */
  private async repeated(c: Q, storeId: string, key: string, amount: number, paymentIds: string[]): Promise<boolean> {
    const before = await many(c, "SELECT payment_id, amount FROM refunds WHERE store_id=$1 AND group_key=$2", [storeId, key]);
    if (!before.length) return false;
    if (before.reduce((n, r) => n + r.amount, 0) !== amount || before.some((r) => !paymentIds.includes(r.payment_id)))
      fail("CONFLICT", "Idempotency key reused with different input");
    return true;
  }
  private async split(c: Q, payments: { id: string; amount: number }[], amount: number): Promise<Part[]> {
    const parts: Part[] = [];
    let left = amount;
    let available = 0;
    for (const p of payments) {
      const remaining =
        p.amount -
        (await one(c, "SELECT COALESCE(sum(amount),0)::bigint AS n FROM refunds WHERE payment_id=$1 AND status<>'failed'", [p.id])).n;
      available += remaining;
      const take = Math.min(left, remaining);
      if (take > 0) parts.push({ paymentId: p.id, amount: take });
      left -= take;
    }
    if (left > 0) fail("VALIDATION_ERROR", "Refund exceeds the remaining amount", { remaining: available });
    return parts;
  }
  /** Nobody gets the money back and keeps the gift cards it bought. */
  private async assertCardsReturned(c: Q, storeId: string, orderId: string, parts: Part[], payments: { id: string; amount: number }[]) {
    const { n } = await one(
      c,
      "SELECT COALESCE(sum(initial_amount),0)::bigint AS n FROM gift_cards WHERE store_id=$1 AND source='order' AND source_order_id=$2 AND status<>'cancelled'",
      [storeId, orderId],
    );
    if (n === 0) return;
    const paid = (await one(c, "SELECT COALESCE(sum(amount),0)::bigint AS n FROM payments WHERE order_id=$1", [orderId])).n;
    const refunded = (
      await one(
        c,
        "SELECT COALESCE(sum(r.amount),0)::bigint AS n FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE p.order_id=$1 AND r.status<>'failed'",
        [orderId],
      )
    ).n;
    const asked = parts.reduce((sum, p) => sum + p.amount, 0);
    if (payments.length && refunded + asked > paid - n)
      fail("CONFLICT", "This order includes gift cards that can still be spent. Cancel those cards first.", {
        refundable: Math.max(0, paid - n - refunded),
      });
  }
  private async record(c: Q, storeId: string, parts: Part[], key: string, actor: string, reason?: string) {
    for (const [i, part] of parts.entries()) {
      const id = newId("re");
      await c.query(
        "INSERT INTO refunds (id,store_id,payment_id,amount,idempotency_key,group_key,status,actor,reason) VALUES ($1,$2,$3,$4,$5,$6,'pending',$7,$8)",
        [id, storeId, part.paymentId, part.amount, i === 0 ? key : `${key}#${i}`, key, actor, reason ?? null],
      );
      await audit(c, storeId, actor, "refund.requested", part.paymentId, { amount: part.amount, refundId: id, reason });
    }
  }
  /** Carries out every unfinished part of a request. A part that fails for a technical reason stays pending and is continued by the worker. */
  private async run(storeId: string, key: string): Promise<RefundResult> {
    const open = await many(
      this.pool,
      "SELECT id FROM refunds WHERE store_id=$1 AND group_key=$2 AND status='pending' ORDER BY length(idempotency_key), idempotency_key",
      [storeId, key],
    );
    for (const r of open) await this.execute(r.id).catch((e) => this.log(`refund ${r.id} will be retried: ${reasonOf(e)}`));
    const refunds = await many(
      this.pool,
      `SELECT r.id, r.payment_id AS "paymentId", p.provider, r.amount, r.status, r.failure FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.store_id=$1 AND r.group_key=$2 ORDER BY length(r.idempotency_key), r.idempotency_key`,
      [storeId, key],
    );
    const has = (status: RefundStatus) => refunds.some((r) => r.status === status);
    return {
      key,
      amount: refunds.reduce((n, r) => n + r.amount, 0),
      status: has("failed") ? "failed" : has("pending") ? "pending" : "succeeded",
      refunds,
    };
  }

  private async execute(refundId: string): Promise<void> {
    const r = await one(
      this.pool,
      "SELECT r.*, p.provider, p.provider_ref AS payment_ref, p.currency, p.gift_card_id FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=$1",
      [refundId],
    );
    if (r?.status !== "pending") return;
    if (r.gift_card_id) await tx(this.pool, (c) => this.settle(c, refundId, null, "succeeded"));
    else {
      const provider = this.provider(r.provider);
      if (r.provider_ref) {
        if (!provider.retrieveRefund) return;
        const now = await provider.retrieveRefund({ ref: r.provider_ref, paymentRef: r.payment_ref });
        await this.report(refundId, r.provider_ref, now.status, now.failure);
      } else if (provider.refund) {
        const result = await provider.refund({ ref: r.payment_ref, amount: r.amount, currency: r.currency, idempotencyKey: refundId });
        await this.report(refundId, result.ref, result.status, result.failure);
      } else {
        // No refund API. Staff send the money and confirm it; until then the refund is pending and says so.
        await this.pool.query(
          "INSERT INTO manual_transfers (ref,store_id,direction,amount,currency) VALUES ($1,$2,'out',$3,$4) ON CONFLICT DO NOTHING",
          [refundId, r.store_id, r.amount, r.currency],
        );
        return;
      }
    }
    await this.afterRefund(refundId);
  }
  /** Books a result and then finishes whatever was waiting for it. */
  async report(refundId: string, ref: string | null, status: RefundStatus, failure?: string): Promise<void> {
    await tx(this.pool, (c) => this.settle(c, refundId, ref || null, status, failure));
    await this.afterRefund(refundId);
  }
  /** The only place a refund changes state. Late, repeated or out-of-order reports are ignored instead of moving it backwards. */
  private async settle(c: pg.PoolClient, refundId: string, ref: string | null, status: RefundStatus, failure?: string): Promise<void> {
    const info = (await one(
      c,
      `SELECT p.id AS payment_id, p.order_id, p.gift_card_id, p.currency, p.provider, k.email, k.customer_id FROM refunds r JOIN payments p ON p.id=r.payment_id JOIN checkouts k ON k.id=p.checkout_id WHERE r.id=$1`,
      [refundId],
    ))!;
    const order = info.order_id ? await one(c, "SELECT id, number, total FROM orders WHERE id=$1 FOR UPDATE", [info.order_id]) : undefined;
    const r = (await one(c, "SELECT * FROM refunds WHERE id=$1 FOR UPDATE", [refundId]))!;
    if (ref) await c.query("UPDATE refunds SET provider_ref=COALESCE(provider_ref,$2) WHERE id=$1", [refundId, ref]);
    if (r.status === status || !canTransition(refundTransitions, r.status, status)) return;
    const giftCardId = info.gift_card_id
      ? await credit(c, { id: refundId, amount: r.amount, store_id: r.store_id, payment_id: r.payment_id }, info.gift_card_id, {
          email: info.email,
          id: info.customer_id,
          orderId: info.order_id,
        })
      : undefined;
    await c.query("UPDATE refunds SET status=$2, provider_ref=COALESCE(provider_ref,$3), failure=$4, settled_at=now() WHERE id=$1", [
      refundId,
      status,
      ref,
      failure ?? null,
    ]);
    if (order) await updatePaymentStatus(c, order.id);
    await audit(c, r.store_id, "system", `refund.${status}`, r.payment_id, { refundId, amount: r.amount, failure, giftCardId });
    const refund = { id: refundId, paymentId: r.payment_id, provider: info.provider, amount: r.amount, currency: info.currency };
    if (status === "succeeded") {
      await enqueue(
        c,
        r.store_id,
        info.email,
        "refund",
        { amount: r.amount, currency: info.currency, toGiftCard: !!info.gift_card_id },
        `refund:${refundId}`,
      );
      await emit(c, r.store_id, "payment.refunded", { refund, orderId: info.order_id }, `payment.refunded:${refundId}`);
      if (order)
        await emit(
          c,
          r.store_id,
          "order.refunded",
          { refund: { id: refundId, amount: r.amount }, order: await getOrder(c, r.store_id, order.id, null) },
          `order.refunded:${refundId}`,
        );
    } else
      await alertStore(
        c,
        r.store_id,
        "refund_failed",
        { number: order?.number, amount: r.amount, currency: info.currency, reason: failure ?? "no reason was given" },
        `refund_failed:${refundId}`,
      );
  }
  private async afterRefund(refundId: string): Promise<void> {
    const r = await one(
      this.pool,
      "SELECT r.store_id, r.group_key, o.id AS order_id, o.status FROM refunds r JOIN payments p ON p.id=r.payment_id LEFT JOIN orders o ON o.id=p.order_id WHERE r.id=$1",
      [refundId],
    );
    if (r?.status === "cancelling") await finishCancel(this.pool, r.store_id, r.order_id);
    if (r) await settleReturn(this.pool, r.store_id, r.group_key);
  }

  /**
   * Cancels an order and returns its stock. Everything that has not been refunded yet is refunded first, and the order
   * stays "cancelling" until that is confirmed. If the refund is declined, the order goes back to what it was.
   */
  async cancelOrder(storeId: string, orderId: string, actor = "system", reason?: string) {
    const groups = await tx(this.pool, async (c) => {
      const o = await lockOrder(c, storeId, orderId);
      if (o.fulfillment_status !== "unfulfilled") await this.assertRefused(c, o);
      if (o.status !== "cancelling") {
        assertTransition(orderTransitions, o.status, "cancelling");
        await blockOrderCards(c, storeId, orderId);
        await c.query("UPDATE orders SET status='cancelling', cancel_from=$2 WHERE id=$1", [orderId, o.status]);
        await audit(c, storeId, actor, "order.cancelling", orderId, { from: o.status, reason });
        await emit(c, storeId, "order.updated", { order: await getOrder(c, storeId, orderId, null) });
      }
      const payments = await this.lockPayments(c, orderId);
      const sums = await one(
        c,
        `SELECT COALESCE(sum(r.amount) FILTER (WHERE r.status<>'failed'),0)::bigint AS returned, count(*) FILTER (WHERE r.group_key LIKE 'cancel\\_%')::int AS tries FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE p.order_id=$1`,
        [orderId],
      );
      const left = payments.reduce((n, p) => n + p.amount, 0) - sums.returned;
      const group = `cancel_${orderId}_${sums.tries}`;
      if (left > 0) await this.record(c, storeId, await this.split(c, payments, left), group, actor, reason ?? "Order cancelled");
      const pending = await many(
        c,
        "SELECT DISTINCT r.group_key FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE p.order_id=$1 AND r.status='pending'",
        [orderId],
      );
      return pending.map((r) => r.group_key as string);
    });
    // Also continues what an earlier attempt left behind. Every refund has its own idempotency key, so nothing is paid out twice.
    for (const group of groups) await this.run(storeId, group);
    if ((await finishCancel(this.pool, storeId, orderId, actor)) === "reverted")
      fail("REFUND_FAILED", "The refund was declined, so the order was not cancelled");
    return getOrder(this.pool, storeId, orderId, null);
  }

  /** A parcel that was sent can only be cancelled when the customer did not take it, so that no cash can come in any more. */
  private async assertRefused(c: Q, o: any) {
    if (o.amount_due === 0) fail("INVALID_STATE_TRANSITION", "A shipped order cannot be cancelled");
    const back = await one(c, "SELECT 1 FROM shipments WHERE store_id=$1 AND order_id=$2 AND status='returned'", [o.store_id, o.id]);
    if (!back) fail("INVALID_STATE_TRANSITION", "The parcel is still on its way. Mark it as returned first, and cancel the order then.");
  }

  // ---- Messages from providers ----
  /**
   * Stores the message and acts on it. The caller has checked the signature. A repeated message finds its row and stops here,
   * however many arrive at the same moment. If acting fails or this process dies, the worker continues from the stored row.
   */
  async receive(providerName: string, event: ProviderEvent): Promise<"processed" | "stored" | "duplicate"> {
    const row = (await one(
      this.pool,
      `INSERT INTO payment_events (provider,event_id,event,attempts,next_attempt_at) VALUES ($1,$2,$3,1, now() + interval '2 minutes')
      ON CONFLICT (provider,event_id) DO UPDATE SET duplicates=payment_events.duplicates+1 RETURNING (xmax = 0) AS first`,
      [providerName, event.id, JSON.stringify(event)],
    ))!;
    if (!row.first) return "duplicate";
    return (await this.process(providerName, event, 1)) ? "processed" : "stored";
  }
  private async process(provider: string, event: ProviderEvent, attempt: number): Promise<boolean> {
    try {
      const pay = await this.act(provider, event, attempt);
      await this.pool.query(
        "UPDATE payment_events SET status=$3, payment_id=$4, store_id=$5, last_error=NULL, processed_at=now() WHERE provider=$1 AND event_id=$2",
        [provider, event.id, pay ? "processed" : "ignored", pay?.id ?? null, pay?.store_id ?? null],
      );
      return true;
    } catch (e) {
      // A refused message stays refused. Anything else may work later.
      const final = isCode(e, "PAYMENT_FAILED") || attempt >= MAX_EVENT_ATTEMPTS;
      const delay = Math.min(3600, 30 * 2 ** (attempt - 1));
      await this.pool.query(
        `UPDATE payment_events SET status=$3, last_error=$4, next_attempt_at=now() + make_interval(secs => $5),
        store_id=COALESCE(store_id,(SELECT store_id FROM payments WHERE provider=$1 AND provider_ref=$6)), payment_id=COALESCE(payment_id,(SELECT id FROM payments WHERE provider=$1 AND provider_ref=$6)) WHERE provider=$1 AND event_id=$2`,
        [provider, event.id, final ? "failed" : "received", reasonOf(e).slice(0, 500), delay, event.ref],
      );
      this.log(`${provider} event ${event.id}: ${reasonOf(e)}`);
      return false;
    }
  }
  /** Returns the payment the message was about, or null when it is not one of ours. */
  private async act(providerName: string, event: ProviderEvent, attempt: number): Promise<{ id: string; store_id: string } | null> {
    const provider = this.provider(providerName);
    let pay = await one(this.pool, "SELECT * FROM payments WHERE provider=$1 AND provider_ref=$2", [providerName, event.ref]);
    if (!pay && event.paymentId) {
      // We stopped between creating the payment and saving its reference. The provider returned our id, so the two can be joined again.
      const lost = await one(this.pool, "SELECT * FROM payments WHERE id=$1 AND provider=$2 AND provider_ref IS NULL", [
        event.paymentId,
        providerName,
      ]);
      if (!lost) return null;
      const intent = await provider.retrieveIntent(event.ref);
      if (intent.paymentId !== lost.id) fail("PAYMENT_FAILED", "The provider does not confirm that this payment is ours");
      pay = await one(this.pool, "UPDATE payments SET provider_ref=$2, client_secret=$3, updated_at=now() WHERE id=$1 RETURNING *", [
        lost.id,
        event.ref,
        intent.clientSecret,
      ]);
    }
    if (!pay) {
      if (attempt < 5) throw new Error("Unknown payment reference");
      return null;
    }
    const wrong =
      event.paymentId && event.paymentId !== pay.id
        ? "reference"
        : event.type === "payment.updated" && event.amount !== undefined && event.amount !== pay.amount
          ? "amount"
          : event.currency && event.currency.toLowerCase() !== pay.currency
            ? "currency"
            : null;
    if (wrong) {
      await this.refuse(this.pool, pay, wrong, {
        event: event.id,
        expected: { id: pay.id, amount: pay.amount, currency: pay.currency },
        received: { id: event.paymentId, amount: event.amount, currency: event.currency },
      });
      fail("PAYMENT_FAILED", `The message names a different ${wrong}, so it was not used`);
    }
    if (event.type === "payment.updated") await this.sync(providerName, event.ref);
    else if (event.type === "refund.updated") await this.refundReported(provider, pay, event.refund!);
    else await this.dispute(pay, event.dispute!);
    return pay;
  }

  /** A refund changed at the provider. It may be one of ours, or one that somebody made in the provider's own dashboard. */
  async refundReported(provider: PaymentProvider, pay: any, reported: NonNullable<ProviderEvent["refund"]>): Promise<void> {
    // Messages can arrive in the wrong order, so the provider is asked for the state of this moment where that is possible.
    const now = provider.retrieveRefund ? await provider.retrieveRefund({ ref: reported.ref, paymentRef: pay.provider_ref }) : reported;
    const find = () =>
      one(
        this.pool,
        `SELECT * FROM refunds WHERE payment_id=$1 AND (provider_ref=$2 OR id=$3 OR ($3::text IS NULL AND provider_ref IS NULL AND status='pending' AND amount=$4)) ORDER BY provider_ref=$2 DESC NULLS LAST, id=$3 DESC NULLS LAST LIMIT 1`,
        [pay.id, reported.ref, reported.refundId ?? null, reported.amount],
      );
    let row = await find();
    if (!row) {
      const id = newId("re");
      row = await one(
        this.pool,
        `INSERT INTO refunds (id,store_id,payment_id,amount,idempotency_key,group_key,status,provider_ref,actor,reason) VALUES ($1,$2,$3,$4,$5,$5,'pending',$6,'provider','Refunded in the provider''s dashboard')
        ON CONFLICT (store_id,idempotency_key) DO UPDATE SET amount=refunds.amount RETURNING *`,
        [id, pay.store_id, pay.id, reported.amount, `external_${reported.ref}`, reported.ref],
      );
    }
    if (row.amount !== reported.amount) {
      await this.refuse(this.pool, pay, "refund amount", { refundId: row.id, expected: row.amount, received: reported.amount });
      fail("PAYMENT_FAILED", "The refund has a different amount at the provider");
    }
    await this.report(row.id, reported.ref, now.status, (now as { failure?: string }).failure);
  }
  /** The customer's bank took the money back, or is thinking about it. A lost dispute counts as money returned. */
  private async dispute(pay: any, d: NonNullable<ProviderEvent["dispute"]>): Promise<void> {
    await tx(this.pool, async (c) => {
      const order = pay.order_id ? await lockOrder(c, pay.store_id, pay.order_id) : undefined;
      const now = (await one(c, "SELECT * FROM payments WHERE id=$1 FOR UPDATE", [pay.id]))!;
      if (now.dispute_status === d.status || (d.status === "open" && now.dispute_status)) return;
      await c.query("UPDATE payments SET dispute_status=$2, updated_at=now() WHERE id=$1", [pay.id, d.status]);
      if (d.status === "lost") {
        const { n } = (await one(c, "SELECT COALESCE(sum(amount),0)::bigint AS n FROM refunds WHERE payment_id=$1 AND status<>'failed'", [
          pay.id,
        ]))!;
        const amount = Math.min(d.amount, now.amount - n);
        if (amount > 0)
          await c.query(
            `INSERT INTO refunds (id,store_id,payment_id,amount,idempotency_key,group_key,status,provider_ref,kind,actor,reason,settled_at) VALUES ($1,$2,$3,$4,$5,$5,'succeeded',$6,'chargeback','provider','Dispute lost',now()) ON CONFLICT DO NOTHING`,
            [newId("re"), pay.store_id, pay.id, amount, `chargeback_${d.ref}`, d.ref],
          );
        if (order) await updatePaymentStatus(c, order.id);
      }
      await audit(c, pay.store_id, "system", `payment.dispute_${d.status}`, pay.id, { dispute: d.ref, amount: d.amount });
      await alertStore(
        c,
        pay.store_id,
        "payment_review",
        {
          text:
            d.status === "open"
              ? `A customer disputes payment ${pay.id}${order ? ` for order #${order.number}` : ""}. Answer it in the ${pay.provider} dashboard before the deadline, and do not ship the order until it is settled.`
              : `The dispute about payment ${pay.id}${order ? ` for order #${order.number}` : ""} was ${d.status}.`,
        },
        `dispute:${d.ref}:${d.status}`,
      );
      await emit(
        c,
        pay.store_id,
        "payment.disputed",
        { paymentId: pay.id, orderId: pay.order_id, status: d.status, amount: d.amount },
        `payment.disputed:${d.ref}:${d.status}`,
      );
    });
  }

  // ---- Money that people confirm ----
  /** Staff or the courier received the cash of an order. Until then it counts as unpaid everywhere. Repeating it changes nothing. */
  async collectCash(storeId: string, orderId: string, input: { amount: number; reference?: string; note?: string }, actor: string) {
    return tx(this.pool, async (c) => {
      const o = await lockOrder(c, storeId, orderId);
      const pay =
        (await one(c, "SELECT * FROM payments WHERE store_id=$1 AND order_id=$2 AND provider=$3 FOR UPDATE", [
          storeId,
          orderId,
          this.cash.name,
        ])) ?? fail("NOT_FOUND", "This order is not paid in cash on delivery");
      if (pay.amount !== input.amount)
        fail(
          "VALIDATION_ERROR",
          "The cash you received is not what this order costs. Sort it out with the courier or the customer first.",
          {
            expected: pay.amount,
          },
        );
      if (pay.status === "succeeded") return getOrder(c, storeId, orderId, null);
      if (o.status === "cancelled" || o.status === "cancelling") fail("INVALID_STATE_TRANSITION", "Order is cancelled");
      await c.query("UPDATE payments SET status='succeeded', data=data || $2, updated_at=now() WHERE id=$1", [
        pay.id,
        { collectedBy: actor, collectedAt: new Date().toISOString(), ...(input.reference && { reference: input.reference }) },
      ]);
      await c.query("UPDATE orders SET amount_due=0 WHERE id=$1", [orderId]);
      await updatePaymentStatus(c, orderId);
      await audit(c, storeId, actor, "cash.collected", pay.id, input);
      const order = await getOrder(c, storeId, orderId, null);
      const payment = { id: pay.id, provider: pay.provider, amount: pay.amount, currency: pay.currency, checkoutId: pay.checkout_id };
      await emit(c, storeId, "payment.succeeded", { payment }, `payment.succeeded:${pay.id}`);
      await emit(c, storeId, "order.paid", { order }, `order.paid:${orderId}`);
      return order;
    });
  }
  /** Staff saw the customer's transfer on the bank statement. The amount must match, and one bank reference confirms one payment only. */
  async confirmTransfer(
    storeId: string,
    ref: string,
    input: { amount: number; bankReference: string; note?: string },
    actor: string,
  ): Promise<void> {
    await tx(this.pool, async (c) => {
      const t =
        (await one(c, "SELECT * FROM manual_transfers WHERE store_id=$1 AND ref=$2 AND direction='in' FOR UPDATE", [storeId, ref])) ??
        fail("NOT_FOUND", "Transfer not found");
      if (t.status === "succeeded" && t.bank_reference === input.bankReference.trim()) return;
      if (t.status === "succeeded") fail("CONFLICT", "This transfer was already confirmed with another bank reference");
      if (t.amount !== input.amount)
        fail(
          "VALIDATION_ERROR",
          "The amount you received is not the amount of this payment. Reject it and sort it out with the customer.",
          { expected: t.amount },
        );
      await c.query(
        "UPDATE manual_transfers SET status='succeeded', bank_reference=$3, note=$4, decided_by=$5, decided_at=now() WHERE store_id=$1 AND ref=$2",
        [storeId, ref, input.bankReference.trim(), input.note ?? null, actor],
      );
      await audit(c, storeId, actor, "bank_transfer.confirmed", ref, { amount: input.amount, bankReference: input.bankReference });
    });
    await this.sync(this.bank.name, ref);
  }
  async rejectTransfer(storeId: string, ref: string, note: string, actor: string): Promise<void> {
    const res = await this.pool.query(
      "UPDATE manual_transfers SET status='failed', note=$3, decided_by=$4, decided_at=now() WHERE store_id=$1 AND ref=$2 AND direction='in' AND status='pending'",
      [storeId, ref, note, actor],
    );
    if (!res.rowCount) fail("NOT_FOUND", "There is no open transfer with this reference");
    await audit(this.pool, storeId, actor, "bank_transfer.rejected", ref, { note });
    await this.sync(this.bank.name, ref);
  }
  /** Staff sent a refund by hand, or could not. Used for providers without a refund API. */
  async confirmPayout(
    storeId: string,
    refundId: string,
    input: { status: "succeeded" | "failed"; bankReference?: string; note?: string },
    actor: string,
  ): Promise<void> {
    if (input.status === "succeeded" && !input.bankReference?.trim())
      fail("VALIDATION_ERROR", "Enter the bank reference of the transfer you made");
    await tx(this.pool, async (c) => {
      const t =
        (await one(c, "SELECT * FROM manual_transfers WHERE store_id=$1 AND ref=$2 AND direction='out' FOR UPDATE", [storeId, refundId])) ??
        fail("NOT_FOUND", "Payout not found");
      if (t.status !== "pending") fail("CONFLICT", "This payout was already decided");
      await c.query(
        "UPDATE manual_transfers SET status=$3, bank_reference=$4, note=$5, decided_by=$6, decided_at=now() WHERE store_id=$1 AND ref=$2",
        [storeId, refundId, input.status, input.bankReference?.trim() || null, input.note ?? null, actor],
      );
      await audit(c, storeId, actor, `payout.${input.status}`, refundId, { bankReference: input.bankReference, note: input.note });
    });
    await this.report(
      refundId,
      input.bankReference?.trim() || null,
      input.status,
      input.status === "failed" ? input.note || "Staff could not send the money" : undefined,
    );
  }

  // ---- Background work: everything that was interrupted or never reported ----
  async work(): Promise<void> {
    const steps = [
      () => this.retryEvents(),
      () => this.checkPayments(),
      () => this.checkRefunds(),
      () => this.checkSurplus(),
      () => this.checkCancelling(),
    ];
    for (const step of steps) await step().catch((e) => this.log(`payment worker: ${(e as Error).stack}`));
  }
  private each = async (rows: any[], run: (row: any) => Promise<unknown>) => {
    for (const row of rows) await run(row).catch((e) => this.log(`payment worker: ${row.id ?? row.event_id}: ${reasonOf(e)}`));
  };
  private async retryEvents() {
    const due = await many(
      this.pool,
      `UPDATE payment_events SET attempts=attempts+1, next_attempt_at=now() + interval '2 minutes' WHERE (provider,event_id) IN
      (SELECT provider, event_id FROM payment_events WHERE status='received' AND next_attempt_at <= now() ORDER BY received_at LIMIT 50 FOR UPDATE SKIP LOCKED) RETURNING *`,
    );
    await this.each(due, (e) => this.process(e.provider, e.event, e.attempts));
  }
  private async checkPayments() {
    // Ask less and less often: every minute at first, then after a third of the payment's age. Somebody is waiting for an open payment,
    // perhaps for the cash paid at a shop hours later, so those are never left alone for more than ten minutes. An open payment that has an
    // order already is cash on delivery: nobody can be asked about that.
    const due = await many(
      this.pool,
      `UPDATE payments p SET next_check_at=due.again, watch_until=CASE WHEN p.watch_until > due.again THEN p.watch_until END
      FROM (SELECT id, now() + LEAST(GREATEST(interval '1 minute', (now() - created_at) / 3), CASE WHEN status='pending' THEN interval '10 minutes' END) AS again FROM payments
        WHERE (status='pending' OR watch_until IS NOT NULL) AND order_id IS NULL AND next_check_at <= now() ORDER BY next_check_at LIMIT 50 FOR UPDATE SKIP LOCKED) due
      WHERE p.id=due.id RETURNING p.*`,
    );
    await this.each(due, async (p) => {
      if (p.provider_ref) return this.sync(p.provider, p.provider_ref);
      // The server stopped while the provider was creating the payment. The same key returns the same payment.
      const co = (await one(this.pool, "SELECT * FROM checkouts WHERE id=$1", [p.checkout_id]))!;
      const intent = await this.provider(p.provider).createIntent({
        amount: p.amount,
        currency: p.currency,
        idempotencyKey: p.id,
        metadata: { storeId: p.store_id, checkoutId: co.id, paymentId: p.id },
        customer: { email: co.email },
        details: {},
        expiresAt: co.expires_at,
        repeated: true,
      });
      await this.pool.query(
        "UPDATE payments SET provider_ref=$2, client_secret=$3, updated_at=now() WHERE id=$1 AND provider_ref IS NULL",
        [p.id, intent.ref, intent.clientSecret],
      );
      await this.sync(p.provider, intent.ref);
    });
  }
  private async checkRefunds() {
    const due = await many(
      this.pool,
      `UPDATE refunds SET next_check_at=now() + GREATEST(interval '1 minute', LEAST(interval '6 hours', (now() - created_at) / 3)) WHERE id IN
      (SELECT id FROM refunds WHERE status='pending' AND next_check_at <= now() ORDER BY next_check_at LIMIT 50 FOR UPDATE SKIP LOCKED) RETURNING id`,
    );
    await this.each(due, (r) => this.execute(r.id));
    // Nobody should have to notice by themselves that a customer is still waiting for money.
    const stuck = await many(
      this.pool,
      `SELECT r.id, r.store_id, r.amount, p.currency, o.number FROM refunds r JOIN payments p ON p.id=r.payment_id LEFT JOIN orders o ON o.id=p.order_id
      WHERE r.status='pending' AND r.created_at < now() - interval '7 days' AND r.created_at > now() - interval '8 days'`,
    );
    for (const r of stuck)
      await alertStore(
        this.pool,
        r.store_id,
        "payment_review",
        {
          text: `A refund${r.number ? ` for order #${r.number}` : ""} has been pending for a week. Check it in the dashboard under Payments (${r.id}).`,
        },
        `refund_stuck:${r.id}`,
      );
  }
  private async checkSurplus() {
    const due = await many(
      this.pool,
      `UPDATE payments SET next_check_at=now() + interval '10 minutes' WHERE id IN (SELECT p.id FROM payments p WHERE p.status='succeeded' AND p.order_id IS NULL AND p.next_check_at <= now()
      AND p.amount > (SELECT COALESCE(sum(r.amount),0) FROM refunds r WHERE r.payment_id=p.id AND r.status<>'failed') ORDER BY p.next_check_at LIMIT 50 FOR UPDATE SKIP LOCKED) RETURNING id`,
    );
    await this.each(due, (p) => this.returnSurplus(p.id));
  }
  private async checkCancelling() {
    await this.each(await many(this.pool, "SELECT id, store_id FROM orders WHERE status='cancelling' ORDER BY id LIMIT 100"), (o) =>
      finishCancel(this.pool, o.store_id, o.id),
    );
  }
}

// ---- For staff ----
export async function listPayments(
  q: Q,
  storeId: string,
  f: { status?: string; provider?: string; search?: string; limit: number; offset: number },
) {
  const params: unknown[] = [storeId];
  let where = "p.store_id=$1";
  if (f.status) where += ` AND p.status=$${params.push(f.status)}`;
  if (f.provider) where += ` AND p.provider=$${params.push(f.provider)}`;
  const search = f.search?.trim();
  if (search) {
    const [text, number] = [params.push(search), params.push(Number(search.match(/^#?(\d{1,15})$/)?.[1] ?? -1))];
    where += ` AND p.id IN (SELECT id FROM payments WHERE store_id=$1 AND (id=$${text} OR provider_ref=$${text})
      UNION ALL SELECT x.id FROM checkouts k JOIN payments x ON x.checkout_id=k.id WHERE k.store_id=$1 AND k.email=lower($${text})
      UNION ALL SELECT x.id FROM orders o JOIN payments x ON x.order_id=o.id WHERE o.store_id=$1 AND o.number=$${number})`;
  }
  return many(
    q,
    `SELECT p.id, p.provider, p.provider_ref AS "providerRef", p.amount, p.currency, p.status, p.failure, p.dispute_status AS "disputeStatus", g.code_hint AS "giftCardHint", k.email, o.id AS "orderId", o.number AS "orderNumber", p.created_at AS "createdAt",
      (SELECT COALESCE(sum(r.amount) FILTER (WHERE r.status='succeeded'),0)::bigint FROM refunds r WHERE r.payment_id=p.id) AS refunded
    FROM (SELECT * FROM payments p WHERE ${where} ORDER BY p.created_at DESC, p.id LIMIT $${params.push(f.limit)} OFFSET $${params.push(f.offset)}) p
    JOIN checkouts k ON k.id=p.checkout_id LEFT JOIN orders o ON o.id=p.order_id LEFT JOIN gift_cards g ON g.id=p.gift_card_id ORDER BY p.created_at DESC, p.id`,
    params,
  );
}
export async function getPayment(q: Q, storeId: string, id: string) {
  const row =
    (await one(
      q,
      `SELECT p.id, p.provider, p.provider_ref AS "providerRef", p.amount, p.currency, p.status, p.failure, p.dispute_status AS "disputeStatus", p.checkout_id AS "checkoutId", p.order_id AS "orderId", p.created_at AS "createdAt", p.updated_at AS "updatedAt"
    FROM payments p WHERE p.store_id=$1 AND p.id=$2`,
      [storeId, id],
    )) ?? fail("NOT_FOUND", "Payment not found");
  const refunds = await listRefunds(q, storeId, { paymentId: id, limit: 100, offset: 0 });
  const events = await many(
    q,
    `SELECT event_id AS id, event->>'type' AS type, status, attempts, duplicates, last_error AS "lastError", received_at AS "receivedAt", processed_at AS "processedAt" FROM payment_events WHERE store_id=$1 AND payment_id=$2 ORDER BY received_at`,
    [storeId, id],
  );
  const history = await many(
    q,
    `SELECT actor, action, data, created_at AS "createdAt" FROM audit_logs WHERE store_id=$1 AND target=$2 ORDER BY id`,
    [storeId, id],
  );
  return { ...row, refunds, events, history };
}
export async function listRefunds(q: Q, storeId: string, f: { status?: string; paymentId?: string; limit: number; offset: number }) {
  return many(
    q,
    `SELECT r.id, r.payment_id AS "paymentId", p.provider, r.provider_ref AS "providerRef", r.amount, p.currency, r.status, r.kind, r.reason, r.failure, r.actor, o.id AS "orderId", o.number AS "orderNumber", r.created_at AS "createdAt", r.settled_at AS "settledAt",
      EXISTS (SELECT 1 FROM manual_transfers t WHERE t.ref=r.id AND t.direction='out' AND t.status='pending') AS "needsPayout"
    FROM refunds r JOIN payments p ON p.id=r.payment_id LEFT JOIN orders o ON o.id=p.order_id WHERE r.store_id=$1 AND ($2::text IS NULL OR r.status=$2) AND ($3::text IS NULL OR r.payment_id=$3) ORDER BY r.created_at DESC, r.id LIMIT $4 OFFSET $5`,
    [storeId, f.status ?? null, f.paymentId ?? null, f.limit, f.offset],
  );
}
export const listTransfers = (
  q: Q,
  storeId: string,
  f: { direction?: string; status?: string; search?: string; limit: number; offset: number },
) =>
  many(
    q,
    `SELECT t.ref, t.direction, t.amount, t.currency, t.status, t.bank_reference AS "bankReference", t.note, t.decided_by AS "decidedBy", t.decided_at AS "decidedAt", t.created_at AS "createdAt", k.email, o.number AS "orderNumber", o.id AS "orderId", k.expires_at AS "reservedUntil"
    FROM manual_transfers t LEFT JOIN refunds r ON r.id=t.ref AND t.direction='out' LEFT JOIN payments p ON p.id=r.payment_id OR (t.direction='in' AND p.provider='bank_transfer' AND p.provider_ref=t.ref)
    LEFT JOIN checkouts k ON k.id=p.checkout_id LEFT JOIN orders o ON o.id=p.order_id
    WHERE t.store_id=$1 AND ($2::text IS NULL OR t.direction=$2) AND ($3::text IS NULL OR t.status=$3)
      AND ($4::text IS NULL OR concat_ws(' ', t.ref, t.bank_reference, k.email) ILIKE $4) ORDER BY t.status='pending' DESC, t.created_at DESC, t.ref LIMIT $5 OFFSET $6`,
    [storeId, f.direction ?? null, f.status ?? null, f.search ? `%${f.search.replace(/[\\%_]/g, "\\$&")}%` : null, f.limit, f.offset],
  );
export const listPaymentEvents = (q: Q, storeId: string, f: { status?: string; limit: number; offset: number }) =>
  many(
    q,
    `SELECT provider, event_id AS id, event->>'type' AS type, payment_id AS "paymentId", status, attempts, duplicates, last_error AS "lastError", received_at AS "receivedAt", processed_at AS "processedAt" FROM payment_events
    WHERE store_id=$1 AND ($2::text IS NULL OR status=$2) ORDER BY received_at DESC, event_id LIMIT $3 OFFSET $4`,
    [storeId, f.status ?? null, f.limit, f.offset],
  );
