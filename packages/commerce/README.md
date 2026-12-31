# @xevnox/commerce

TypeScript SDK for a XEVNOX Commerce server. No dependencies, no framework.

```ts
import { createCommerce, formatMoney } from "@xevnox/commerce";

const commerce = createCommerce({ apiUrl: "https://api.shop.example", publicKey: "pk_your_public_key" });
const { items } = await commerce.products.list({ limit: 10 });
const cart = await commerce.cart.add(items[0].variants[0].id, 2);
console.log(formatMoney(cart.subtotal, cart.currency));
```

| Import | For |
| --- | --- |
| `@xevnox/commerce` | Storefronts, with a public key |
| `@xevnox/commerce/admin` | Your servers and scripts, with a secret key |
| `@xevnox/commerce/webhooks` | Verifying events the server sends you |

ES modules, Node.js 22 or newer, and current browsers.
