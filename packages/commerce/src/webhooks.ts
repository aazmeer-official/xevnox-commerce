export interface CommerceEvent<T = Record<string, unknown>> {
  id: string;
  type: string;
  /** Date of the payload format. It changes only when a payload changes in a way that could break your code. */
  version: string;
  storeId: string;
  createdAt: string;
  data: T;
}

/**
 * Verifies a webhook sent by XEVNOX Commerce and returns the event. Throws if it was not signed with your secret
 * or is older than the tolerance (default 5 minutes). Pass the raw body text exactly as received.
 * Deliveries can repeat: store event.id and skip ids you have already handled.
 *
 * While a secret is being rotated, requests carry one signature for each secret, and you may pass both secrets too.
 */
export async function verifyWebhook<T = Record<string, unknown>>(
  rawBody: string,
  signature: string | null | undefined,
  secret: string | string[],
  options: { toleranceSeconds?: number; now?: number } = {},
): Promise<CommerceEvent<T>> {
  const parts = (signature ?? "").split(",").map((p) => p.trim().split("=", 2) as [string, string]);
  const timestamp = Number(parts.find(([k]) => k === "t")?.[1] || Number.NaN);
  const signatures = parts
    .filter(([k, v]) => k === "v1" && /^[a-f0-9]{64}$/.test(v ?? ""))
    .map(([, v]) => Uint8Array.from(v.match(/../g)!, (h) => Number.parseInt(h, 16)));
  const secrets = [secret].flat().filter(Boolean);
  if (!Number.isInteger(timestamp) || !signatures.length || !secrets.length) throw new Error("Invalid webhook signature");
  const encoder = new TextEncoder();
  const message = encoder.encode(`${timestamp}.${rawBody}`);
  let valid = false;
  for (const s of secrets) {
    const key = await crypto.subtle.importKey("raw", encoder.encode(s), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    // subtle.verify compares in constant time.
    for (const mac of signatures) valid = (await crypto.subtle.verify("HMAC", key, mac, message)) || valid;
  }
  if (!valid) throw new Error("Invalid webhook signature");
  const age = Math.abs((options.now ?? Date.now()) / 1000 - timestamp);
  if (age > (options.toleranceSeconds ?? 300)) throw new Error("Webhook timestamp is outside the allowed window");
  return JSON.parse(rawBody) as CommerceEvent<T>;
}
