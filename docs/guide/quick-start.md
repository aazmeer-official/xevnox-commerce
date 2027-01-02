# Quick start

This buys a product with a simulated payment, in five minutes and without a page. To build a shop with a page, follow [the tutorial](tutorial.md). You need a running backend, see [Environment setup](../../ENVIRONMENT_SETUP.md#your-own-shop), and the public key that `pnpm db:seed` printed. `pnpm dev` starts it with simulated payments switched on.

## 1. Create the client

```ts
import { createCommerce } from "@xevnox/commerce";

export const commerce = createCommerce({
  apiUrl: "http://localhost:4000",
  publicKey: "pk_your_public_key",
});
```

The public key can read active products and use its own carts. It is safe in a browser. The SDK refuses a key that does not start with `pk_`, so a secret key cannot end up there by mistake.

## 2. Show products

```ts
import { formatMoney } from "@xevnox/commerce";

const { items } = await commerce.products.list({ limit: 10 });
for (const product of items) {
  console.log(product.title, formatMoney(product.variants[0].price, "usd"));
}
```

Amounts are whole numbers in the smallest unit: `1999` is $19.99.

## 3. Fill the cart

```ts
const product = await commerce.products.get("classic-tee");
await commerce.cart.add(product.variants[0].id, 2);
```

The SDK creates the cart when it is first needed and remembers it in `localStorage`.

## 4. Check out and pay

```ts
const shippingAddress = { name: "Sana Tariq", line1: "12 Mall Road", city: "Lahore", postalCode: "54000", country: "PK" };
const [method] = await commerce.cart.shippingOptions(shippingAddress);

const checkout = await commerce.checkout.create({
  email: "sana@example.com",
  shippingAddress,
  shippingMethodId: method.id,
  couponCode: "WELCOME10",
});

await commerce.payments.create({ checkoutId: checkout.id, provider: "mock" });
await commerce.payments.mockComplete(checkout.id); // Development only

const done = await commerce.payments.verify(checkout.id);
console.log(done.order?.number);
```

The same script is in `examples/quickstart.mjs`:

```sh
PUBLIC_KEY=pk_... node examples/quickstart.mjs
```

## Next

- [Build a shop from an empty page](tutorial.md)
- [Use the React hooks](../integrations/react.md)
- [Take real payments](../../PAYMENTS.md)
- [Open the admin dashboard](../admin/dashboard.md)
