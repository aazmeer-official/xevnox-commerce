# Discounts

```ts
// Customers type a code
await admin.discounts.create({ code: "EID20", type: "percent", value: 20, minSubtotal: 5000, maxDiscount: 2000, perCustomerLimit: 1, expiresAt: "2027-04-01T00:00:00Z" });
await admin.discounts.create({ code: "FLAT500", type: "fixed", value: 500, usageLimit: 100, category: "apparel" });
await admin.discounts.create({ code: "SHIPFREE", type: "free_shipping" });

// Applied to every cart that qualifies
await admin.discounts.create({ automatic: true, title: "Summer sale", type: "percent", value: 10, tag: "summer" });
```

## Rules

- **Discounts never stack.** The customer gets the one that gives the lowest total.
- With `category` or `tag`, only matching items are discounted, and only they count towards `minSubtotal`.
- `usageLimit` counts open checkouts too, so a limit cannot be passed by many people paying at once. An expired checkout gives its use back.
- `perCustomerLimit` goes by the email address used at checkout. Someone with two addresses can use a coupon twice.
- Automatic promotions cannot have usage limits.
- Codes ignore upper and lower case.

```ts
const discounts = await admin.discounts.list();
await admin.discounts.update(discounts[0].id, { active: false });
```

To show an old price next to a new one, set `compareAtPrice` on the variant. That is only display; it is not a discount.

Gift cards are not available. An order has exactly one payment, and a gift card would need to share an order with a second one, including in refunds.
