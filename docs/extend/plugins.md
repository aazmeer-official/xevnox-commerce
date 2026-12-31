# Plugins

A plugin adds payment providers, couriers, email, file storage, checkout rules or reactions to events, without changes to the server's code.

```ts
import { definePlugin } from "@xevnox/commerce-server";
import { z } from "zod";

export const localCourier = definePlugin({
  name: "local-courier",
  version: "1.0.0",
  config: z.object({ city: z.string(), price: z.number().int().min(0) }),
  setup(context, config) {
    context.addShippingProvider({
      name: "local-courier",
      async quote(request) {
        return request.city === config.city ? [{ id: "same-day", name: "Same-day courier", price: config.price }] : [];
      },
    });
    context.addCheckoutValidator((checkout) => (checkout.lines.length > 50 ? "Please split this into two orders" : undefined));
    context.on("order.paid", (event) => context.logger.info(`Paid: ${event.id}`));
  },
});
```

List it in `xevnox.config.mjs`:

```js
import { localCourier } from "./local-courier.mjs";

export default { plugins: [localCourier({ city: "Lahore", price: 15000 })] };
```

A longer version is in `examples/plugins/local-courier.mjs`. The plugins that are running are listed on the Settings page.

## Life of a plugin

1. **Validate.** The configuration is checked with your schema. Error messages name the field and never print its value.
2. **Set up.** `setup` has 10 seconds. What it registers takes effect only if it finishes, so a plugin that fails halfway leaves nothing behind.
3. **Run.** Registering anything after `setup` throws.
4. **Close.** `close` runs when the server stops, in reverse order.

A plugin that fails to start stops the server, with its name in the message. Mark it as dispensable to skip it instead: `localCourier(config, { optional: true })`.

## When a plugin fails later

| Extension | What happens |
| --- | --- |
| Shipping provider | Its rates are missing, the others still show. 5 second limit. |
| Checkout validator | The checkout is refused with `PLUGIN_ERROR`. A rule that cannot be checked is not skipped. |
| Event handler | Retried up to five times. Other plugins are not run again. Use `event.id` to ignore repeats. |

## Contracts

### Payment provider

```ts
import type { PaymentProvider } from "@xevnox/commerce-server";

export const provider: PaymentProvider = {
  name: "example-pay",
  // Must return the same intent when called again with the same idempotencyKey
  async createIntent({ amount, currency, idempotencyKey, metadata }) {
    return { ref: "their-id", clientSecret: "for-the-browser", status: "pending", amount, currency };
  },
  async retrieveIntent(ref) {
    return { ref, clientSecret: "", status: "succeeded", amount: 1000, currency: "pkr" };
  },
  async cancelIntent(ref) {
    return "cancelled"; // Return the real final state: "succeeded" if the money arrived after all
  },
  async refund({ ref, amount, currency, idempotencyKey }) {
    return { ref: "their-refund-id", status: "pending" };
  },
  // Optional, served at /webhooks/example-pay. Must throw when the signature is wrong
  parseWebhook(rawBody, headers) {
    return { id: "event-id", ref: "their-id", type: "payment.updated" };
  },
};
```

Register it with `context.addPaymentProvider(provider)`. The server still compares amount and currency before it makes an order. The names `mock` and `free` are taken.

### Email and storage

```ts
import type { EmailProvider, StorageProvider } from "@xevnox/commerce-server";

export const email: EmailProvider = {
  async send(message, idempotencyKey) {
    console.log(message.to, message.subject, message.text, idempotencyKey);
  },
};
export const storage: StorageProvider = {
  name: "example-bucket",
  async put(key, body, contentType) {
    return { url: `https://cdn.example/${key}` };
  },
};
```

Register them with `context.setEmailProvider(email)` and `context.setStorage(storage)`. Only one plugin can set each.

## Trust

Plugins run inside the server with all its rights. The checks above protect against mistakes, not against a hostile plugin. Install only plugins you would trust with your database.
