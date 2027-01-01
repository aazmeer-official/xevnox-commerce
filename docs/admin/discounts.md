# Discounts

```ts
// Customers type a code
await admin.discounts.create({ code: "EID20", type: "percent", value: 20, minSubtotal: 500000, maxDiscount: 200000, perCustomerLimit: 1, expiresAt: "2027-04-01T00:00:00Z" });
await admin.discounts.create({ code: "FLAT500", type: "fixed", value: 50000, usageLimit: 100, category: "apparel" });
await admin.discounts.create({ code: "SHIPFREE", type: "free_shipping", combinable: true });

// Applied to every cart that qualifies
await admin.discounts.create({ automatic: true, title: "Summer sale", type: "percent", value: 10, tag: "summer", startsAt: "2027-06-01T00:00:00Z" });
```

## Rules

- **The customer gets the best price.** Promotions marked `combinable` are added up. Everything else stands alone. Of all the possibilities, the one with the lowest total wins.
- With `category`, `tag` or `productIds`, only matching items are discounted, and only they count towards `minSubtotal`. Given together, all of them must match.
- `usageLimit` counts open checkouts too, so a limit cannot be passed by many people paying at once. A checkout that runs out gives its use back. When its payment arrives after that and the limit was reached by others, the money goes back. An order that is cancelled later keeps its use.
- `perCustomerLimit` goes by the email address used at checkout. Somebody with two addresses can use a coupon twice.
- Automatic promotions cannot have usage limits.
- Codes ignore upper and lower case.
- [Gift cards](../../GIFT_CARDS.md) are not discounts. They pay for what is left after discounts, tax and shipping, and gift cards for sale are never discounted.

```ts
const discounts = await admin.discounts.list();
await admin.discounts.update(discounts[0].id!, { active: false });
await admin.discounts.remove(discounts[0].id!); // Only if nobody used it
```

To show an old price next to a new one, set `compareAtPrice` on the variant. That is only display; it is not a discount.
