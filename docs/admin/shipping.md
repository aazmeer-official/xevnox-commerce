# Shipping

A zone says where, a method says how and for how much.

```ts
const punjab = await admin.shipping.createZone({ name: "Punjab", countries: ["PK"], regions: ["Punjab"] });
const world = await admin.shipping.createZone({ name: "Rest of the world", countries: ["*"], fallback: true });

await admin.shipping.create({ name: "Same day", zoneId: punjab.id, price: 30000, maxWeightGrams: 5000 });
await admin.shipping.create({ name: "International", zoneId: world.id, price: 350000 });
await admin.shipping.create({ name: "Standard", country: "PK", price: 25000, pricePerKg: 10000, freeOver: 1500000 }); // A zone for one country
```

- `countries` are two-letter codes, or `*` for everywhere. `regions` narrows them down.
- A `fallback` zone counts only where no other zone matches.
- The customer pays `price` plus `pricePerKg` for every started kilogram, from the `weightGrams` of the variants.
- A method disappears when the cart is heavier than `maxWeightGrams`.
- `freeOver` compares with the subtotal after discounts.
- Files and gift cards are not shipped. A cart with nothing else needs no method.

Tax on shipping is set per [tax rate](taxes.md).

To use live rates from a courier, write a [shipping plugin](../extend/plugins.md). Its rates appear next to your own.
