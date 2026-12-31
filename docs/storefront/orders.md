# Orders

An order exists only when it has been paid. Signed-in customers can read their own:

```ts
const orders = await commerce.orders.getMyOrders({ limit: 20 });
const order = await commerce.orders.get(orderId);
```

Someone else's order gives `ORDER_NOT_FOUND`. Guests see their order through the checkout they made, with `commerce.checkout.current()`.

## Three separate states

| Field | Values |
| --- | --- |
| `status` | `confirmed`, `processing`, `cancelling`, `cancelled` |
| `paymentStatus` | `paid`, `partially_refunded`, `refunded` |
| `fulfillmentStatus` | `unfulfilled`, `shipped`, `delivered` |

`cancelling` is short: the refund is running and nothing can ship. `refunded` is the amount returned so far.

## Tracking

```ts
const { shipment } = await commerce.orders.get(orderId);
if (shipment) console.log(shipment.status, shipment.carrier, shipment.trackingUrl);
```

Order numbers count up per store, starting at 1001.
