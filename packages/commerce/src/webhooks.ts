export interface CommerceEvent<T = Record<string, unknown>> {
  id: string;
  type: string;
  storeId: string;
  createdAt: string;
  data: T;
}

/**
 * Verifies a webhook sent by XEVNOX Commerce and returns the event. Throws if it was not signed with your secret
 * or is older than the tolerance (default 5 minutes). Pass the raw body text exactly as received.
 * Deliveries can repeat: store event.id and skip ids you have already handled.
 */
export async function verifyWebhook<T = Record<string, unknown>>(
  rawBody: string,
  signature: string | null | undefined,
  secret: string,
  options: { toleranceSeconds?: number; now?: number } = {},
): Promise<CommerceEvent<T>> {
  const parts = Object.fromEntries((signature ?? "").split(",").map((p) => p.split("=", 2) as [string, string]));
  const timestamp = Number(parts.t);
  if (!Number.isInteger(timestamp) || !/^[a-f0-9]{64}$/.test(parts.v1 ?? "")) throw new Error("Invalid webhook signature");
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const mac = Uint8Array.from(parts.v1!.match(/../g)!, (h) => Number.parseInt(h, 16));
  // subtle.verify compares in constant time.
  if (!(await crypto.subtle.verify("HMAC", key, mac, encoder.encode(`${timestamp}.${rawBody}`))))
    throw new Error("Invalid webhook signature");
  const age = Math.abs((options.now ?? Date.now()) / 1000 - timestamp);
  if (age > (options.toleranceSeconds ?? 300)) throw new Error("Webhook timestamp is outside the allowed window");
  return JSON.parse(rawBody) as CommerceEvent<T>;
}
