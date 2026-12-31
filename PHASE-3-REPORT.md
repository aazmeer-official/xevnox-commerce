# Phase 3 report

Date: 1 January 2027. The contract has 225 checkboxes in groups A to K. **223 are complete, 1 is partial, 1 is not done.**

## A. Completed

| Group | Complete | Where |
| --- | --- | --- |
| A. React SDK | 25 of 25 | `packages/commerce-react`, example in `examples/react-store` |
| B. Next.js | 14 of 14 | `packages/commerce-next`, example in `examples/nextjs-store` |
| C. Storefronts | 30 of 30 | Taana (Next.js, 12), Kilohertz (React, 10), Nukkar (plain JavaScript, 8) |
| D. Documentation site | 26 of 26 | `docs` |
| E. Analytics | 12 of 12 | `packages/server/src/analytics.ts`, dashboard Overview |
| F. Outgoing webhooks | 23 of 23 | `packages/server/src/events.ts`, dashboard Webhooks, `@xevnox/commerce/webhooks` |
| G. Plugins | 14 of 14 | `packages/server/src/plugins.ts`, `examples/plugins/local-courier.mjs` |
| H. Commerce features | 28 of 29 | See C for the missing one |
| I. Security | 18 of 18 | `packages/server/test/hardening.test.ts` |
| J. Tests | 16 of 16, and all 5 browser journeys | `packages/*/test`, `tests/e2e` |
| K. Release preparation | 17 of 18 | See B for the partial one |

Choices the contract left open:

- "Collections or tags": tags. Categories already existed.
- "Plugin discovery": plugins are listed in `xevnox.config.mjs` and shown on the Settings page. Nothing is loaded that you did not list.
- Storefront 3 is a general store. There is no download delivery for digital goods.
- Cart recovery: customers find their cart on any device, and staff see abandoned carts. No reminder email is sent, because that needs consent.

### Bugs found in the earlier phases and fixed

All have a regression test except number 11, which is checked by listing the packed files by hand.

1. A late or repeated Stripe message could move a refund backwards, from succeeded to pending.
2. A refund message that arrived before our own API answer was lost.
3. Cancelling a paid order put the stock back on sale without refunding the customer.
4. If a database rollback failed, it replaced the original error, and the broken connection was reused.
5. Mock payments were blocked only when `NODE_ENV` was exactly `production`. Forgetting to set it left them on. They now need `development` or `test`.
6. The dashboard's net revenue subtracted refunds of payments that never became orders.
7. Emails were sent while a database transaction was open.
8. Order numbers were shared by all stores, so a store could see how busy the others were.
9. Yen and other currencies without decimals were shown divided by 100.
10. Sign-in limits were counted per process, so more servers meant more attempts.
11. Files of deleted modules stayed in `dist` and would have been published.

The final check also caught a bug in the new code: a customer signing in on two devices in the same moment could end up with two carts. The sign-in now locks the customer first. The test for it was repeated 60 times.

### The `settle()` question

It is needed and stays in the payment service, not in the provider adapter. It is renamed to `reconcile()`, because *settlement* means the bank paying out the merchant, which it does not do. The full reasoning is in `docs/architecture/payment-reconciliation.md`.

## B. Partial

**Docker setup (K).** The Dockerfile, Compose file and instructions are written. The image itself was not built, because Docker Hub was not reachable from the build environment. Instead, every command in the Dockerfile was run in a clean folder: install, build, production-only copy, migrate, create a store, serve in production mode, stop. The Compose file parses.

## C. Not done

**Gift cards (H).** The contract asked for them "if architecture permits". An order has exactly one payment, and the tables, refunds and analytics rely on that. A gift card that covers part of an order needs a second payment on the same order, and rules for which one a refund goes back to. Adding it without that would put refund correctness at risk. It needs a payment-lines table first.

## D. Files

173 files added, 44 changed, 1 removed (`admin-auth.ts`, replaced by `staff.ts`).

- New packages: `commerce-react`, `commerce-next`
- New server modules: `events`, `plugins`, `shipping`, `storage`, `analytics`, `staff`, `worker`, `limits`, `money`, `routes`, `storefront-routes`, `admin-routes`
- Rewritten: `payments`, `orders`, `checkout`, `cart`, `catalog`, `customers`, the dashboard. `app.ts` was split because every admin route needed a permission check.
- Database: `migrations/003_phase3.sql`. Tested on a database with phase 2 data.
- Also new: `examples/*`, `docs`, `tests/e2e`, `scripts`, CI and release workflows

## E. Verification

All of this was run, last in a fresh folder unpacked from the delivered archive.

| Check | Result |
| --- | --- |
| Build, 5 packages | pass |
| Type check | pass |
| Unit and integration tests, real PostgreSQL | 102 of 102 pass |
| Playwright, Chromium | 6 of 6 pass |
| Storefront builds | 3 of 3 pass |
| Documentation build | pass |
| Documentation examples type-check | 68 of 68 |
| Documented API routes match the code | 82 of 82 |
| Lint and format | pass |
| Packages installed from tarballs into an empty project | pass |
| Browser bundles contain no secrets | pass |
| Server helpers in a client component stop the Next.js build | pass |
| `pnpm audit --prod` | no known vulnerabilities |

Not verified:

- Stripe against a real account. Tests use Stripe's own library with a stand-in for its network API.
- Resend against a real account.
- The Docker image build.
- The GitHub Actions workflows. They have not run on GitHub.
- Browsers other than Chromium, and behaviour under heavy load.

## F. Before production

1. Run the whole purchase and refund flow with Stripe test keys.
2. Send real emails through Resend from your own domain.
3. Build and start the Docker image.
4. Push to GitHub and get the CI workflow green.
5. Have someone other than the author review payments, sign-in and permissions.
6. Load test with your expected traffic, and practise restoring a backup.
7. Own the `@xevnox` name on npm before publishing.
8. Decide on the licence. MIT is set, which lets anyone use the code commercially.

Later features: gift cards, partial shipments, several stock locations, regional tax and tax on shipping, HTML emails, SMTP, digital downloads.

## G. Commands

```sh
# Install
pnpm install
createdb xevnox && createdb xevnox_test && createdb xevnox_demo

# Demo: API, dashboard and three storefronts. Prints the logins.
DEMO_DATABASE_URL=postgres://user:password@127.0.0.1:5432/xevnox_demo pnpm demo:setup
pnpm demo

# Your own store
cp .env.example .env          # set DATABASE_URL
pnpm build && pnpm db:migrate && pnpm db:seed
ADMIN_PASSWORD='at least 12 characters' node packages/server/dist/cli.js create-admin you@example.com
pnpm start

# Test. The first command wipes the test database.
TEST_DATABASE_URL=postgres://user:password@127.0.0.1:5432/xevnox_test pnpm test
pnpm exec playwright install chromium
DEMO_DATABASE_URL=postgres://user:password@127.0.0.1:5432/xevnox_demo pnpm test:e2e
pnpm check                    # after test:e2e or demo:setup and build:examples

# Build
pnpm build && pnpm build:examples && pnpm docs:build
pnpm docs:dev                 # documentation on http://localhost:3100
```
