import { createHmac } from "node:crypto";
import { lookup as dnsLookup } from "node:dns";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { audit, many, newId, newToken, one, type Pool, type Q, tx } from "./db.js";
import { alertStore } from "./email.js";
import { fail, reasonOf } from "./errors.js";
import type { Permission } from "./staff.js";

export const EVENT_TYPES = [
  "order.created",
  "order.paid",
  "order.updated",
  "order.cancelled",
  "order.refunded",
  "order.shipped",
  "order.delivered",
  "payment.created",
  "payment.succeeded",
  "payment.failed",
  "payment.refunded",
  "payment.disputed",
  "checkout.created",
  "checkout.completed",
  "cart.updated",
  "product.created",
  "product.updated",
  "product.deleted",
  "inventory.updated",
  "inventory.low_stock",
  "coupon.created",
  "customer.created",
  "customer.updated",
  "customer.deleted",
  "gift_card.created",
  "gift_card.redeemed",
  "gift_card.cancelled",
  "return.requested",
  "return.approved",
  "return.rejected",
  "return.received",
  "return.refunded",
  "review.created",
  "review.approved",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];
const READS: Record<string, Permission> = {
  order: "orders:read",
  checkout: "orders:read",
  return: "orders:read",
  payment: "payments:read",
  gift_card: "gift_cards:read",
  cart: "customers:read",
  customer: "customers:read",
  review: "reviews:write",
  product: "catalog:read",
  inventory: "catalog:read",
  coupon: "catalog:read",
};
/** What somebody must be allowed to read before they can have this event sent to an address of their choice. */
export const eventPermission = (type: string): Permission => READS[type.split(".")[0]!]!;
/** Changes only when a payload changes in a way that could break a receiver. Sent with every event. */
export const EVENT_VERSION = "2027-01-01";
export interface CommerceEvent {
  id: string;
  type: EventType | "webhook.test";
  version: string;
  storeId: string;
  createdAt: string;
  data: Record<string, unknown>;
}

/**
 * Records events in the caller's transaction and queues one delivery per subscribed endpoint.
 * Nothing is sent here, so a slow receiver can never hold up a payment.
 */
export async function emitAll(q: Q, storeId: string, events: { type: EventType; data: object; dedupeKey?: string }[]): Promise<void> {
  // One statement for everything: events are often written while other customers wait for the same row.
  await q.query(
    `WITH added AS (
      INSERT INTO events (id,store_id,type,payload,dedupe_key) SELECT x.id, $1, x.type, x.data, x.key FROM jsonb_to_recordset($2::jsonb) AS x(id text, type text, data jsonb, key text)
      -- Carts change constantly. They are only recorded when somebody has asked for them.
      WHERE x.type <> 'cart.updated' OR EXISTS (SELECT 1 FROM webhook_endpoints w WHERE w.store_id=$1 AND w.active AND x.type = ANY(w.events))
      ON CONFLICT (store_id,dedupe_key) DO NOTHING RETURNING id, type)
    INSERT INTO webhook_deliveries (id,store_id,endpoint_id,event_id)
    SELECT 'dlv_' || replace(gen_random_uuid()::text,'-',''), $1, w.id, a.id FROM added a JOIN webhook_endpoints w ON w.store_id=$1 AND w.active AND a.type = ANY(w.events)`,
    [storeId, JSON.stringify(events.map((e) => ({ id: newId("evt"), type: e.type, data: e.data, key: e.dedupeKey ?? null })))],
  );
}
export const emit = (q: Q, storeId: string, type: EventType, data: object, dedupeKey?: string): Promise<void> =>
  emitAll(q, storeId, [{ type, data, dedupeKey }]);

// ---- Endpoint management ----
function checkTarget(url: string, allowPrivate: boolean) {
  const parsed = new URL(url);
  if (!allowPrivate && parsed.protocol !== "https:") fail("VALIDATION_ERROR", "Webhook URL must use https");
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  if (
    !allowPrivate &&
    ((isIP(host) && !isPublicAddress(host)) || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal"))
  )
    fail("VALIDATION_ERROR", "Webhook URL must be publicly reachable");
  if (parsed.username || parsed.password) fail("VALIDATION_ERROR", "Webhook URL must not contain credentials");
}
const newSecret = () => `whsec_${newToken()}`;
export async function createEndpoint(q: Q, storeId: string, url: string, events: EventType[], allowPrivate: boolean) {
  checkTarget(url, allowPrivate);
  const id = newId("we");
  const secret = newSecret();
  await q.query("INSERT INTO webhook_endpoints (id,store_id,url,secret,events) VALUES ($1,$2,$3,$4,$5)", [
    id,
    storeId,
    url,
    secret,
    [...new Set(events)],
  ]);
  return { id, url, events, secret };
}
export async function updateEndpoint(
  q: Q,
  storeId: string,
  id: string,
  patch: { url?: string; events?: EventType[]; active?: boolean },
  allowPrivate: boolean,
) {
  if (patch.url) checkTarget(patch.url, allowPrivate);
  const res = await q.query(
    `UPDATE webhook_endpoints SET url=COALESCE($3,url), events=COALESCE($4,events), active=COALESCE($5,active), failures=CASE WHEN $5 THEN 0 ELSE failures END WHERE store_id=$1 AND id=$2`,
    [storeId, id, patch.url ?? null, patch.events ? [...new Set(patch.events)] : null, patch.active ?? null],
  );
  if (!res.rowCount) fail("NOT_FOUND", "Webhook not found");
}
/** For 24 hours requests carry a signature for both secrets, so the receiver can switch over without missing an event. */
export async function rotateSecret(q: Q, storeId: string, id: string): Promise<{ id: string; secret: string; previousValidUntil: Date }> {
  const secret = newSecret();
  const row = await one(
    q,
    `UPDATE webhook_endpoints SET previous_secret=secret, previous_secret_expires_at=now() + interval '24 hours', secret=$3
    WHERE store_id=$1 AND id=$2 RETURNING previous_secret_expires_at AS until`,
    [storeId, id, secret],
  );
  return row ? { id, secret, previousValidUntil: row.until } : fail("NOT_FOUND", "Webhook not found");
}
/** Sends one harmless event to this endpoint only, whatever it is subscribed to. */
export async function testEndpoint(pool: Pool, storeId: string, id: string): Promise<{ deliveryId: string }> {
  return tx(pool, async (c) => {
    if (!(await one(c, "SELECT 1 FROM webhook_endpoints WHERE store_id=$1 AND id=$2 AND active", [storeId, id])))
      fail("NOT_FOUND", "Webhook not found or turned off");
    const event = newId("evt");
    await c.query("INSERT INTO events (id,store_id,type,payload,handled_at) VALUES ($1,$2,'webhook.test',$3,now())", [
      event,
      storeId,
      { message: "This is a test. Nothing happened in the store." },
    ]);
    const deliveryId = newId("dlv");
    await c.query("INSERT INTO webhook_deliveries (id,store_id,endpoint_id,event_id) VALUES ($1,$2,$3,$4)", [
      deliveryId,
      storeId,
      id,
      event,
    ]);
    return { deliveryId };
  });
}
export const listEndpoints = (q: Q, storeId: string) =>
  many(
    q,
    `SELECT id, url, events, active, failures, created_at AS "createdAt", CASE WHEN previous_secret_expires_at > now() THEN previous_secret_expires_at END AS "previousSecretValidUntil"
    FROM webhook_endpoints WHERE store_id=$1 ORDER BY created_at DESC`,
    [storeId],
  );
export const listDeliveries = (q: Q, storeId: string, f: { endpointId?: string; status?: string; limit: number; offset: number }) =>
  many(
    q,
    `SELECT d.id, d.endpoint_id AS "endpointId", d.event_id AS "eventId", e.type, d.status, d.attempts, d.created_at AS "createdAt",
      d.delivered_at AS "deliveredAt", CASE WHEN d.status='pending' THEN d.next_attempt_at END AS "nextAttemptAt",
      (SELECT COALESCE(json_agg(json_build_object('attempt',a.attempt,'status',a.response_status,'error',a.error,'durationMs',a.duration_ms,'at',a.created_at) ORDER BY a.id),'[]')
        FROM webhook_attempts a WHERE a.delivery_id=d.id) AS log
    FROM webhook_deliveries d JOIN events e ON e.id=d.event_id
    WHERE d.store_id=$1 AND ($2::text IS NULL OR d.endpoint_id=$2) AND ($3::text IS NULL OR d.status=$3)
    ORDER BY d.created_at DESC, d.id LIMIT $4 OFFSET $5`,
    [storeId, f.endpointId ?? null, f.status ?? null, f.limit, f.offset],
  );
export async function replayDelivery(q: Q, storeId: string, id: string) {
  const res = await q.query(
    "UPDATE webhook_deliveries SET status='pending', attempts=0, next_attempt_at=now(), delivered_at=NULL WHERE store_id=$1 AND id=$2 AND status<>'pending'",
    [storeId, id],
  );
  if (!res.rowCount) fail("NOT_FOUND", "Delivery not found or still pending");
}

// ---- Delivery ----
// Separate lists: Node also matches IPv4 addresses against the IPv4-mapped IPv6 range.
const blocked4 = new BlockList();
const blocked6 = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  blocked4.addSubnet(net, bits, "ipv4");
// The public internet is 2000::/3. Inside it, these are reserved or carry an IPv4 address that could be a private one.
const public6 = new BlockList();
public6.addSubnet("2000::", 3, "ipv6");
for (const [net, bits] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const)
  blocked6.addSubnet(net, bits, "ipv6");
export const isPublicAddress = (ip: string): boolean =>
  isIP(ip) === 4 ? !blocked4.check(ip, "ipv4") : isIP(ip) === 6 && public6.check(ip, "ipv6") && !blocked6.check(ip, "ipv6");

/** Checks the address the socket will really use, so a DNS name cannot be switched to an internal host after validation. */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "", 0);
    if (!addresses.length || addresses.some((a) => !isPublicAddress(a.address)))
      return callback(new Error("Host resolves to a private address"), "", 0);
    if (options.all) (callback as unknown as (e: null, a: typeof addresses) => void)(null, addresses);
    else callback(null, addresses[0]!.address, addresses[0]!.family);
  });
};

function post(
  url: string,
  headers: Record<string, string>,
  body: string,
  o: { allowPrivate: boolean; timeoutMs: number },
): Promise<number> {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const host = target.hostname.replace(/^\[|\]$/g, "");
    if (!o.allowPrivate && isIP(host) && !isPublicAddress(host)) return reject(new Error("Host is a private address"));
    const send = target.protocol === "https:" ? httpsRequest : httpRequest;
    const req = send(
      target,
      {
        method: "POST",
        headers: { ...headers, "content-length": Buffer.byteLength(body) },
        signal: AbortSignal.timeout(o.timeoutMs),
        ...(!o.allowPrivate && { lookup: publicLookup }),
      },
      (res) => {
        // Redirects are not followed and the body is never read: only the status matters.
        resolve(res.statusCode ?? 0);
        res.destroy();
      },
    );
    req.on("error", (e) =>
      reject(e.name === "TimeoutError" || e.name === "AbortError" ? new Error(`Timed out after ${o.timeoutMs} ms`) : e),
    );
    req.end(body);
  });
}

/** One v1 value per secret. During a rotation there are two, and a receiver accepts the request if either matches. */
export const signPayload = (secrets: string | string[], body: string, timestamp: number): string =>
  [
    `t=${timestamp}`,
    ...[secrets].flat().map((secret) => `v1=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`),
  ].join(",");

export const MAX_WEBHOOK_ATTEMPTS = 8;
/** 30s, 1m, 2m, 4m ... about 1 hour in total before a delivery is marked failed. */
export const backoffSeconds = (attempt: number): number => 30 * 2 ** (attempt - 1);
/** An endpoint that lost this many deliveries in a row is turned off and the store is told. */
export const DISABLE_AFTER_FAILURES = 10;

export interface DeliveryOptions {
  allowPrivate?: boolean;
  timeoutMs?: number;
}
export async function deliverWebhooks(pool: Pool, o: DeliveryOptions = {}): Promise<number> {
  // Claim with a lease and commit before any network call. If this process dies, the lease runs out and another worker retries.
  const claimed = await many(
    pool,
    `UPDATE webhook_deliveries d SET attempts=d.attempts+1, next_attempt_at=now() + interval '2 minutes'
    FROM webhook_endpoints w, events e
    WHERE d.id IN (SELECT id FROM webhook_deliveries WHERE status='pending' AND next_attempt_at <= now() ORDER BY next_attempt_at LIMIT 20 FOR UPDATE SKIP LOCKED)
      AND w.id=d.endpoint_id AND e.id=d.event_id
    RETURNING d.id, d.endpoint_id, d.attempts, w.url, w.secret, w.active, CASE WHEN w.previous_secret_expires_at > now() THEN w.previous_secret END AS previous_secret,
      e.id AS event_id, e.type, e.store_id, e.payload, e.created_at`,
  );
  await Promise.all(
    claimed.map(async (d) => {
      const event: CommerceEvent = {
        id: d.event_id,
        type: d.type,
        version: EVENT_VERSION,
        storeId: d.store_id,
        createdAt: d.created_at.toISOString(),
        data: d.payload,
      };
      const body = JSON.stringify(event);
      const started = Date.now();
      let status: number | null = null;
      let error: string | null = null;
      if (!d.active) error = "Endpoint is turned off";
      else
        try {
          status = await post(
            d.url,
            {
              "content-type": "application/json",
              "user-agent": "xevnox-webhooks/1",
              "xevnox-event-id": d.event_id,
              "xevnox-event-type": d.type,
              "xevnox-version": EVENT_VERSION,
              "xevnox-signature": signPayload(
                [d.secret, ...(d.previous_secret ? [d.previous_secret] : [])],
                body,
                Math.floor(started / 1000),
              ),
            },
            body,
            { allowPrivate: o.allowPrivate ?? false, timeoutMs: o.timeoutMs ?? 10_000 },
          );
          if (status < 200 || status > 299) error = `Receiver responded ${status}`;
        } catch (e) {
          error = reasonOf(e).slice(0, 300);
        }
      await tx(pool, async (c) => {
        await c.query("INSERT INTO webhook_attempts (delivery_id,attempt,response_status,error,duration_ms) VALUES ($1,$2,$3,$4,$5)", [
          d.id,
          d.attempts,
          status,
          error,
          Date.now() - started,
        ]);
        // Only an answer counts as delivered, never the mere absence of an error text.
        if (status !== null && error === null) {
          await c.query("UPDATE webhook_deliveries SET status='delivered', delivered_at=now() WHERE id=$1", [d.id]);
          await c.query("UPDATE webhook_endpoints SET failures=0 WHERE id=$1 AND failures>0", [d.endpoint_id]);
        } else if (!d.active || d.attempts >= MAX_WEBHOOK_ATTEMPTS) await giveUp(c, d, error ?? "No answer");
        else
          await c.query("UPDATE webhook_deliveries SET next_attempt_at=now() + make_interval(secs => $2) WHERE id=$1", [
            d.id,
            backoffSeconds(d.attempts),
          ]);
      });
    }),
  );
  return claimed.length;
}
async function giveUp(
  c: Q,
  d: { id: string; endpoint_id: string; store_id: string; url: string; type: string; active: boolean },
  error: string,
) {
  await c.query("UPDATE webhook_deliveries SET status='failed' WHERE id=$1", [d.id]);
  if (!d.active) return;
  const w = await one(
    c,
    "UPDATE webhook_endpoints SET failures=failures+1, active=(failures+1 < $2) WHERE id=$1 RETURNING failures, active",
    [d.endpoint_id, DISABLE_AFTER_FAILURES],
  );
  await audit(c, d.store_id, "system", w.active ? "webhook.delivery_failed" : "webhook.turned_off", d.endpoint_id, { type: d.type, error });
  // One email when trouble starts and one when the endpoint is turned off, not one per event.
  if (w.failures === 1 || !w.active)
    await alertStore(
      c,
      d.store_id,
      "webhook_failed",
      { endpoint: d.url, error, turnedOff: !w.active },
      `webhook_failed:${d.endpoint_id}:${d.id}`,
    );
}
