# Webhooks

The server can call your own systems when something happens. Add an address on the Webhooks page of the dashboard, or:

```ts
const { secret } = await admin.webhooks.create({ url: "https://erp.example/hooks", events: ["order.paid", "order.shipped"] });
```

The secret is shown once.

## Events

| Event | `data` |
| --- | --- |
| `order.created`, `order.paid` | `{ order }`. Orders exist only when paid, so both come together. |
| `order.shipped`, `order.delivered`, `order.cancelled` | `{ order }` |
| `order.refunded` | `{ order, refund: { id, amount } }`, once per successful refund |
| `product.created`, `product.updated` | `{ product }` |
| `inventory.updated` | `{ variantId, productId, sku, onHand, reserved, available, delta, reason, reference }`. Sent when stock is sold, returned or adjusted, not for reservations. |
| `coupon.created` | `{ coupon }` |

## Receive one

```ts
import { createServer } from "node:http";
import { verifyWebhook } from "@xevnox/commerce/webhooks";

const handled = new Set<string>(); // Use a database table in real life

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

Three things matter:

1. **Verify the raw body.** Parsing and re-encoding JSON changes the bytes and breaks the signature.
2. **Expect repeats.** If your answer gets lost, the event is sent again with the same `id`. Store the ids you have handled. Order is not guaranteed either.
3. **Answer fast.** You have 10 seconds. Save the event, answer 200, and do the work afterwards.

## The signature

`xevnox-signature: t=1767225600,v1=5f8c...` where `v1` is the HMAC-SHA256 of `{t}.{raw body}` with your secret, in hex. `verifyWebhook` also refuses timestamps more than five minutes off, so an old request cannot be replayed. It uses Web Crypto and works in Node.js, Deno, Bun and edge runtimes.

## Retries

Anything but a 2xx answer counts as a failure, including redirects. There are eight attempts, after 30 seconds, 1 minute, 2, 4, 8, 16 and 32 minutes. Then the delivery is marked `failed`. Every attempt is kept with its status and duration, and you can send it again from the dashboard:

```ts
const failed = await admin.webhooks.deliveries({ status: "failed" });
await admin.webhooks.replay(failed[0].id);
```

Events are deleted after 30 days.

## Limits on addresses

In production the address must use `https` and be public. The server checks the address it really connects to, so a name that points to an internal machine is refused.
