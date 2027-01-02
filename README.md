# XEVNOX Commerce: open-source headless ecommerce with cash on delivery

[![CI](https://github.com/aazmeer-official/xevnox-commerce/actions/workflows/ci.yml/badge.svg)](https://github.com/aazmeer-official/xevnox-commerce/actions/workflows/ci.yml)
[![Browsers and systems](https://github.com/aazmeer-official/xevnox-commerce/actions/workflows/systems.yml/badge.svg)](https://github.com/aazmeer-official/xevnox-commerce/actions/workflows/systems.yml)
[![npm](https://img.shields.io/npm/v/xevnox?color=0b5b46)](https://www.npmjs.com/package/xevnox)
[![MIT licence](https://img.shields.io/badge/licence-MIT-0b5b46)](https://github.com/aazmeer-official/xevnox-commerce/blob/main/LICENSE)

**You design the shop. XEVNOX keeps its books.** A self-hosted ecommerce backend for Node.js and PostgreSQL, with a dashboard and a typed SDK for React, Next.js or any other page. In many countries most people pay when the parcel arrives, so cash on delivery is part of the core and not an afterthought.

```sh
npx xevnox create my-store
```

![An order with cash on delivery: chosen at the checkout, shown as due in the dashboard, and booked when the courier brings the money](docs/images/cash-on-delivery.webp)

| Taana, Next.js | Kilohertz, React | Nukkar, plain JavaScript |
| --- | --- | --- |
| [![The clothing shop Taana](docs/images/taana.webp)](https://github.com/aazmeer-official/xevnox-commerce/tree/main/examples/nextjs-store) | [![The electronics shop Kilohertz](docs/images/kilohertz.webp)](https://github.com/aazmeer-official/xevnox-commerce/tree/main/examples/react-store) | [![The general store Nukkar](docs/images/nukkar.webp)](https://github.com/aazmeer-official/xevnox-commerce/tree/main/examples/vanilla-js-store) |

Three demo shops on one server. They share no design and no page code, only the SDK.

```ts
import { createCommerce } from "xevnox";

const commerce = createCommerce({ apiUrl: "http://localhost:4000", publicKey: "pk_your_public_key" });
await commerce.cart.add("var_id_of_a_variant", 2);
const { total } = await commerce.cart.quote({ country: "PK" });
```

> [!IMPORTANT]
> Development preview, version 0.2. Status: DEVELOPMENT READY, **not ready for production**. No shop has used it with real customers, and no payment or email provider was tried with a real account. Nobody from outside has reviewed the security. What is open is written down in [Release readiness](project/RELEASE_READINESS.md) and [Known limitations](project/KNOWN_LIMITATIONS.md).

## Where to start

| You want to | Read |
| --- | --- |
| Look at it first | [Try the demo](#try-the-demo), below |
| Understand the idea | [Concepts](docs/guide/concepts.md) |
| Build a shop, step by step | [Tutorial: a shop from an empty page](docs/guide/tutorial.md) |
| Have a finished shop to change | [A new shop in one command](docs/guide/new-shop.md) |
| Run a shop without programming | [Handbook for shop owners](docs/handbook/README.md), [in Roman Urdu](docs/handbook/roman-urdu.md) |
| Put it on the internet | [Going live](docs/operate/going-live.md) |
| Look something up | [All documentation](docs/README.md), [SDK](docs/reference/sdk.md), [HTTP API](API_DOCUMENTATION.md) |
| Let an AI assistant build | Give it [llms.txt](packages/commerce/llms.txt). [Why, and how](docs/guide/ai-assistants.md) |

## Install

```sh
npx xevnox create my-store     # a new shop with its server
npm install xevnox             # into a project you have
```

One package with the server, the dashboard, the SDK, React, Next.js and the payment plugins. See [Installation](docs/guide/install.md).

## What is in it

| | |
| --- | --- |
| **Catalogue** | Variants, a tree of categories, collections, search, reviews, files for sale, stock in several places |
| **Checkout** | Guests and accounts, shipping zones, regional taxes, coupons, automatic promotions |
| **Payment** | Cash on delivery, bank transfer, gift cards. Stripe, JazzCash and Easypaisa as plugins. Several of them for one order |
| **After the sale** | Tracking, invoices, returns, refunds, emails |
| **Dashboard** | Roles, two-step sign-in, 15 reports, an activity log that nobody can edit |
| **For developers** | React hooks, Next.js package, admin SDK, webhooks, plugins, OpenAPI |

What can go wrong in a shop is where most of the work went: two people buying the last item, a customer who closes the page while paying, a message that arrives five times, a server that stops in the middle of a refund. Each has a test. [How it works](ARCHITECTURE.md), [how it is tested](TESTING.md).

## Try the demo

You need Node.js 22, pnpm 10 and PostgreSQL 16. No PostgreSQL? `docker compose -f docker-compose.dev.yml up -d` starts one, with the user and password `xev`.

```sh
git clone https://github.com/aazmeer-official/xevnox-commerce.git
cd xevnox-commerce
pnpm install
createdb xevnox_demo
DEMO_DATABASE_URL=postgres://user:password@127.0.0.1:5432/xevnox_demo pnpm demo:setup
pnpm demo
```

| Address | What |
| --- | --- |
| http://localhost:3000, 3001, 3002 | The three shops |
| http://localhost:4000/admin | The dashboard. `demo:setup` prints the logins |
| http://localhost:8025 | Every email the shops send |

Payments in the demo are simulated. No money is ever charged.

## In this repository

| Path | Contents |
| --- | --- |
| `packages/xevnox` | All of the packages below in one, made when they are built |
| `packages/server` | API, dashboard, worker, migrations, the `xevnox` command |
| `packages/commerce` | SDK, with `/admin`, `/platform` and `/webhooks` |
| `packages/commerce-react`, `-next` | Framework packages |
| `packages/commerce-stripe`, `-jazzcash`, `-easypaisa`, `-smtp` | Payment and email plugins |
| `packages/create-xevnox-app` | Makes new projects, with its templates |
| `examples` | The three shops, an example plugin, a short script |
| `docs` | Guides, reference, handbook and the website |
| `deploy` | Caddy, backup, restore, copies elsewhere |
| `tests/e2e`, `scripts`, `benchmark` | Browser tests, tools, a task for AI assistants |
| `project` | State, decisions, limits, open points and [history](project/history/README.md) |

| Command | Does |
| --- | --- |
| `pnpm dev` | Builds, brings the database up to date, and starts the server with simulated payments |
| `pnpm docs:dev` | The documentation as a website with search, on http://localhost:3100 |
| `pnpm test` | Unit and integration tests. **Empties** the database in `TEST_DATABASE_URL` (default `xevnox_test` on this machine) |
| `pnpm test:e2e` | Sets up the demo, builds the shops, runs the browser tests |
| `pnpm check` | Lint, types, documentation, package contents, secrets |

## Is it the right one for you?

| You | Use |
| --- | --- |
| Sell to real customers today and cannot risk anything | [Medusa](https://github.com/medusajs/medusa), [Vendure](https://github.com/vendurehq/vendure) or [Saleor](https://github.com/saleor/saleor). They have years of use behind them, and this has not |
| Want a shop without programming | A hosted service, or WooCommerce |
| Build a shop of your own design, where people pay cash at the door | This one. Try it, and say what is missing |
| Learn how orders, stock and payments stay correct | This one. Start with [How it works](ARCHITECTURE.md) |

## Help, and helping

Something unclear or broken? [Write an issue](https://github.com/aazmeer-official/xevnox-commerce/issues/new/choose). A security problem? Not there, please: [SECURITY.md](SECURITY.md). Want to change the code? [CONTRIBUTING.md](CONTRIBUTING.md).

[MIT licence](https://github.com/aazmeer-official/xevnox-commerce/blob/main/LICENSE). Tax rates are whatever you enter. Nothing here is tax or legal advice.

Useful to you, or something to watch? A star helps others to find it.
