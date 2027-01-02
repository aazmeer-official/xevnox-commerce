# Webhooks

Two different things have this name. **Incoming** webhooks are messages from payment providers. **Outgoing** webhooks tell your own systems what happens in the shop.

## Incoming: from payment providers

| Provider | Address to enter at the provider | Checked by |
| --- | --- | --- |
| Stripe | `https://YOUR-API/webhooks/stripe` | HMAC over the raw body, with a timestamp |
| JazzCash wallet | `https://YOUR-API/webhooks/jazzcash` | `pp_SecureHash`, HMAC over all fields |
| JazzCash page | `https://YOUR-API/webhooks/jazzcash-page` | The same |
| Easypaisa | None | It has no signature that could be checked, so the server accepts nothing and asks by itself |

1. The signature is checked over the exact bytes. Without a valid one the answer is 401 and nothing is stored.
2. The message is saved in `payment_events` under the provider's event id. From here on it cannot be lost.
3. It is acted on at once. If that fails, the worker tries again after 30 seconds, then after longer and longer breaks of at most an hour, 12 times in all.
4. The provider gets 200, also for repeats, so it stops sending.

The dashboard shows every message with its state, its attempts and how often it was repeated: Payments, then a payment.

```ts
const stuck = await admin.payments.events({ status: "failed" });
```

More on this in [Payment security](PAYMENT_SECURITY.md).

## Outgoing: to your own systems

Add an address on the Webhooks page of the dashboard, or:

```ts
const { secret } = await admin.webhooks.create({ url: "https://erp.example/hooks", events: ["order.paid", "order.shipped"] });
```

The secret is shown once.

### Events

| Event | `data` |
| --- | --- |
| `order.created`, `order.paid` | `{ order }`. Both come together when the order is paid at once. With [cash on delivery](PAYMENTS.md#cash-on-delivery) `order.paid` comes days later, when staff book the cash, so pack parcels on `order.created` |
| `order.updated`, `order.shipped`, `order.delivered`, `order.cancelled` | `{ order }` |
| `order.refunded` | `{ order, refund: { id, amount } }`, once for every successful refund |
| `payment.created`, `payment.succeeded` | `{ payment: { id, provider, amount, currency, checkoutId } }` |
| `payment.failed` | The same with `reason` |
| `payment.refunded` | `{ refund, orderId }` |
| `payment.disputed` | `{ paymentId, orderId, status, amount }` |
| `checkout.created` | `{ checkout }` |
| `checkout.completed` | `{ checkoutId, orderId }` |
| `cart.updated` | `{ cart }`. Recorded only while somebody listens |
| `product.created`, `product.updated` | `{ product }` |
| `product.deleted` | `{ productId }` |
| `inventory.updated` | `{ variantId, productId, sku, onHand, reserved, available, delta, reason, reference, locationId }` |
| `inventory.low_stock` | The same numbers with `title` and `threshold`, once when the stock drops to the limit |
| `coupon.created` | `{ coupon }` |
| `customer.created`, `customer.updated` | `{ customer }` |
| `customer.deleted` | `{ customerId }` |
| `gift_card.created`, `gift_card.cancelled` | `{ giftCard }` with the last four characters of its code, never the code |
| `gift_card.redeemed` | `{ giftCard: { id, balance }, amount, orderId }` |
| `return.requested`, `return.approved`, `return.rejected`, `return.received`, `return.refunded` | `{ return }` |
| `review.created`, `review.approved` | `{ review }` |

Every event also has `id`, `type`, `version`, `storeId` and `createdAt`. `version` changes only when a payload changes in a way that could break a receiver.

You can subscribe only to what you may read. Without `payments:read`, for example, nobody can have payments sent to an address of their choice.

### Receive one

```ts
import { createServer } from "node:http";
import { verifyWebhook } from "@xevnox/commerce/webhooks";

const handled = new Set<string>(); // Use a database table with a unique key in real life

createServer(async (request, response) => {
  let body = "";
  for await (const chunk of request) body += chunk;
  try {
    const event = await verifyWebhook(body, request.headers["xevnox-signature"] as string, process.env.WEBHOOK_SECRET!);
    if (!handled.has(event.id)) {
      handled.add(event.id);
      console.log(event.type, event.data);
    }
    response.writeHead(200).end();
  } catch {
    response.writeHead(401).end();
  }
}).listen(5000);
```

1. **Check the raw body.** Parsing and writing JSON again changes the bytes and breaks the signature.
2. **Expect repeats.** If your answer gets lost, the event comes again with the same `id`. The order of events is not guaranteed either.
3. **Answer fast.** You have 10 seconds. Save the event, answer 200, and do the work afterwards.

### The signature

`xevnox-signature: t=1767225600,v1=5f8c...` where `v1` is the HMAC-SHA256 of `{t}.{raw body}` with your secret, in hex. `verifyWebhook` refuses timestamps more than five minutes off, so an old request cannot be replayed. It uses Web Crypto and works in Node.js, Deno, Bun and edge runtimes.

### Change the secret

```ts
const { secret, previousValidUntil } = await admin.webhooks.rotateSecret(webhookId);
```

For 24 hours every request carries a signature for the old and one for the new secret, so no event is lost while you switch.

### When your system is down

Anything but a 2xx answer is a failure, also a redirect. There are eight attempts, after 30 seconds, 1 minute, 2, 4, 8, 16 and 32 minutes. Then the delivery is `failed` and the store gets an email. After ten lost deliveries in a row the address is switched off, so a dead system does not collect work for ever. Switch it on again when it is back.

Every attempt is kept with its status and duration for 30 days, and can be sent again:

```ts
const failed = await admin.webhooks.deliveries({ status: "failed" });
await admin.webhooks.replay(failed[0].id);
await admin.webhooks.test(webhookId); // Sends a harmless webhook.test
```

### Which addresses are allowed

In production only `https` and only public addresses. The server checks the address it really connects to, so a name that points to an internal machine is refused, also when it is changed after the check. Redirects are not followed.

### How it works

An event is a row in the same transaction as the change it describes. No change, no event; and no slow receiver can hold up a payment. Two servers never send the same delivery, because each one claims its rows.
