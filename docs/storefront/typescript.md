# TypeScript

All packages ship their types. Responses are typed, so you rarely need to write a type yourself. Import them when you pass data around:

```ts
import type { Cart, Order, Product, Variant } from "@xevnox/commerce";

export function cheapest(product: Product): Variant | undefined {
  return [...product.variants].sort((a, b) => a.price - b.price)[0];
}
export const itemCount = (cart: Cart): number => cart.items.reduce((n, item) => n + item.quantity, 0);
export const isDone = (order: Order): boolean => order.fulfillmentStatus === "delivered" || order.status === "cancelled";
```

The client has a type too, useful for dependency injection and tests:

```ts
import type { Commerce } from "@xevnox/commerce";

export async function latest(client: Commerce) {
  return (await client.products.list({ sort: "newest", limit: 4 })).items;
}
```

The packages are ES modules. Set `"module": "NodeNext"` or `"moduleResolution": "bundler"` in `tsconfig.json`. CommonJS projects can `require()` them on Node.js 22.12 and newer.
