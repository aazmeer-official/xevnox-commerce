# @xevnox/commerce-react

React hooks for XEVNOX Commerce, with a shared cache and loading and error states. React 18 or newer.

```tsx
import { CommerceProvider, useAddToCart, useProducts } from "@xevnox/commerce-react";

const config = { apiUrl: "https://api.shop.example", publicKey: "pk_your_public_key" };

function Shop() {
  const { products, isLoading } = useProducts();
  const add = useAddToCart();
  if (isLoading) return <p>Loading</p>;
  return products.map((p) => <button key={p.id} type="button" onClick={() => add.mutate(p.variants[0].id)}>{p.title}</button>);
}
export const App = () => <CommerceProvider config={config}><Shop /></CommerceProvider>;
```

Data: `useProducts`, `useProduct`, `useCategories`, `useCart`, `useQuote`, `useShippingOptions`, `useOrders`, `useOrder`.
Actions: `useAddToCart`, `useUpdateCartItem`, `useRemoveFromCart`, `useCoupons`, `useCheckout`, `useAuth`, `useCustomer`.
