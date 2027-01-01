import { randomInt } from "node:crypto";
import type pg from "pg";
import { z } from "zod";
import { audit, many, newId, one, type Pool, type Q, sha256, tx } from "./db.js";
import { enqueue } from "./email.js";
import { CommerceError, fail } from "./errors.js";
import { emit } from "./events.js";
import { assertTransition, giftCardTransitions } from "./states.js";

/**
 * A gift card is money the store owes, so it works like an account and not like a coupon:
 *   - every movement is one row in gift_card_entries, which can never be changed or deleted
 *   - the balance is changed by a trigger on that table, in one atomic statement, and can never drop below zero
 *   - only a hash of the code is stored. Whoever reads the database cannot spend the cards.
 */
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // 32 characters without 0, 1, I and O.
/** 16 characters are 80 random bits. Guessing one is out of reach even without the limit on attempts. */
export const newGiftCardCode = (): string =>
  Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => ALPHABET[randomInt(32)]).join("")).join("-");
export const normalizeCode = (code: string): string => code.toUpperCase().replace(/[^A-Z0-9]/g, "");
const hashCode = (code: string) => sha256(normalizeCode(code));

export interface GiftCard {
  id: string;
  store_id: string;
  code_hint: string;
  currency: string;
  initial_amount: number;
  balance: number;
  status: "inactive" | "active" | "disabled" | "cancelled";
  expires_at: Date | null;
  customer_id: string | null;
  recipient_email: string | null;
  source_order_id: string | null;
}
type EntryKind = "issue" | "hold" | "release" | "capture" | "refund" | "adjust" | "void";

/** The only function that moves a balance. The reference makes the same movement impossible to book twice. */
async function book(
  c: pg.PoolClient,
  card: { id: string; store_id: string },
  e: { kind: EntryKind; amount: number; reference: string; actor: string; paymentId?: string; note?: string },
): Promise<number> {
  try {
    const row = await one(
      c,
      `INSERT INTO gift_card_entries (store_id,gift_card_id,kind,amount,payment_id,reference,actor,note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING balance_after`,
      [card.store_id, card.id, e.kind, e.amount, e.paymentId ?? null, e.reference, e.actor, e.note ?? null],
    );
    return row.balance_after;
  } catch (error) {
    if ((error as { constraint?: string }).constraint === "gift_cards_balance_check")
      fail("GIFT_CARD_EMPTY", "The gift card does not have enough balance");
    throw error;
  }
}
/** Each hold, release and refund of a payment gets its own number. The card row is locked, so the count is stable. */
async function nextReference(c: pg.PoolClient, kind: EntryKind, paymentId: string): Promise<string> {
  const { n } = (await one(c, "SELECT count(*)::int AS n FROM gift_card_entries WHERE payment_id=$1 AND kind=$2", [paymentId, kind]))!;
  return `${kind}:${paymentId}:${n + 1}`;
}
const lockCards = (c: pg.PoolClient, storeId: string, ids: string[]) =>
  many<GiftCard>(c, "SELECT * FROM gift_cards WHERE store_id=$1 AND id = ANY($2) ORDER BY id FOR UPDATE", [storeId, [...new Set(ids)]]);

function assertSpendable(card: GiftCard, currency: string) {
  // The same answer for unknown, blocked and not yet activated cards, so the form reveals nothing about them.
  if (card.status !== "active" || card.currency !== currency) fail("GIFT_CARD_INVALID", "This gift card cannot be used");
  if (card.expires_at && card.expires_at <= new Date()) fail("GIFT_CARD_EXPIRED", "This gift card has expired");
}

// ---- Creating cards ----
export const giftCardInput = z
  .object({
    amount: z.number().int().min(1).max(1_000_000_000),
    quantity: z.number().int().min(1).max(100).default(1),
    /** An inactive card cannot be spent until it is activated, for example when it is handed over at the till. */
    active: z.boolean().default(true),
    expiresAt: z.iso.datetime({ offset: true }).nullable().optional(),
    recipientEmail: z.email().optional(),
    recipientName: z.string().trim().max(200).optional(),
    message: z.string().max(500).optional(),
    note: z.string().max(500).optional(),
  })
  .strict()
  .refine((v) => v.quantity === 1 || !v.recipientEmail, "Send one card at a time to a recipient");
export interface IssueInput {
  amount: number;
  active?: boolean;
  expiresAt?: Date | null;
  customerId?: string | null;
  recipientEmail?: string;
  recipientName?: string;
  message?: string;
  note?: string;
  source: "staff" | "order" | "refund";
  sourceOrderId?: string;
  actor: string;
}
/** Returns the code. It is shown or emailed once and cannot be read again later. */
export async function issue(
  c: pg.PoolClient,
  storeId: string,
  i: IssueInput,
): Promise<{ id: string; code: string; hint: string; expiresAt: Date | null }> {
  const store = (await one(c, "SELECT currency, gift_card_valid_days FROM stores WHERE id=$1", [storeId]))!;
  const expiresAt =
    i.expiresAt !== undefined
      ? i.expiresAt
      : store.gift_card_valid_days
        ? new Date(Date.now() + store.gift_card_valid_days * 86_400_000)
        : null;
  if (expiresAt && expiresAt <= new Date()) fail("VALIDATION_ERROR", "The expiry date has already passed");
  const code = newGiftCardCode();
  const id = newId("gift");
  const active = i.active ?? true;
  const recipient = i.recipientEmail?.toLowerCase() ?? null;
  await c.query(
    `INSERT INTO gift_cards (id,store_id,code_hash,code_hint,currency,initial_amount,status,expires_at,customer_id,recipient_email,recipient_name,message,note,source,source_order_id,created_by,activated_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,CASE WHEN $7='active' THEN now() END)`,
    [
      id,
      storeId,
      hashCode(code),
      code.slice(-4),
      store.currency,
      i.amount,
      active ? "active" : "inactive",
      expiresAt,
      i.customerId ?? null,
      recipient,
      i.recipientName ?? null,
      i.message ?? null,
      i.note ?? null,
      i.source,
      i.sourceOrderId ?? null,
      i.actor,
    ],
  );
  await book(c, { id, store_id: storeId }, { kind: "issue", amount: i.amount, reference: "issue", actor: i.actor });
  await audit(c, storeId, i.actor, "gift_card.created", id, { amount: i.amount, source: i.source });
  await emit(c, storeId, "gift_card.created", {
    giftCard: { id, hint: code.slice(-4), amount: i.amount, currency: store.currency, source: i.source, orderId: i.sourceOrderId ?? null },
  });
  // The code travels in the queued email only. Its data is wiped as soon as it is sent.
  if (recipient)
    await enqueue(
      c,
      storeId,
      recipient,
      "gift_card",
      {
        code,
        amount: i.amount,
        currency: store.currency,
        name: i.recipientName,
        message: i.message,
        until: expiresAt?.toISOString().slice(0, 10),
      },
      `gift_card:${id}`,
    );
  return { id, code, hint: code.slice(-4), expiresAt };
}
export async function createGiftCards(pool: Pool, storeId: string, input: z.infer<typeof giftCardInput>, actor: string) {
  const { quantity, expiresAt, ...rest } = input;
  return tx(pool, async (c) => {
    const cards: Awaited<ReturnType<typeof issue>>[] = [];
    for (let n = 0; n < quantity; n++)
      cards.push(
        await issue(c, storeId, {
          ...rest,
          ...(expiresAt !== undefined && { expiresAt: expiresAt ? new Date(expiresAt) : null }),
          source: "staff",
          actor,
        }),
      );
    return cards;
  });
}

// ---- Paying with cards ----
export const MAX_CARDS = 5;
export interface CardChoice {
  codes: string[];
  ids: string[];
  customerId: string | null;
}
/** Turns codes, and the saved cards of a signed-in customer, into card ids without revealing why a code did not work. */
export async function findCards(q: Q, storeId: string, choice: CardChoice): Promise<string[]> {
  const ids: string[] = [];
  for (const code of choice.codes)
    ids.push(
      (await one(q, "SELECT id FROM gift_cards WHERE store_id=$1 AND code_hash=$2", [storeId, hashCode(code)]))?.id ??
        fail("GIFT_CARD_INVALID", "This gift card cannot be used"),
    );
  for (const id of choice.ids) {
    const own =
      choice.customerId &&
      (await one(q, "SELECT 1 FROM gift_cards WHERE store_id=$1 AND id=$2 AND customer_id=$3", [storeId, id, choice.customerId]));
    if (!own) fail("GIFT_CARD_INVALID", "This gift card cannot be used");
    ids.push(id);
  }
  const unique = [...new Set(ids)];
  if (unique.length > MAX_CARDS) fail("VALIDATION_ERROR", `Use at most ${MAX_CARDS} gift cards for one order`);
  return unique;
}
/** What the cards would cover, in the order the customer gave them. Changes nothing. Money held by the cart's own open checkout counts as there. */
export async function previewCards(q: Q, storeId: string, ids: string[], payable: number, currency: string, ownCheckoutId?: string) {
  const cards = await many<GiftCard>(
    q,
    `SELECT g.*, g.balance + COALESCE((SELECT sum(p.amount) FROM payments p WHERE p.gift_card_id=g.id AND p.checkout_id=$3 AND p.status='authorized'),0)::bigint AS balance
    FROM gift_cards g WHERE g.store_id=$1 AND g.id = ANY($2)`,
    [storeId, ids, ownCheckoutId ?? null],
  );
  let left = payable;
  return ids.map((id) => {
    const card = cards.find((c) => c.id === id)!;
    assertSpendable(card, currency);
    const amount = Math.min(card.balance, left);
    left -= amount;
    return { id, hint: card.code_hint, balance: card.balance, amount };
  });
}

/** Sets the money aside for a checkout. Two checkouts spending the same card at once wait for each other here, and the second sees what is left. */
export async function hold(
  c: pg.PoolClient,
  co: { id: string; storeId: string; currency: string },
  ids: string[],
  payable: number,
): Promise<number> {
  const cards = new Map((await lockCards(c, co.storeId, ids)).map((card) => [card.id, card]));
  let covered = 0;
  for (const id of ids) {
    const card = cards.get(id) ?? fail("GIFT_CARD_INVALID", "This gift card cannot be used");
    assertSpendable(card, co.currency);
    if (card.balance === 0) fail("GIFT_CARD_EMPTY", `The gift card ending in ${card.code_hint} has no balance left`);
    const amount = Math.min(card.balance, payable - covered);
    if (amount === 0) break; // Everything is covered. Cards that are not needed stay untouched.
    // A changed checkout may take the same card again. It then keeps its payment row with the new amount.
    const { id: paymentId } = (await one(
      c,
      `INSERT INTO payments (id,store_id,checkout_id,provider,provider_ref,gift_card_id,amount,currency,status) VALUES ($1,$2,$3,'gift_card',$1,$4,$5,$6,'authorized')
      ON CONFLICT (checkout_id, gift_card_id) WHERE gift_card_id IS NOT NULL DO UPDATE SET status='authorized', amount=EXCLUDED.amount, updated_at=now() RETURNING id`,
      [newId("pay"), co.storeId, co.id, id, amount, co.currency],
    ))!;
    await book(c, card, {
      kind: "hold",
      amount: -amount,
      paymentId,
      reference: await nextReference(c, "hold", paymentId),
      actor: "checkout",
    });
    covered += amount;
  }
  return covered;
}
type CardPayment = { id: string; gift_card_id: string; store_id: string; amount: number; currency: string };
const cardPayments = (c: pg.PoolClient, checkoutId: string, status: "authorized" | "cancelled") =>
  many<CardPayment>(
    c,
    "SELECT * FROM payments WHERE checkout_id=$1 AND provider='gift_card' AND status=$2 AND amount > 0 ORDER BY gift_card_id FOR UPDATE",
    [checkoutId, status],
  );

/** The checkout was cancelled or ran out: everything that was set aside goes back to the cards. */
export async function release(c: pg.PoolClient, storeId: string, checkoutId: string) {
  const held = await cardPayments(c, checkoutId, "authorized");
  await lockCards(
    c,
    storeId,
    held.map((p) => p.gift_card_id),
  );
  for (const p of held) {
    await book(
      c,
      { id: p.gift_card_id, store_id: storeId },
      { kind: "release", amount: p.amount, paymentId: p.id, reference: await nextReference(c, "release", p.id), actor: "checkout" },
    );
    await c.query("UPDATE payments SET status='cancelled', updated_at=now() WHERE id=$1", [p.id]);
  }
}
/** A payment arrived after the checkout had been given up. Takes the same amounts again, or throws when a card cannot cover its part any more. */
export async function holdAgain(c: pg.PoolClient, storeId: string, checkoutId: string) {
  const parts = await cardPayments(c, checkoutId, "cancelled");
  const cards = new Map(
    (
      await lockCards(
        c,
        storeId,
        parts.map((p) => p.gift_card_id),
      )
    ).map((card) => [card.id, card]),
  );
  for (const p of parts) {
    const card = cards.get(p.gift_card_id)!;
    assertSpendable(card, p.currency);
    await book(c, card, {
      kind: "hold",
      amount: -p.amount,
      paymentId: p.id,
      reference: await nextReference(c, "hold", p.id),
      actor: "checkout",
    });
    await c.query("UPDATE payments SET status='authorized', updated_at=now() WHERE id=$1", [p.id]);
  }
}
/** The order exists: what was set aside is now spent. The reference allows this once per payment. */
export async function capture(c: pg.PoolClient, storeId: string, checkoutId: string, orderId: string) {
  const held = await cardPayments(c, checkoutId, "authorized");
  await lockCards(
    c,
    storeId,
    held.map((p) => p.gift_card_id),
  );
  for (const p of held) {
    const balance = await book(
      c,
      { id: p.gift_card_id, store_id: storeId },
      { kind: "capture", amount: 0, paymentId: p.id, reference: `capture:${p.id}`, actor: "checkout" },
    );
    await c.query("UPDATE payments SET status='succeeded', order_id=$2, updated_at=now() WHERE id=$1", [p.id, orderId]);
    await emit(
      c,
      storeId,
      "gift_card.redeemed",
      { giftCard: { id: p.gift_card_id, balance }, amount: p.amount, orderId },
      `gift_card.redeemed:${p.id}`,
    );
  }
}

/** Puts refunded money back. Nobody loses a refund because the card expired or was cancelled in the meantime. */
export async function credit(
  c: pg.PoolClient,
  refund: { id: string; amount: number; store_id: string; payment_id: string },
  cardId: string,
  customer: { email: string; id: string | null; orderId: string | null },
) {
  const card = (await lockCards(c, refund.store_id, [cardId]))[0]!;
  if (card.status === "cancelled") {
    const { id } = await issue(c, refund.store_id, {
      amount: refund.amount,
      source: "refund",
      sourceOrderId: customer.orderId ?? undefined,
      customerId: customer.id,
      recipientEmail: customer.email,
      actor: "system",
      note: `Replaces the cancelled card ending in ${card.code_hint}`,
    });
    return id;
  }
  await book(c, card, {
    kind: "refund",
    amount: refund.amount,
    paymentId: refund.payment_id,
    reference: `refund:${refund.id}`,
    actor: "system",
  });
  const soon = new Date(Date.now() + 90 * 86_400_000);
  if (card.expires_at && card.expires_at < soon) await c.query("UPDATE gift_cards SET expires_at=$2 WHERE id=$1", [cardId, soon]);
  return cardId;
}

// ---- Cards bought in an order ----
/** While an order is being cancelled its cards are blocked. Refuses if one of them was already spent. */
export async function blockOrderCards(c: pg.PoolClient, storeId: string, orderId: string) {
  const cards = await many<GiftCard>(
    c,
    "SELECT * FROM gift_cards WHERE store_id=$1 AND source='order' AND source_order_id=$2 ORDER BY id FOR UPDATE",
    [storeId, orderId],
  );
  if (cards.some((g) => g.status === "active" && g.balance !== g.initial_amount))
    fail("CONFLICT", "A gift card from this order has already been used, so the order cannot be cancelled");
  await c.query("UPDATE gift_cards SET status='disabled' WHERE id = ANY($1) AND status='active'", [cards.map((g) => g.id)]);
}
export async function settleOrderCards(c: pg.PoolClient, storeId: string, orderId: string, outcome: "cancelled" | "active", actor: string) {
  const cards = await many<GiftCard>(
    c,
    "SELECT * FROM gift_cards WHERE store_id=$1 AND source='order' AND source_order_id=$2 AND status='disabled' ORDER BY id FOR UPDATE",
    [storeId, orderId],
  );
  for (const card of cards) {
    if (outcome === "active") await c.query("UPDATE gift_cards SET status='active' WHERE id=$1", [card.id]);
    else await cancelCard(c, card, actor);
  }
}
async function cancelCard(c: pg.PoolClient, card: GiftCard, actor: string) {
  if (card.balance > 0) await book(c, card, { kind: "void", amount: -card.balance, reference: "void", actor });
  await c.query("UPDATE gift_cards SET status='cancelled' WHERE id=$1", [card.id]);
  await audit(c, card.store_id, actor, "gift_card.cancelled", card.id, { voided: card.balance });
  await emit(c, card.store_id, "gift_card.cancelled", { giftCard: { id: card.id, hint: card.code_hint, voided: card.balance } });
}

// ---- Managing cards ----
const SELECT = `SELECT g.id, g.code_hint AS hint, g.currency, g.initial_amount AS "initialAmount", g.balance, g.status, g.expires_at AS "expiresAt", g.expires_at <= now() AS expired,
  g.customer_id AS "customerId", cu.email AS "customerEmail", g.recipient_email AS "recipientEmail", g.recipient_name AS "recipientName", g.message, g.note, g.source, g.source_order_id AS "orderId", g.created_by AS "createdBy", g.created_at AS "createdAt"
  FROM gift_cards g LEFT JOIN customers cu ON cu.store_id=g.store_id AND cu.id=g.customer_id`;
export const giftCardPatch = z
  .object({
    status: z.enum(["active", "disabled", "cancelled"]),
    expiresAt: z.iso.datetime({ offset: true }).nullable(),
    note: z.string().max(500),
  })
  .partial()
  .strict();

export async function listGiftCards(q: Q, storeId: string, f: { status?: string; search?: string; limit: number; offset: number }) {
  const search = f.search?.trim();
  return many(
    q,
    `${SELECT} WHERE g.store_id=$1 AND ($2::text IS NULL OR g.status=$2)
    AND ($3::text IS NULL OR g.code_hint=upper($3) OR g.code_hash=$4 OR g.recipient_email ILIKE $5 OR cu.email ILIKE $5) ORDER BY g.created_at DESC, g.id LIMIT $6 OFFSET $7`,
    [
      storeId,
      f.status ?? null,
      search || null,
      hashCode(search ?? ""),
      `%${(search ?? "").replace(/[\\%_]/g, "\\$&")}%`,
      f.limit,
      f.offset,
    ],
  );
}
export async function getGiftCard(q: Q, storeId: string, id: string) {
  const card = (await one(q, `${SELECT} WHERE g.store_id=$1 AND g.id=$2`, [storeId, id])) ?? fail("NOT_FOUND", "Gift card not found");
  const entries = await many(
    q,
    `SELECT e.kind, e.amount, e.balance_after AS "balanceAfter", e.actor, e.note, e.created_at AS "createdAt", o.id AS "orderId", o.number AS "orderNumber"
    FROM gift_card_entries e LEFT JOIN payments p ON p.id=e.payment_id LEFT JOIN orders o ON o.id=p.order_id WHERE e.store_id=$1 AND e.gift_card_id=$2 ORDER BY e.id`,
    [storeId, id],
  );
  return { ...card, entries };
}
export async function updateGiftCard(pool: Pool, storeId: string, id: string, patch: z.infer<typeof giftCardPatch>, actor: string) {
  return tx(pool, async (c) => {
    const [card] = await lockCards(c, storeId, [id]);
    if (!card) fail("NOT_FOUND", "Gift card not found");
    if (patch.expiresAt !== undefined || patch.note !== undefined) {
      if (patch.expiresAt && new Date(patch.expiresAt) <= new Date()) fail("VALIDATION_ERROR", "The expiry date has already passed");
      await c.query(
        "UPDATE gift_cards SET expires_at=CASE WHEN $2 THEN $3::timestamptz ELSE expires_at END, note=COALESCE($4,note) WHERE id=$1",
        [id, patch.expiresAt !== undefined, patch.expiresAt ?? null, patch.note ?? null],
      );
      await audit(c, storeId, actor, "gift_card.updated", id, { expiresAt: patch.expiresAt, note: patch.note });
    }
    if (patch.status && patch.status !== card.status) {
      assertTransition(giftCardTransitions, card.status, patch.status);
      if (patch.status === "cancelled") {
        if (await one(c, "SELECT 1 FROM payments WHERE gift_card_id=$1 AND status='authorized'", [id]))
          fail("CONFLICT", "This card is being used in an open checkout. Try again when it has finished.");
        await cancelCard(c, card, actor);
      } else {
        await c.query(
          "UPDATE gift_cards SET status=$2, activated_at=COALESCE(activated_at, CASE WHEN $2='active' THEN now() END) WHERE id=$1",
          [id, patch.status],
        );
        await audit(c, storeId, actor, patch.status === "active" ? "gift_card.activated" : "gift_card.disabled", id);
      }
    }
    return getGiftCard(c, storeId, id);
  });
}
/** A correction by staff, for example as an apology. It needs a reason and is written to the ledger like everything else. */
export async function adjustGiftCard(
  pool: Pool,
  storeId: string,
  id: string,
  input: { delta: number; note: string; key: string },
  actor: string,
) {
  return tx(pool, async (c) => {
    const [card] = await lockCards(c, storeId, [id]);
    if (!card) fail("NOT_FOUND", "Gift card not found");
    const reference = `adjust:${input.key}`;
    const before = await one(c, "SELECT amount FROM gift_card_entries WHERE gift_card_id=$1 AND reference=$2", [id, reference]);
    if (before && before.amount !== input.delta) fail("CONFLICT", "Idempotency key reused with different input");
    if (!before) {
      if (card.status === "cancelled") fail("INVALID_STATE_TRANSITION", "A cancelled gift card cannot be changed");
      await book(c, card, { kind: "adjust", amount: input.delta, reference, actor, note: input.note });
      await audit(c, storeId, actor, "gift_card.adjusted", id, { delta: input.delta, note: input.note });
    }
    return getGiftCard(c, storeId, id);
  });
}
/** For a lost or leaked code: the old one stops working at once and the balance stays. */
export async function replaceCode(pool: Pool, storeId: string, id: string, actor: string) {
  return tx(pool, async (c) => {
    const [card] = await lockCards(c, storeId, [id]);
    if (!card) fail("NOT_FOUND", "Gift card not found");
    if (card.status === "cancelled") fail("INVALID_STATE_TRANSITION", "A cancelled gift card cannot be changed");
    const code = newGiftCardCode();
    await c.query("UPDATE gift_cards SET code_hash=$2, code_hint=$3 WHERE id=$1", [id, hashCode(code), code.slice(-4)]);
    await audit(c, storeId, actor, "gift_card.code_replaced", id);
    if (card.recipient_email)
      await enqueue(
        c,
        storeId,
        card.recipient_email,
        "gift_card",
        { code, amount: card.balance, currency: card.currency, until: card.expires_at?.toISOString().slice(0, 10) },
        `gift_card:${id}:${sha256(code).slice(0, 12)}`,
      );
    return { id, code, hint: code.slice(-4) };
  });
}

// ---- For customers ----
/** held: set aside for checkouts that are not paid yet. It comes back to the balance when they are given up. */
type HeldCard = GiftCard & { held: number };
const WITH_HELD = `SELECT g.*, (SELECT COALESCE(sum(p.amount),0)::bigint FROM payments p WHERE p.gift_card_id=g.id AND p.status='authorized') AS held FROM gift_cards g`;
const forCustomer = (g: HeldCard) => ({
  id: g.id,
  hint: g.code_hint,
  currency: g.currency,
  balance: g.balance,
  held: g.held,
  initialAmount: g.initial_amount,
  status: g.expires_at && g.expires_at <= new Date() ? "expired" : g.status,
  expiresAt: g.expires_at,
});
export async function checkBalance(q: Q, storeId: string, code: string) {
  const card = await one<HeldCard>(q, `${WITH_HELD} WHERE g.store_id=$1 AND g.code_hash=$2`, [storeId, hashCode(code)]);
  if (card?.status !== "active") fail("GIFT_CARD_INVALID", "This gift card cannot be used");
  return forCustomer(card);
}
export async function customerCards(q: Q, storeId: string, customerId: string) {
  const cards = await many<HeldCard>(
    q,
    `${WITH_HELD} WHERE g.store_id=$1 AND g.customer_id=$2 AND g.status<>'cancelled' ORDER BY g.created_at DESC`,
    [storeId, customerId],
  );
  return cards.map(forCustomer);
}
export async function customerCard(q: Q, storeId: string, customerId: string, id: string) {
  const card =
    (await one<HeldCard>(q, `${WITH_HELD} WHERE g.store_id=$1 AND g.customer_id=$2 AND g.id=$3`, [storeId, customerId, id])) ??
    fail("NOT_FOUND", "Gift card not found");
  const entries = await many(
    q,
    `SELECT e.kind, e.amount, e.balance_after AS "balanceAfter", e.created_at AS "createdAt", o.number AS "orderNumber" FROM gift_card_entries e
    LEFT JOIN payments p ON p.id=e.payment_id LEFT JOIN orders o ON o.id=p.order_id WHERE e.gift_card_id=$1 AND e.kind<>'capture' ORDER BY e.id`,
    [id],
  );
  return { ...forCustomer(card), entries };
}
/** Saves a card to an account. A card somebody else has already saved stays theirs. */
export async function claimCard(pool: Pool, storeId: string, customerId: string, code: string) {
  const row =
    (await one(
      pool,
      `UPDATE gift_cards SET customer_id=$3 WHERE store_id=$1 AND code_hash=$2 AND status='active' AND (customer_id IS NULL OR customer_id=$3) RETURNING id`,
      [storeId, hashCode(code), customerId],
    )) ?? fail("GIFT_CARD_INVALID", "This gift card cannot be used");
  return forCustomer((await one<HeldCard>(pool, `${WITH_HELD} WHERE g.id=$1`, [row.id]))!);
}
export const isCardProblem = (e: unknown): boolean => e instanceof CommerceError && e.code.startsWith("GIFT_CARD_");
