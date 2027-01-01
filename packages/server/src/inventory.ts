import type pg from "pg";
import { audit, many, newId, one, type Pool, type Q, tx } from "./db.js";
import { alertStore } from "./email.js";
import { fail } from "./errors.js";
import { emit } from "./events.js";

/**
 * Two levels work together. variants.on_hand and variants.reserved decide what can be sold, with one conditional update per sale.
 * stock_levels says where the goods are. A trigger keeps on_hand equal to the sum of the levels.
 */
export interface StockLine {
  variantId: string;
  quantity: number;
  title?: string;
}
export const byVariant = <T extends { variantId: string }>(lines: T[]): T[] =>
  [...lines].sort((a, b) => (a.variantId < b.variantId ? -1 : a.variantId > b.variantId ? 1 : 0));

/** Reserve stock atomically. Variant rows are updated in id order to avoid deadlocks. */
export async function reserve(c: pg.PoolClient, storeId: string, lines: StockLine[]): Promise<void> {
  for (const l of byVariant(lines)) {
    const res = await c.query("UPDATE variants SET reserved=reserved+$3 WHERE store_id=$1 AND id=$2 AND on_hand-reserved >= $3", [
      storeId,
      l.variantId,
      l.quantity,
    ]);
    if (!res.rowCount) fail("INSUFFICIENT_STOCK", `Not enough stock for ${l.title ?? "an item"}`, { variantId: l.variantId });
  }
}
export async function unreserve(c: pg.PoolClient, storeId: string, lines: StockLine[]): Promise<void> {
  for (const l of byVariant(lines))
    await c.query("UPDATE variants SET reserved=reserved-$3 WHERE store_id=$1 AND id=$2", [storeId, l.variantId, l.quantity]);
}

/** Turns a reservation into a sale. Goods leave the location with the lowest priority number first. */
export async function takeReserved(
  c: pg.PoolClient,
  storeId: string,
  line: StockLine,
  reference: string,
): Promise<{ locationId: string; quantity: number }[]> {
  await unreserve(c, storeId, [line]);
  const levels = await many(
    c,
    `SELECT s.location_id, s.on_hand FROM stock_levels s JOIN locations l ON l.id=s.location_id WHERE s.variant_id=$1 AND s.on_hand > 0
    ORDER BY l.active DESC, l.priority, l.id FOR UPDATE OF s`,
    [line.variantId],
  );
  const taken: { locationId: string; quantity: number }[] = [];
  let left = line.quantity;
  for (const level of levels) {
    const quantity = Math.min(left, level.on_hand);
    if (quantity === 0) break;
    await c.query("UPDATE stock_levels SET on_hand=on_hand-$3 WHERE variant_id=$1 AND location_id=$2", [
      line.variantId,
      level.location_id,
      quantity,
    ]);
    taken.push({ locationId: level.location_id, quantity });
    left -= quantity;
  }
  // Cannot happen while the reservation rules hold. If it ever does, the whole sale is rolled back.
  if (left > 0) throw new Error(`Stock levels of ${line.variantId} do not cover its reservation`);
  for (const t of taken) await record(c, storeId, line.variantId, -t.quantity, "sale", reference, t.locationId);
  return taken;
}
export async function putBack(
  c: pg.PoolClient,
  storeId: string,
  variantId: string,
  places: { locationId: string; quantity: number }[],
  reason: string,
  reference: string,
) {
  for (const p of places) {
    await c.query(
      `INSERT INTO stock_levels (store_id,variant_id,location_id,on_hand) VALUES ($1,$2,$3,$4)
      ON CONFLICT (variant_id,location_id) DO UPDATE SET on_hand=stock_levels.on_hand+EXCLUDED.on_hand`,
      [storeId, variantId, p.locationId, p.quantity],
    );
    await record(c, storeId, variantId, p.quantity, reason, reference, p.locationId);
  }
}

/** Keeps the movement, tells subscribers, and raises the low-stock alert at the moment the threshold is crossed. */
async function record(
  c: Q,
  storeId: string,
  variantId: string,
  delta: number,
  reason: string,
  reference: string | null,
  locationId: string,
) {
  await c.query("INSERT INTO inventory_transactions (store_id,variant_id,delta,reason,reference,location_id) VALUES ($1,$2,$3,$4,$5,$6)", [
    storeId,
    variantId,
    delta,
    reason,
    reference,
    locationId,
  ]);
  const v = await one(
    c,
    `SELECT v.id AS "variantId", v.product_id AS "productId", v.sku, v.on_hand AS "onHand", v.reserved, v.on_hand - v.reserved AS available, p.title, v.title AS "variantTitle",
    p.kind, s.low_stock_threshold AS threshold, s.low_stock_alerts AS alerts FROM variants v JOIN products p ON p.id=v.product_id JOIN stores s ON s.id=v.store_id WHERE v.store_id=$1 AND v.id=$2`,
    [storeId, variantId],
  );
  const { title, variantTitle, threshold, alerts, kind, ...level } = v;
  await emit(c, storeId, "inventory.updated", { ...level, delta, reason, reference, locationId });
  const before = level.onHand - delta;
  if (kind === "physical" && delta < 0 && before > threshold && level.onHand <= threshold) {
    await emit(c, storeId, "inventory.low_stock", { ...level, title, threshold });
    if (alerts)
      await alertStore(
        c,
        storeId,
        "low_stock",
        { title: variantTitle === "Default" ? title : `${title}, ${variantTitle}`, sku: level.sku, available: level.available },
        `low_stock:${variantId}:${newId("n")}`,
      );
  }
  return level;
}

export async function defaultLocation(q: Q, storeId: string): Promise<string> {
  return (
    (await one(q, "SELECT id FROM locations WHERE store_id=$1 AND active ORDER BY priority, created_at, id LIMIT 1", [storeId]))?.id ??
    fail("NOT_FOUND", "This store has no active location")
  );
}
async function requireLocation(q: Q, storeId: string, id: string) {
  if (!(await one(q, "SELECT 1 FROM locations WHERE store_id=$1 AND id=$2", [storeId, id]))) fail("NOT_FOUND", "Location not found");
}

/** The first stock of a new variant. */
export async function openStock(c: Q, storeId: string, variantId: string, quantity: number) {
  const locationId = await defaultLocation(c, storeId);
  await c.query("INSERT INTO stock_levels (store_id,variant_id,location_id,on_hand) VALUES ($1,$2,$3,$4)", [
    storeId,
    variantId,
    locationId,
    quantity,
  ]);
  await c.query("INSERT INTO inventory_transactions (store_id,variant_id,delta,reason,location_id) VALUES ($1,$2,$3,'initial',$4)", [
    storeId,
    variantId,
    quantity,
    locationId,
  ]);
}
export async function adjustStock(
  pool: Pool,
  storeId: string,
  variantId: string,
  input: { delta: number; reason: string; locationId?: string },
  actor = "system",
) {
  return tx(pool, async (c) => {
    // The variant row is always locked before its levels, in every function of this file.
    const v = await one(c, "SELECT on_hand, reserved FROM variants WHERE store_id=$1 AND id=$2 FOR UPDATE", [storeId, variantId]);
    if (!v) fail("INVALID_PRODUCT_VARIANT", "Variant not found");
    const locationId = input.locationId ?? (await defaultLocation(c, storeId));
    await requireLocation(c, storeId, locationId);
    if (v.on_hand + input.delta < v.reserved)
      fail("INSUFFICIENT_STOCK", "Adjustment would drop stock below what customers have reserved", {
        onHand: v.on_hand,
        reserved: v.reserved,
      });
    const level = await one(c, "SELECT on_hand FROM stock_levels WHERE variant_id=$1 AND location_id=$2 FOR UPDATE", [
      variantId,
      locationId,
    ]);
    if ((level?.on_hand ?? 0) + input.delta < 0)
      fail("INSUFFICIENT_STOCK", "This location does not have that many", { onHand: level?.on_hand ?? 0 });
    if (level)
      await c.query("UPDATE stock_levels SET on_hand=on_hand+$3 WHERE variant_id=$1 AND location_id=$2", [
        variantId,
        locationId,
        input.delta,
      ]);
    else
      await c.query("INSERT INTO stock_levels (store_id,variant_id,location_id,on_hand) VALUES ($1,$2,$3,$4)", [
        storeId,
        variantId,
        locationId,
        input.delta,
      ]);
    await audit(c, storeId, actor, "inventory.adjusted", variantId, { delta: input.delta, reason: input.reason, locationId });
    return record(c, storeId, variantId, input.delta, input.reason, null, locationId);
  });
}
/** Moves goods between locations. What customers can buy does not change. */
export async function transferStock(
  pool: Pool,
  storeId: string,
  input: { variantId: string; from: string; to: string; quantity: number },
  actor = "system",
) {
  if (input.from === input.to) fail("VALIDATION_ERROR", "Choose two different locations");
  return tx(pool, async (c) => {
    if (!(await one(c, "SELECT 1 FROM variants WHERE store_id=$1 AND id=$2 FOR UPDATE", [storeId, input.variantId])))
      fail("INVALID_PRODUCT_VARIANT", "Variant not found");
    await requireLocation(c, storeId, input.from);
    await requireLocation(c, storeId, input.to);
    // Added first, so the total never dips below the reservations in between.
    await c.query(
      `INSERT INTO stock_levels (store_id,variant_id,location_id,on_hand) VALUES ($1,$2,$3,$4)
      ON CONFLICT (variant_id,location_id) DO UPDATE SET on_hand=stock_levels.on_hand+EXCLUDED.on_hand`,
      [storeId, input.variantId, input.to, input.quantity],
    );
    const res = await c.query("UPDATE stock_levels SET on_hand=on_hand-$3 WHERE variant_id=$1 AND location_id=$2 AND on_hand >= $3", [
      input.variantId,
      input.from,
      input.quantity,
    ]);
    if (!res.rowCount) fail("INSUFFICIENT_STOCK", "This location does not have that many");
    for (const [locationId, delta] of [
      [input.from, -input.quantity],
      [input.to, input.quantity],
    ] as const)
      await c.query("INSERT INTO inventory_transactions (store_id,variant_id,delta,reason,location_id) VALUES ($1,$2,$3,'transfer',$4)", [
        storeId,
        input.variantId,
        delta,
        locationId,
      ]);
    await audit(c, storeId, actor, "inventory.transferred", input.variantId, input);
    return levels(c, storeId, input.variantId);
  });
}
async function requireVariant(q: Q, storeId: string, variantId: string) {
  if (!(await one(q, "SELECT 1 FROM variants WHERE store_id=$1 AND id=$2", [storeId, variantId])))
    fail("INVALID_PRODUCT_VARIANT", "Variant not found");
}
export async function levels(q: Q, storeId: string, variantId: string) {
  await requireVariant(q, storeId, variantId);
  return many(
    q,
    `SELECT l.id AS "locationId", l.name, COALESCE(s.on_hand,0) AS "onHand" FROM locations l LEFT JOIN stock_levels s ON s.location_id=l.id AND s.variant_id=$2 WHERE l.store_id=$1 ORDER BY l.priority, l.name`,
    [storeId, variantId],
  );
}
export async function movements(q: Q, storeId: string, variantId: string, limit: number, offset: number) {
  await requireVariant(q, storeId, variantId);
  return many(
    q,
    `SELECT t.delta, t.reason, t.reference, l.name AS location, t.created_at AS "createdAt" FROM inventory_transactions t LEFT JOIN locations l ON l.id=t.location_id
    WHERE t.store_id=$1 AND t.variant_id=$2 ORDER BY t.id DESC LIMIT $3 OFFSET $4`,
    [storeId, variantId, limit, offset],
  );
}
