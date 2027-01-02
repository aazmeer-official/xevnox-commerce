# xevnox: headless ecommerce with cash on delivery

**You design the shop. XEVNOX keeps its books.** A commerce server that you run yourself, its dashboard, and a typed SDK, in one package.

> **Development preview.** Status: DEVELOPMENT READY. This is **not ready for production**. Stripe, JazzCash, Easypaisa and email were never tried with a real account, no shop has used it with real customers, and nobody from outside has reviewed its security. Use it to build and to try out.

![An order with cash on delivery, from the shop to the cash in the dashboard](https://raw.githubusercontent.com/aazmeer-official/xevnox-commerce/main/docs/images/cash-on-delivery.webp)

## A new shop

```sh
npx xevnox create my-store
```

It asks for a template (Next.js, React or plain TypeScript), the currency and the country. You get a working shop with products, cart, checkout, accounts, orders and a dashboard, with simulated payments. Node.js 22 and PostgreSQL 16 are needed.

## In a project you have

```sh
npm install xevnox
```

```ts
import { createCommerce, formatMoney } from "xevnox";

const commerce = createCommerce({ apiUrl: "http://localhost:4000", publicKey: "pk_your_public_key" });
const { items } = await commerce.products.list({ limit: 10 });
const cart = await commerce.cart.add(items[0].variants[0].id, 2);
console.log(formatMoney(cart.subtotal, cart.currency));
```

The server, in a folder of its own:

```sh
npx xevnox init     # writes .env and xevnox.config.mjs. Put your database address into .env
npx xevnox migrate
npx xevnox seed     # a small store with a few products, and its keys
npx xevnox dev      # API on :4000, dashboard on :4000/admin
```

| Import | For |
| --- | --- |
| `xevnox` | Shops, with a public key |
| `xevnox/react` | React hooks. Needs React 18 or newer |
| `xevnox/next`, `/next/server`, `/next/webhooks` | Next.js 15 or newer, App Router |
| `xevnox/admin` | Your servers and scripts, with a secret key |
| `xevnox/webhooks` | Verifying events that the server sends |
| `xevnox/server` | The server as a library, and `definePlugin` |
| `xevnox/stripe`, `/jazzcash`, `/easypaisa` | Payment providers |
| `xevnox/smtp` | Email through any mail server |
| `xevnox/platform` | Accounts and plans, for a hosted service |

Only what you import reaches the browser. Importing `xevnox/next/server` in a client component stops the build.

Every `xevnox/…` is the same code as the package `@xevnox/commerce-…`. Use this one **or** those, not both in one project: they would not know of each other.

## Before you sell with it

Simulated payments are refused on a live server. Try one real payment and one refund with your provider first. [What is open](https://github.com/aazmeer-official/xevnox-commerce/blob/main/project/RELEASE_READINESS.md), [known limitations](https://github.com/aazmeer-official/xevnox-commerce/blob/main/project/KNOWN_LIMITATIONS.md), [all documentation](https://github.com/aazmeer-official/xevnox-commerce/blob/main/docs/README.md), [for AI assistants](https://github.com/aazmeer-official/xevnox-commerce/blob/main/packages/commerce/llms.txt).
