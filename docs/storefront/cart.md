# Cart

```ts
let cart = await commerce.cart.add(variantId, 2);
cart = await commerce.cart.update(cart.items[0].id, { quantity: 3 });
cart = await commerce.cart.remove(cart.items[0].id);
cart = await commerce.cart.get();
cart = await commerce.cart.clear();
```

Every call returns the whole cart. `add` takes a variant id, or a product id when the product has a single variant. Adding more than is available fails with `INSUFFICIENT_STOCK`.

Details of one line, such as an engraving, go in the third argument. The same variant with other details is a line of its own.

```ts
await commerce.cart.add(variantId, 1, { engraving: "For Sana" });
```

`cart.get()` and `useCart()` make an empty cart on the server when this browser has none. Carts that nobody uses are removed by themselves.

## Totals, coupons, shipping and gift cards

`quote` gives the exact amounts a checkout would charge. It reserves nothing.

```ts
const quote = await commerce.cart.quote({ couponCode: "WELCOME10", country: "PK", shippingMethodId: methodId });
console.log(quote.subtotal, quote.discount, quote.shipping, quote.tax, quote.total, quote.amountDue);
```

- A wrong coupon throws `INVALID_COUPON`. When an automatic promotion is better than the coupon and both cannot be combined, the promotion is used and `couponApplied` is `false`.
- `discounts` and `taxLines` say how the sums came about.
- `amountDue` is what is left after [gift cards](../../GIFT_CARDS.md).

```ts
const options = await commerce.cart.shippingOptions({ country: "PK", region: "Punjab", city: "Lahore" });
```

`cart.requiresShipping` is `false` when there are only files and gift cards in it. Then you need no address and no shipping method, only the customer's `country` for the tax.

## Items that stop being available

Adding to a cart does not reserve stock, checkout does. Check `purchasable` before you offer checkout:

```ts
const cart = await commerce.cart.get();
const blocked = cart.items.filter((item) => !item.purchasable);
```

## Who can see a cart

- A guest cart is protected by a secret token kept in the browser. The cart id alone opens nothing.
- When the customer signs in, the guest cart is merged into their own cart. Quantities are added together and capped at the stock.
- A signed-in customer has one cart and finds it on every device.
- A cart expires 30 days after its last change. The SDK then starts a new one.

Staff can see carts that signed-in customers left behind on the Customers page of the dashboard. No reminder is sent automatically, because marketing emails need the customer's consent.
