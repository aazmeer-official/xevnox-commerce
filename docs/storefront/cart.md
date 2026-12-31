# Cart

```ts
let cart = await commerce.cart.add(variantId, 2);
cart = await commerce.cart.update(cart.items[0].id, { quantity: 3 });
cart = await commerce.cart.remove(cart.items[0].id);
cart = await commerce.cart.get();
cart = await commerce.cart.clear();
```

Every call returns the whole cart. `add` takes a variant id, or a product id when the product has a single variant. Adding more than is available fails with `INSUFFICIENT_STOCK`.

## Totals, coupons and shipping

`quote` gives the exact amounts a checkout would charge. It reserves nothing.

```ts
const quote = await commerce.cart.quote({ couponCode: "WELCOME10", country: "PK", shippingMethodId: methodId });
console.log(quote.subtotal, quote.discount, quote.shipping, quote.tax, quote.total);
```

A wrong coupon throws `INVALID_COUPON`. Discounts never stack: when an automatic promotion is better than the coupon, the promotion is used and `couponApplied` is `false`.

```ts
const options = await commerce.cart.shippingOptions({ country: "PK", city: "Lahore" });
```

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
