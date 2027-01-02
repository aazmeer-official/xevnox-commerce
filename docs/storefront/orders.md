# Orders and returns

An order exists when its payment is confirmed, or at once with [cash on delivery](../../PAYMENTS.md#cash-on-delivery). Its state is in [three fields](../guide/concepts.md#the-three-states-of-an-order). Signed-in customers can read their own:

```ts
const orders = await commerce.orders.getMyOrders({ limit: 20 });
const order = await commerce.orders.get(orderId);
```

Someone else's order gives `ORDER_NOT_FOUND`.

## Without an account

Every order email has a link to `{storefrontUrl}/track?token=...`. Make that page:

```ts
const token = new URLSearchParams(location.search).get("token") ?? "";
const order = await commerce.guestOrders.get(token);
console.log(order.number, order.shipment?.status, order.downloads, order.returns);
```

The token opens this one order. Invoice, downloads and returns work with it too.

## Three separate states

| Field | Values |
| --- | --- |
| `status` | `confirmed`, `processing`, `cancelling`, `cancelled` |
| `paymentStatus` | `paid`, `partially_refunded`, `refunded`. With cash on delivery also `pending`, and `cancelled` when the cash never came |
| `amountDue` | What the courier still has to collect, else 0 |
| `fulfillmentStatus` | `unfulfilled`, `shipped`, `delivered` |

`cancelling` means the refund is running and nothing can ship. `refunded` is the amount that has gone back, `refundPending` what is on its way. `payments` lists everything the order was paid with.

Order numbers count up per store, starting at 1001.

## Tracking, invoice, files

```ts
const { shipment, downloads } = await commerce.orders.get(orderId);
if (shipment) console.log(shipment.status, shipment.carrier, shipment.trackingUrl);

const html = await commerce.orders.invoice(orderId); // A page to print
if (downloads.length) {
  const file = await commerce.orders.download(orderId, downloads[0].id); // Counts as one of the allowed downloads
  console.log(file.size);
}
```

Show the invoice in an `<iframe srcdoc>` or a new window.

## Returns

```ts
const order = await commerce.orders.get(orderId);
const request = await commerce.orders.requestReturn(orderId, {
  items: [{ orderItemId: order.items[0].id, quantity: 1 }],
  reason: "Too small",
});
await commerce.orders.cancelReturn(orderId, request.id); // Changed their mind
```

```
requested -> approved -> received -> refunded
          -> rejected
```

Customers can ask for a return of delivered orders within the store's return window (`store.get().returnWindowDays`). They get an email at every step. The refund is what the items really cost, after discounts and with tax. Shipping is not refunded automatically.
