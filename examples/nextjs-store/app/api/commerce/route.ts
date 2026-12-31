import { createWebhookHandler } from "@xevnox/commerce-next/webhooks";

// Called by the commerce server when products or stock change, so cached pages are refreshed at once.
export const POST = createWebhookHandler();
