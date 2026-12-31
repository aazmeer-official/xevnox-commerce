# Inventory

Each variant has two numbers: `onHand` is what you own, `reserved` is held by open checkouts. Customers can buy the difference, `available`.

| Moment | onHand | reserved |
| --- | --- | --- |
| Checkout created | | + quantity |
| Paid | - quantity | - quantity |
| Checkout cancelled or expired | | - quantity |
| Order cancelled, after the refund | + quantity | |

Reservations are made with a conditional update in the database, so two customers can never both get the last item.

```ts
await admin.inventory.adjust(variantId, { delta: -2, reason: "damaged in storage" });
const history = await admin.inventory.history(variantId);
```

An adjustment cannot take stock below what is reserved. Every movement is kept with its reason and the order it belongs to.

Products at or below the low-stock number appear on the dashboard and in [analytics](/admin/analytics). Change the number under Settings:

```ts
await admin.settings.update({ lowStockThreshold: 10 });
```
