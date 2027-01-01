# XEVNOX Commerce

[![CI](https://github.com/aazmeer-official/xevnox-commerce/actions/workflows/ci.yml/badge.svg)](https://github.com/aazmeer-official/xevnox-commerce/actions/workflows/ci.yml)

A headless commerce backend and TypeScript SDK. You build the shop; the server owns prices, stock, payments and orders.

```ts
import { createCommerce } from "@xevnox/commerce";

const commerce = createCommerce({ apiUrl: "http://localhost:4000", publicKey: "pk_your_public_key" });
await commerce.cart.add("var_id_of_a_variant", 2);
const { total } = await commerce.cart.quote({ country: "PK" });
```

Version 0.2. Not on npm yet, and not yet used in production. No payment or email provider was tried with a real account; [what is open](FINAL_PROJECT_SCOPE.md#what-is-not-finished) is written down.

## Start a shop

```sh
npx create-xevnox-app my-store
```

makes a shop in Next.js, React or TypeScript together with its server. **The packages are not on npm yet**, so until then see [how to run it from this repository](docs/guide/new-shop.md#not-on-npm-yet).

Working with an AI assistant? Let it read [llms.txt](packages/commerce/llms.txt) first. [Why, and how](docs/guide/ai-assistants.md).

## Try the demo

Needs Node.js 22, pnpm 10 and PostgreSQL 16. No PostgreSQL? `docker compose -f docker-compose.dev.yml up -d` starts one, with the user and password `xev`.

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
| http://localhost:3000 | Taana, a clothing store in Next.js |
| http://localhost:3001 | Kilohertz, an electronics store in React |
| http://localhost:3002 | Nukkar, a general store in plain JavaScript |
| http://localhost:4000/admin | Admin dashboard. `demo:setup` prints the logins |
| http://localhost:8025 | Every email the stores send |

Payments in the demo are simulated. No money is ever charged.

Your own shop: [Environment setup](ENVIRONMENT_SETUP.md#your-own-shop). With containers: [Docker](DOCKER.md).

## What is in it

Catalogue with variants, collections, search and reviews. Guest and customer carts. Checkout with zones, regional taxes, coupons and promotions. Cash on delivery, bank transfer, Stripe, JazzCash, Easypaisa and gift cards, several of them for one order. Refunds, returns, tracking, invoices, files for sale. Stock in several places. A dashboard with roles, reports and an activity log. Webhooks, plugins, emails.

## Documentation

`pnpm docs:dev` opens all of it as a website on http://localhost:3100.

| To | Read |
| --- | --- |
| Start | [A new shop](docs/guide/new-shop.md), [Environment setup](ENVIRONMENT_SETUP.md), [Quick start](docs/guide/quick-start.md) |
| Build a shop | [Products](docs/storefront/products.md), [Cart](docs/storefront/cart.md), [Checkout](docs/storefront/checkout.md), [React](docs/integrations/react.md), [Next.js](docs/integrations/nextjs.md), [HTTP API](API_DOCUMENTATION.md) |
| Understand the money | [Payments](PAYMENTS.md), [Payment security](PAYMENT_SECURITY.md), [Gift cards](GIFT_CARDS.md) |
| Run the store | [Dashboard](docs/admin/dashboard.md), [Admin SDK](docs/admin/sdk.md) |
| Extend it | [Webhooks](WEBHOOKS.md), [Plugins](docs/extend/plugins.md) |
| Go live | [Deployment](DEPLOYMENT.md), [Docker](DOCKER.md), [Database](DATABASE.md), [Security](SECURITY.md), [Troubleshooting](TROUBLESHOOTING.md) |
| Use an AI assistant | [Guide](docs/guide/ai-assistants.md), [llms.txt](packages/commerce/llms.txt), [openapi.json](packages/server/openapi.json), [Benchmark](BENCHMARK.md) |
| Run stores for others | [Hosted service](docs/operate/hosted.md), a foundation only |
| See where it stands | [Release readiness](project/RELEASE_READINESS.md), [Module status](project/MODULE_STATUS.md), [What only you can do](project/EXTERNAL_BLOCKERS.md), [Known limitations](project/KNOWN_LIMITATIONS.md) |
| Judge the project | [Remediation report](XEVNOX-REMEDIATION-REPORT.md), [Scope](FINAL_PROJECT_SCOPE.md), [Master checklist](MASTER_CHECKLIST.md), [Testing](TESTING.md), [Architecture](ARCHITECTURE.md), [CI and releases](CI_CD.md), [Release notes](RELEASE_NOTES.md) |

## Layout

| Path | Contents |
| --- | --- |
| `packages/server` | API, dashboard, worker, migrations, `xevnox` command |
| `packages/commerce` | SDK, with `/admin`, `/platform` and `/webhooks` |
| `packages/create-xevnox-app` | Makes new projects, with its templates |
| `packages/commerce-react`, `packages/commerce-next` | Framework packages |
| `packages/commerce-stripe`, `-jazzcash`, `-easypaisa`, `-smtp` | Payment and email plugins |
| `examples` | Three stores, an example plugin, a short script |
| `deploy` | Caddy, backup and restore |
| `project` | State, decisions, limits and open points |
| `benchmark` | One task for AI assistants, and the test for the result |
| `docs` | Guides and the website |
| `tests/e2e` | Browser tests |
| `scripts` | Demo, load test, container test, checks, release archive |

## Commands

| Command | Does |
| --- | --- |
| `pnpm dev` | Builds, brings the database up to date, and starts the server with simulated payments |
| `pnpm test` | Unit and integration tests. **Empties** the database in `TEST_DATABASE_URL` (default `xevnox_test` on this machine) |
| `pnpm test:e2e` | Sets up the demo, builds the stores, runs the browser tests |
| `pnpm check` | Lint, formatting, types, documentation, package contents, secrets |
| `pnpm ci:local` | Everything the CI does, in fresh clones |
| `pnpm run archive` | Packs the last commit into `XEVNOX-FINAL-PRODUCTION.zip` |

MIT licence. To work on the code, read [CONTRIBUTING.md](CONTRIBUTING.md). Tax rates are whatever you enter; nothing here is tax or legal advice.
