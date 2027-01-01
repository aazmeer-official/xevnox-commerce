# Next.js

For the App Router, Next.js 15 or newer. Tested with 16.

```sh
npm install @xevnox/commerce-next
```

```ini
# .env.local
NEXT_PUBLIC_COMMERCE_API_URL=http://localhost:4000
NEXT_PUBLIC_COMMERCE_PUBLIC_KEY=pk_...
# Optional, server only
COMMERCE_API_URL=http://api.internal:4000
COMMERCE_SECRET_KEY=sk_...
COMMERCE_WEBHOOK_SECRET=whsec_...
```

Next.js writes `NEXT_PUBLIC_` values into the browser files **when it builds**. After a new key or another address of the server, build again. For one build that runs in several places, read the values in a server component and pass them to `CommerceProvider` with `config`.

Product data is kept for a minute, so somebody can still see a piece that was just sold. The server refuses to sell it twice. Where that matters, ask without a cache, `getProduct(slug, { revalidate: 0 })`, or let the [webhook](#refresh-at-once-when-the-store-changes) refresh the pages.

## Three entry points

| Import | Runs | Contains |
| --- | --- | --- |
| `@xevnox/commerce-next` | Browser | `NextCommerceProvider` and every [React hook](react.md) |
| `@xevnox/commerce-next/server` | Server | Cached product data, metadata helpers, `getAdmin` |
| `@xevnox/commerce-next/webhooks` | Server | Route handler that refreshes the cache |

Importing a server entry point from a client component stops the build. A variable that starts with `NEXT_PUBLIC_` and holds a secret key makes the server helpers throw, because Next.js would already have copied it into the browser bundle.

## Layout

```tsx
import { NextCommerceProvider } from "@xevnox/commerce-next";
import type { ReactNode } from "react";

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body><NextCommerceProvider>{children}</NextCommerceProvider></body></html>;
}
```

## Product page

```tsx
import { getProduct, getProductOrNotFound, productMetadata } from "@xevnox/commerce-next/server";
import type { Metadata } from "next";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const product = await getProduct((await params).slug);
  return product ? productMetadata(product) : {};
}
export default async function Page({ params }: Props) {
  const product = await getProductOrNotFound((await params).slug);
  return <h1>{product.title}</h1>;
}
```

`getProducts(query)`, `getCategories()`, `getCollections()`, `getCollection(slug)`, `getRelatedProducts(slug)`, `getReviews(slug)`, `getStore()` and `productParams()` (for `generateStaticParams`) work the same way. Everything is cached for 60 seconds; pass `{ revalidate: 0 }` to always ask the API.

Cart, checkout and account data belong to one visitor. Use the hooks in client components for those.

## Refresh at once when the store changes

Create `app/api/commerce/route.ts`:

```ts
import { createWebhookHandler } from "@xevnox/commerce-next/webhooks";

export const POST = createWebhookHandler();
```

Then add a webhook in the dashboard that points to `https://your-site/api/commerce` with the events `product.created`, `product.updated` and `inventory.updated`, and put its secret in `COMMERCE_WEBHOOK_SECRET`.

## Admin access from the server

```ts
import { getAdmin } from "@xevnox/commerce-next/server";

export async function lowStock() {
  return (await getAdmin().analytics.get()).lowStock;
}
```

`getAdmin()` can do almost anything in the store. Check who is asking before you call it from a server action or route.

## Before you go live

- Send security headers, as `examples/nextjs-store/next.config.ts` does.
- Pages rendered on your server all reach the API from one address, see [Deployment](../../DEPLOYMENT.md#the-shops).

A complete shop is in `examples/nextjs-store`.
