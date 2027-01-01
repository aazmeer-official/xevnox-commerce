# Inventory

Each variant has two numbers: `onHand` is what you own, `reserved` is held by open checkouts. Customers can buy the difference, `available`.

| Moment | onHand | reserved |
| --- | --- | --- |
| Checkout created | | + quantity |
| Paid | - quantity | - quantity |
| Checkout cancelled or expired | | - quantity |
| Order cancelled, after the refund | + quantity | |
| Returned item put back | + quantity | |

Reservations are made with a conditional update in the database, so two customers can never both get the last item.

```ts
await admin.inventory.adjust(variantId, { delta: -2, reason: "Damaged in storage" });
const history = await admin.inventory.history(variantId);
```

An adjustment cannot take stock below what is reserved. Every movement is kept with its reason and the order it belongs to.

## Several places

```ts
const warehouse = await admin.locations.create({ name: "Karachi", priority: 2 });
const levels = await admin.inventory.levels(variantId);
await admin.inventory.transfer({ variantId, from: levels[0].locationId, to: warehouse.id, quantity: 10 });
```

Sales are taken from the location with the lowest `priority` first, and from the next ones when it has too few. A cancellation puts every item back where it came from. Customers see the sum.

## Low stock

Products at or below the limit appear on the dashboard and in [the numbers](analytics.md). When a sale takes one below it, the store gets one email and the `inventory.low_stock` event. Change the limit under Settings:

```ts
await admin.settings.update({ lowStockThreshold: 10, lowStockAlerts: true });
```
