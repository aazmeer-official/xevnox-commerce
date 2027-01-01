import "server-only";
import { type CommerceEvent, verifyWebhook } from "@xevnox/commerce/webhooks";
import { revalidateTag } from "next/cache";
import { TAGS } from "./server.js";

/**
 * Route handler that refreshes cached product pages when the store changes.
 * Register a webhook for product.created, product.updated, product.deleted, inventory.updated and review.approved that points at it.
 */
export function createWebhookHandler(options: { secret?: string; onEvent?(event: CommerceEvent): void | Promise<void> } = {}) {
  return async (request: Request): Promise<Response> => {
    const secret = options.secret ?? process.env.COMMERCE_WEBHOOK_SECRET;
    if (!secret) return Response.json({ error: "COMMERCE_WEBHOOK_SECRET is not set" }, { status: 500 });
    let event: CommerceEvent;
    try {
      event = await verifyWebhook(await request.text(), request.headers.get("xevnox-signature"), secret);
    } catch {
      return Response.json({ error: "Invalid signature" }, { status: 401 });
    }
    // Expire at once: a sold-out product must not be offered from the cache one more time.
    if (event.type.startsWith("product.") || event.type === "inventory.updated" || event.type === "review.approved")
      revalidateTag(TAGS.catalogue, { expire: 0 });
    await options.onEvent?.(event);
    return Response.json({ received: true });
  };
}
