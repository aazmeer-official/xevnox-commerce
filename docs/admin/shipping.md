# Shipping

```ts
await admin.shipping.create({ name: "Standard", country: "PK", price: 25000, pricePerKg: 10000, freeOver: 1500000 });
await admin.shipping.create({ name: "Express, up to 5 kg", country: "PK", price: 60000, maxWeightGrams: 5000 });
await admin.shipping.create({ name: "International", country: "*", price: 350000 });
```

- `country` is a two-letter code, or `*` for everywhere.
- The customer pays `price` plus `pricePerKg` for every started kilogram, from the `weightGrams` of the variants.
- A method disappears when the cart is heavier than `maxWeightGrams`.
- `freeOver` compares with the subtotal after discounts.

To use live rates from a courier, write a [shipping plugin](/extend/plugins). Its rates appear next to your own.

Tax is not added to shipping.
