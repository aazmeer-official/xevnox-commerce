# XEVNOX Commerce

A headless commerce backend and TypeScript SDK. You build the storefront; the server owns prices, stock, payments and orders.

Version 0.1. Not published to npm and not yet used in production.

## Try the demo

Needs Node.js 22, pnpm 10 and PostgreSQL 16.

```sh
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

Payments in the demo are simulated. No money is ever charged.

## Your own store

```sh
cp .env.example .env    # then set DATABASE_URL
pnpm build
pnpm db:migrate
pnpm db:seed            # prints a public and a secret key once
ADMIN_PASSWORD='at least 12 characters' node packages/server/dist/cli.js create-admin you@example.com
pnpm start
```

```ts
import { createCommerce } from "@xevnox/commerce";

const commerce = createCommerce({ apiUrl: "http://localhost:4000", publicKey: "pk_your_public_key" });
await commerce.cart.add("var_id_of_a_variant", 2);
```

## Documentation

`pnpm docs:dev` opens the documentation site on http://localhost:3100. Its source is in [docs](docs/guide/introduction.md).

## Layout

| Path | Contents |
| --- | --- |
| `packages/server` | API, dashboard, worker, migrations, `xevnox` command |
| `packages/commerce` | SDK, with `/admin` and `/webhooks` |
| `packages/commerce-react`, `packages/commerce-next` | Framework packages |
| `packages/commerce-stripe` | Stripe plugin |
| `examples` | Three storefronts, an example plugin, a short script |
| `docs` | Documentation site |
| `tests/e2e` | Browser tests |

## Commands

| Command | Does |
| --- | --- |
| `pnpm test` | Unit and integration tests. **Wipes** the database in `TEST_DATABASE_URL` (default `xevnox_test` on localhost) |
| `pnpm test:e2e` | Sets up the demo, builds the storefronts, runs the browser tests |
| `pnpm check` | Lint, formatting, types, documentation examples, package contents, browser bundles |
| `pnpm docs:build` | Builds the documentation |

## Known gaps

Gift cards, several stock locations, partial shipments, tax on shipping, regional tax rates, HTML emails, SMTP, digital downloads. Stripe and Resend have not been tried against live accounts. There has been no independent security audit. Tax rates are whatever you enter; this is not tax advice.

See [CONTRIBUTING.md](CONTRIBUTING.md) to work on the code and [RELEASING.md](RELEASING.md) to publish.
