# @xevnox/commerce-stripe

Stripe payments for `@xevnox/commerce-server`. Add it to `xevnox.config.mjs`:

```ts
import { stripePlugin } from "@xevnox/commerce-stripe";

export default {
  plugins: [stripePlugin({ secretKey: process.env.STRIPE_SECRET_KEY!, webhookSecret: process.env.STRIPE_WEBHOOK_SECRET! })],
};
```

Webhook address: `/webhooks/stripe`. Events: `payment_intent.succeeded`, `payment_intent.canceled`, `payment_intent.payment_failed`, `refund.created`, `refund.updated`, `refund.failed`.

Tested with Stripe's library and a stand-in for its network API. Try it with your own test keys before going live.
