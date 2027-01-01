# React

```sh
npm install @xevnox/commerce-react
```

## Provider

```tsx
import { CommerceProvider } from "@xevnox/commerce-react";
import type { ReactNode } from "react";

const config = { apiUrl: "http://localhost:4000", publicKey: "pk_your_public_key" };

export function Root({ children }: { children: ReactNode }) {
  return <CommerceProvider config={config}>{children}</CommerceProvider>;
}
```

The configuration is checked at once and a mistake is explained in the error. You can pass `client` instead of `config` if you create the SDK client yourself.

## Reading data

```tsx
import { formatMoney, useProducts } from "@xevnox/commerce-react";

export function ProductList() {
  const { products, isLoading, error, isEmpty, refetch } = useProducts({ category: "apparel" });
  if (isLoading) return <p>Loading</p>;
  if (error) return <button type="button" onClick={refetch}>{error.message}. Try again</button>;
  if (isEmpty) return <p>Nothing here yet</p>;
  return <ul>{products.map((p) => <li key={p.id}>{p.title}, {formatMoney(p.variants[0].price, "usd")}</li>)}</ul>;
}
```

Components that ask for the same thing share one request. Results are reused for 30 seconds; change it with `staleTime`. Data you already have from a server render goes in as `initialData`:

```tsx
import { type Product, useProduct } from "@xevnox/commerce-react";

export function Stock({ initial }: { initial: Product }) {
  const { product = initial } = useProduct(initial.slug, { initialData: initial, staleTime: 10_000 });
  return <p>{product.variants[0].available} left</p>;
}
```

## Changing the cart

```tsx
import { useAddToCart, useCart } from "@xevnox/commerce-react";

export function AddButton({ variantId }: { variantId: string }) {
  const add = useAddToCart();
  const { itemCount } = useCart();
  return (
    <>
      <button type="button" disabled={add.isPending} onClick={() => add.mutate(variantId, 1)}>Add to cart ({itemCount})</button>
      {add.error && <p role="alert">{add.error.message}</p>}
    </>
  );
}
```

`mutate` never throws. After a failure it gives `undefined`, and the reason is in `error`. `mutateAsync` throws, for use with `try`. Cart changes run one after another, so fast clicks end with the right number.

## Checkout

```tsx
import { useCheckout, useCoupons, useQuote, useShippingOptions } from "@xevnox/commerce-react";

export function Pay({ address }: { address: { name: string; line1: string; city: string; postalCode?: string; country: string } }) {
  const shipping = useShippingOptions({ country: address.country });
  const method = shipping.options[0];
  const { quote } = useQuote({ country: address.country, shippingMethodId: method?.id });
  const coupon = useCoupons();
  const checkout = useCheckout();

  async function submit() {
    const created = await checkout.create.mutate({ email: "sana@example.com", shippingAddress: address, shippingMethodId: method.id, expectedTotal: quote?.total });
    if (created) await checkout.pay.mutate("stripe"); // Then show the provider's form, and call checkout.verify.mutate()
  }
  return (
    <>
      <button type="button" onClick={() => coupon.apply.mutate("WELCOME10")}>Use code</button>
      <button type="button" disabled={!quote || !method} onClick={submit}>Pay</button>
      {checkout.create.error && <p role="alert">{checkout.create.error.message}</p>}
    </>
  );
}
```

The coupon from `useCoupons` and the cards from `useGiftCards` are used by `useQuote` and `useCheckout` automatically.

While you develop, the payment method `mock` stands in for a provider. It has no hook of its own; take the client:

```tsx
import { useCheckout, useCommerce } from "@xevnox/commerce-react";

function SimulatedPayment() {
  const commerce = useCommerce(); // The SDK itself, for everything that has no hook
  const { checkout, verify } = useCheckout();
  if (!checkout) return null;
  const answer = async (outcome: "succeeded" | "failed") => {
    // In a second tab it may have been answered already. What counts is what the server says next.
    await commerce.payments.mockComplete(checkout.id, outcome).catch(() => undefined);
    await verify.mutate();
  };
  return <button type="button" onClick={() => answer("succeeded")}>Approve payment</button>;
}
```

`resume` loads the last checkout of this browser, for the page after the payment, and gives `null` when there is none.

## All hooks

| Hook | Gives you |
| --- | --- |
| `useStore()` | `info`: name, currency, payment methods with their fields |
| `useProducts(query, options)` | `products`, `total`, `isEmpty` |
| `useProduct(idOrSlug, options)` | `product`, `notFound` |
| `useRelatedProducts(idOrSlug)` | `products` |
| `useReviews(idOrSlug, page)` | `reviews`, and `submit` and `remove` for the customer's own |
| `useCategories()`, `useCollections()` | `categories`, `collections` |
| `useCart()` | `cart`, `items`, `itemCount`, `subtotal`, `isEmpty`, `clear` |
| `useAddToCart()`, `useUpdateCartItem()`, `useRemoveFromCart()` | `mutate`, `isPending`, `error`, `reset` |
| `useCoupons()` | `code`, `apply`, `remove` |
| `useGiftCards()` | `applied`, `apply`, `remove`, `clear`, and for cards in the account `saved`, `toggleSaved`, `save` |
| `useQuote(input)` | `quote` |
| `useShippingOptions(destination)` | `options` |
| `useCheckout()` | `checkout`, `payment`, `create`, `update`, `pay`, `follow`, `verify`, `cancel`, `resume` |
| `useAuth()` | `customer`, `isSignedIn`, `login`, `register`, `logout`, `logoutEverywhere`, `requestPasswordReset`, `resetPassword`, `verifyEmail`, `resendVerification` |
| `useCustomer()` | `customer`, `addresses`, `reviews`, `update`, `saveAddress`, `removeAddress`, `exportData`, `deleteAccount` |
| `useOrders(page)` | `orders`, `isEmpty` |
| `useOrder(id)` | `order`, `requestReturn`, `cancelReturn`, `invoice`, `download` |
| `useGuestOrder(token)` | The same without an account, for the link in an email |
| `useCommerce()` | The SDK client itself |

Reading hooks also return `data`, `error`, `isLoading`, `isFetching` and `refetch`. A complete app is in `examples/react-store`.
