# @xevnox/commerce-next

XEVNOX Commerce for the Next.js App Router. Next.js 15 or newer.

| Import | Runs | For |
| --- | --- | --- |
| `@xevnox/commerce-next` | Browser | Provider and all hooks of `@xevnox/commerce-react` |
| `@xevnox/commerce-next/server` | Server only | Cached products, metadata, admin client |
| `@xevnox/commerce-next/webhooks` | Server only | Refreshes the cache when the store changes |

```tsx
import { getProducts } from "@xevnox/commerce-next/server";

export default async function Page() {
  const { items } = await getProducts({ limit: 12 });
  return <ul>{items.map((p) => <li key={p.id}>{p.title}</li>)}</ul>;
}
```

Set `NEXT_PUBLIC_COMMERCE_API_URL` and `NEXT_PUBLIC_COMMERCE_PUBLIC_KEY`. Keep `COMMERCE_SECRET_KEY` and `COMMERCE_WEBHOOK_SECRET` without the `NEXT_PUBLIC_` prefix.
