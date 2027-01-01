# Plugins

A plugin adds payment providers, couriers, tax services, search, email, file storage, checkout rules or reactions to events, without changes to the server's code.

```ts
import { definePlugin } from "@xevnox/commerce-server";
import { z } from "zod";

export const localCourier = definePlugin({
  name: "local-courier",
  version: "1.0.0",
  description: "Same-day delivery in one city",
  permissions: ["shipping", "checkout:validate", "events:read"],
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

A longer version is in `examples/plugins/local-courier.mjs`.

### What a payment provider must prove

`retrieveIntent` may answer `succeeded` only together with the amount. If the provider's answer lacks something that ties it to this payment, set `incomplete: "the order number"`. Nothing is confirmed then, and staff are told. `amountSignedByUs: true` allows a missing amount. It is right only when your signature covered the amount and the provider's documentation says that its answer has none.

## Permissions

A plugin says what it needs. Registering anything else stops it from loading.

| Permission | Allows |
| --- | --- |
| `payments` | `addPaymentProvider` |
| `shipping` | `addShippingProvider` |
| `tax` | `setTaxProvider` |
| `search` | `setSearchProvider` |
| `email` | `setEmailProvider` |
| `storage` | `setStorage` |
| `checkout:validate` | `addCheckoutValidator` |
| `events:read` | `on` |
| `customer-data` | Names, emails, streets and phone numbers in checkouts and events. Without it they are left out |

The server never hands a plugin its keys, its settings or the database.

## Life of a plugin

1. **Validate.** The configuration is checked with your schema. Error messages name the field and never print its value.
2. **Set up.** `setup` has 10 seconds. What it registers takes effect only if it finishes, so a plugin that fails halfway leaves nothing behind.
3. **Run.** Registering anything after `setup` throws.
4. **Close.** `close` runs when the server stops, in reverse order.

A plugin that fails to start stops the server, with its name in the message. Mark it as dispensable to skip it instead: `localCourier(config, { optional: true })`.

## Switch it off for one store

On the Plugins page of the dashboard, or:

```ts
const plugins = await admin.plugins.list();
await admin.plugins.setEnabled("local-courier", false);
```

Its providers, rules and event handlers then do not exist for this store. Payments that were already started are still finished. Who switched what is in the activity log.

## When a plugin fails later

| Extension | What happens |
| --- | --- |
| Shipping provider | Its rates are missing, the others still show. 5 second limit |
| Tax provider | The checkout is refused. The shop never sells without tax by accident |
| Search provider | The built-in search is used |
| Checkout validator | The checkout is refused with `PLUGIN_ERROR`. A rule that cannot be checked is not skipped |
| Event handler | Tried up to five times. Other plugins are not run again. Use `event.id` to ignore repeats |

## Contracts

### Payment provider

```ts
import type { PaymentProvider } from "@xevnox/commerce-server";

export const provider: PaymentProvider = {
  name: "example-pay",
  currencies: ["pkr"], // Leave it out for every currency
  fields: [{ name: "mobileNumber", label: "Mobile number", pattern: "03[0-9]{9}" }], // What the shop has to ask for
  // Called again with the same idempotencyKey it must return the same payment and never a second charge
  async createIntent({ amount, currency, idempotencyKey, details, returnUrl }) {
    return { ref: "their-id", clientSecret: "", status: "pending", amount, currency, action: { type: "redirect", url: "https://pay.example/their-id" } };
  },
  async retrieveIntent(ref) {
    return { ref, clientSecret: "", status: "succeeded", amount: 1000, currency: "pkr" };
  },
  async cancelIntent(ref) {
    return "cancelled"; // Return the real final state: "succeeded" if the money arrived after all
  },
  // Leave it out when there is no refund API. Staff then send the money and confirm it
  async refund({ ref, amount, idempotencyKey }) {
    return { ref: "their-refund-id", status: "pending" };
  },
  // Optional, served at /webhooks/example-pay. Must throw when the signature is wrong
  parseWebhook(rawBody, headers) {
    return { id: "event-id", ref: "their-id", type: "payment.updated" };
  },
  // Optional. `xevnox doctor` calls it to find a wrong key before a customer does. Ask for something harmless, and throw when it is refused
  async check() {
    return "test mode";
  },
  // Optional, for the daily comparison
  async listTransactions({ from, to }) {
    return [];
  },
};
```

Register it with `context.addPaymentProvider(provider)`. Whatever it says, the server compares amount, currency and reference before it makes an order. The names `mock`, `free`, `gift_card`, `bank_transfer` and `cash_on_delivery` are taken. The three providers in `packages/` are good examples.

### Tax, search, email and storage

```ts
import type { EmailProvider, SearchProvider, StorageProvider, TaxProvider } from "@xevnox/commerce-server";

export const tax: TaxProvider = {
  name: "example-tax",
  async rates(request) {
    return [{ taxClass: "standard", name: "GST", rateBps: 1800, appliesToShipping: false }]; // The amounts are calculated by the server
  },
};
export const search: SearchProvider = {
  name: "example-search",
  async search({ storeId, query }) {
    return ["prod_1", "prod_2"]; // Product ids, best first
  },
};
export const email: EmailProvider = {
  async send(message, idempotencyKey) {
    console.log(message.to, message.subject, message.text, message.html, idempotencyKey);
  },
};
export const storage: StorageProvider = {
  name: "example-bucket",
  async put(key, body, contentType) {
    return { url: `https://cdn.example/${key}` };
  },
  // Files for sale also need putPrivate, readPrivate and removePrivate. They must not have a public address.
};
```

Only one plugin can set each of these.

## Trust

Plugins run inside the server process. The permissions are enforced where a plugin talks to the server. They protect against mistakes and make visible what a plugin does; they are **not a wall against hostile code**. Install only plugins whose code you would trust with your database.
