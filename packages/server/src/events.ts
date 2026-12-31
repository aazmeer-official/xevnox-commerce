import { createHmac } from "node:crypto";
import { lookup as dnsLookup } from "node:dns";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { many, newId, newToken, one, type Pool, type Q, tx } from "./db.js";
import { fail } from "./errors.js";

export const EVENT_TYPES = [
  "order.created",
  "order.paid",
  "order.cancelled",
  "order.refunded",
  "order.shipped",
  "order.delivered",
  "product.created",
  "product.updated",
  "inventory.updated",
  "coupon.created",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];
export interface CommerceEvent {
  id: string;
  type: EventType;
  storeId: string;
  createdAt: string;
  data: Record<string, unknown>;
}

/**
 * Records an event in the caller's transaction and queues one delivery per subscribed endpoint.
 * Nothing is sent here, so a slow receiver can never hold up a payment.
 */
export async function emit(q: Q, storeId: string, type: EventType, data: object, dedupeKey?: string): Promise<void> {
  const event = await one(
    q,
    `INSERT INTO events (id,store_id,type,payload,dedupe_key) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (store_id,dedupe_key) DO NOTHING RETURNING id`,
    [newId("evt"), storeId, type, JSON.stringify(data), dedupeKey ?? null],
  );
  if (!event) return;
  await q.query(
    `INSERT INTO webhook_deliveries (id,store_id,endpoint_id,event_id)
    SELECT 'dlv_' || replace(gen_random_uuid()::text,'-',''), store_id, id, $2 FROM webhook_endpoints
    WHERE store_id=$1 AND active AND $3 = ANY(events)`,
    [storeId, event.id, type],
  );
}

// ---- Endpoint management ----
export async function createEndpoint(q: Q, storeId: string, url: string, events: EventType[], allowPrivate: boolean) {
  const parsed = new URL(url);
  if (!allowPrivate && parsed.protocol !== "https:") fail("VALIDATION_ERROR", "Webhook URL must use https");
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  if (!allowPrivate && ((isIP(host) && !isPublicAddress(host)) || host === "localhost"))
    fail("VALIDATION_ERROR", "Webhook URL must be publicly reachable");
  if (parsed.username || parsed.password) fail("VALIDATION_ERROR", "Webhook URL must not contain credentials");
  const id = newId("we");
  const secret = `whsec_${newToken()}`;
  await q.query("INSERT INTO webhook_endpoints (id,store_id,url,secret,events) VALUES ($1,$2,$3,$4,$5)", [
    id,
    storeId,
    url,
    secret,
    [...new Set(events)],
  ]);
  return { id, url, events, secret };
}
export const listEndpoints = (q: Q, storeId: string) =>
  many(q, `SELECT id, url, events, active, created_at AS "createdAt" FROM webhook_endpoints WHERE store_id=$1 ORDER BY created_at DESC`, [
    storeId,
  ]);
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
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  blocked4.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [
  ["::", 96],
  ["::ffff:0:0", 96],
  ["64:ff9b::", 96],
  ["100::", 64],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const)
  blocked6.addSubnet(net, bits, "ipv6");
export const isPublicAddress = (ip: string): boolean =>
  isIP(ip) === 4 ? !blocked4.check(ip, "ipv4") : isIP(ip) === 6 && !blocked6.check(ip, "ipv6");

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

export const signPayload = (secret: string, body: string, timestamp: number): string =>
  `t=${timestamp},v1=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;

export const MAX_WEBHOOK_ATTEMPTS = 8;
/** 30s, 1m, 2m, 4m ... about 1 hour in total before a delivery is marked failed. */
export const backoffSeconds = (attempt: number): number => 30 * 2 ** (attempt - 1);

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
    RETURNING d.id, d.attempts, w.url, w.secret, w.active, e.id AS event_id, e.type, e.store_id, e.payload, e.created_at`,
  );
  await Promise.all(
    claimed.map(async (d) => {
      const event: CommerceEvent = {
        id: d.event_id,
        type: d.type,
        storeId: d.store_id,
        createdAt: d.created_at.toISOString(),
        data: d.payload,
      };
      const body = JSON.stringify(event);
      const started = Date.now();
      let status: number | null = null;
      let error: string | null = null;
      if (!d.active) error = "Endpoint is disabled";
      else
        try {
          status = await post(
            d.url,
            {
              "content-type": "application/json",
              "user-agent": "xevnox-webhooks/1",
              "xevnox-event-id": d.event_id,
              "xevnox-event-type": d.type,
              "xevnox-signature": signPayload(d.secret, body, Math.floor(started / 1000)),
            },
            body,
            { allowPrivate: o.allowPrivate ?? false, timeoutMs: o.timeoutMs ?? 10_000 },
          );
          if (status < 200 || status > 299) error = `Receiver responded ${status}`;
        } catch (e) {
          error = (e as Error).message.slice(0, 300);
        }
      await tx(pool, async (c) => {
        await c.query("INSERT INTO webhook_attempts (delivery_id,attempt,response_status,error,duration_ms) VALUES ($1,$2,$3,$4,$5)", [
          d.id,
          d.attempts,
          status,
          error,
          Date.now() - started,
        ]);
        if (!error) await c.query("UPDATE webhook_deliveries SET status='delivered', delivered_at=now() WHERE id=$1", [d.id]);
        else if (!d.active || d.attempts >= MAX_WEBHOOK_ATTEMPTS)
          await c.query("UPDATE webhook_deliveries SET status='failed' WHERE id=$1", [d.id]);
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
