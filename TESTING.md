# Testing

| Command | Does | Needs |
| --- | --- | --- |
| `pnpm test` | Unit and integration tests | PostgreSQL. **Empties** the database in `TEST_DATABASE_URL`, by default `xevnox_test` on this machine |
| `pnpm test:unit` | Only those without a database | `pnpm build` before it |
| `pnpm test:integration` | The rest | The same, and `STRIPE_MOCK` for the three Stripe contract tests |
| `pnpm test:e2e` | Sets up the demo, builds the three shops, runs every journey in Chromium | A database whose name contains `demo` |
| `pnpm check` | Lint, types, examples and facts in the documentation, package contents, browser boundaries, secrets | `pnpm demo:setup && pnpm build:examples` once |
| `node scripts/check-tests.mjs` | Removes protections from the code one by one and checks that a test notices | PostgreSQL |
| `node scripts/load-test.mjs` | Performance, and 400 buyers for 100 pieces | A database whose name contains `load` |
| `node scripts/docker-smoke.mjs --https` | The containers as a whole | Docker |
| `pnpm ci:local` | Everything the CI does, in fresh clones | All of the above |

## Results

Measured on 1 January 2027, Node.js 22.24, PostgreSQL 16.16, two processors, Linux.

| Check | Result |
| --- | --- |
| Unit and integration tests, 18 files | 284 of 284 passed |
| Browser journeys with production builds of the shops | 16 of 16 passed |
| Protections removed on purpose | 32 of 32 noticed |
| Container test | 19 of 19 passed, with stand-in base images, see [Docker](DOCKER.md#the-test) |
| CI steps in fresh clones | All passed, except the download of the browser, which was already there |
| Known vulnerabilities | None |
| Archive unpacked in an empty folder, installed, built and tested | Passed |

## What is tested where

| File in `packages/server/test` | About |
| --- | --- |
| `unit.test.ts` | Prices, discounts, taxes, allowed state changes |
| `integration.test.ts` | A whole purchase through the SDK, overselling, duplicate webhooks, isolation of stores |
| `payments.test.ts` | Webhooks, recovery, refunds, bank transfers, reconciliation |
| `crash.test.ts` | Real server processes that are killed at the worst moment |
| `gift-cards.test.ts` | Ledger, several cards per order, many at once, refunds |
| `providers.test.ts` | JazzCash, Easypaisa, SMTP |
| `commerce.test.ts`, `features.test.ts` | Catalogue, cart, promotions, shipping, taxes, returns, reviews, files, locations, roles |
| `hardening.test.ts`, `security.test.ts` | Attacks, limits, permissions, other people's ids |
| `analytics-webhooks-plugins.test.ts`, `reports.test.ts` | Numbers, CSV, outgoing webhooks, plugins |
| `email-admin.test.ts`, `cli.test.ts`, `upgrade.test.ts` | Links in emails, the `xevnox` command, old databases |

`packages/commerce-react`, `commerce-next` and `commerce-stripe` have their own tests. The journeys are in `tests/e2e`:

| Journey | File |
| --- | --- |
| Customer: register, sign in, browse, cart, checkout, pay, track, review, return, refund | `customer.spec.ts` |
| Gift card: create, activate, spend a part, spend the rest, refuse expired, empty and blocked cards | `gift-cards.spec.ts` |
| Admin: products, stock, people, promotions, analytics, reports | `admin.spec.ts` |
| Staff: sign in, do permitted work, be refused the rest, also by direct API requests | `admin.spec.ts` |
| Payment: start, callback, order, duplicate, reconciliation, refund, reconciliation | `payments.test.ts` |
| Card payment in every shop: a declined card, a visit to the success page that proves nothing, a good card. With stand-ins for Stripe | `card.spec.ts` |
| The three shops, each in its own way | `stores.spec.ts` |

Several at once, each in a test: five identical webhooks, different events about one payment, refunds, gift cards, the last pieces in stock, double clicks on checkout, coupon limits, sign-ins on two devices, two servers running the same jobs.

QR codes, kitchens and WebSockets do not exist in this project, so there is nothing to test, see [Scope](FINAL_PROJECT_SCOPE.md).

## Performance

One small machine for everything: two processors (Intel Xeon, 2.3 GHz), 8 GB. The server, PostgreSQL **and the load itself** shared it, so a real installation has more room. The shop had 10,000 customers, 5,000 products, 50,000 orders and 20,000 reviews. Each row ran for 12 seconds without pauses. Times are in milliseconds: half of the requests were faster than p50, 95% faster than p95.

| What | At once | Per second | p50 | p95 | p99 |
| --- | --: | --: | --: | --: | --: |
| Product list | 50 | 913 | 54 | 69 | 77 |
| Category, cheapest first | 50 | 658 | 75 | 92 | 101 |
| Search | 50 | 934 | 54 | 69 | 78 |
| Product page | 50 | 2,514 | 20 | 26 | 34 |
| Reviews of a product | 50 | 2,537 | 19 | 25 | 32 |
| Whole purchase, 7 requests | 10 | 55 | 181 | 217 | 278 |
| Whole purchase, 7 requests | 50 | 60 | 835 | 885 | 903 |
| Whole purchase, 7 requests | 100 | 60 | 1,663 | 1,756 | 1,797 |
| Whole purchase, 7 requests | 200 | 59 | 3,322 | 3,446 | 3,498 |
| Sign in | 10 | 7.5 | 1,313 | 1,400 | 1,402 |
| Staff: orders, newest first | 5 | 432 | 11 | 20 | 26 |
| Staff: search an order by email | 5 | 343 | 14 | 26 | 33 |
| Staff: customers | 5 | 1,439 | 3 | 6 | 10 |
| Staff: numbers of 30 days | 5 | 9 | 520 | 700 | 722 |
| Staff: numbers of a year | 2 | 5 | 381 | 413 | 471 |
| CSV of all 50,000 orders | 1 | 2 | 529 | 560 | 560 |

**Purchases** stop at about 60 per second, whether 50 or 200 people buy. Orders of one store take their number one after the other, and the two processors are busy. More buyers wait longer; nothing breaks.

**Signing in** is slow on purpose, because passwords are hashed with an expensive function. It uses one processor here, so a flood of sign-ins cannot stop the shop: while 60 people signed in at the same moment, product pages still took 6 ms (p50) and 12 ms (p99).

**Everything mixed**, 40 people for the same time: 214 requests and 29 purchases per second, half of all requests under 6 ms.

**Memory**: 82 MB after the start, 303 MB under load, and no more in ten samples. **Processor**: about half of one for the server and 1.2 for PostgreSQL during purchases.

### Registered is not the same as at once

There were 10,000 registered customers in the database. That says nothing about how many shop at the same moment. What counts is the table above: on this machine, 60 purchases per second with up to 200 people buying without a pause.

### Many buyers, few pieces

400 people bought the same item at the same moment, with 100 in stock. 100 got an order, 300 were told that it is sold out. Nothing was left, nothing stayed reserved. After 8,191 orders in this test, all 15 rules of `doctor` held.

### How many database connections

| Connections | Purchases per second, 50 buyers | p95 |
| --: | --: | --: |
| 2 | 45 | 1,276 |
| 5 | 48 | 1,383 |
| 10 | 49 | 1,257 |
| 20 | 44 | 1,485 |

More connections do not help here. The default of 10 stays.

### Request limit

One visitor sent 2,000 requests in a second with a limit of 300 a minute: 300 were answered and 1,700 refused. 200 other visitors were all answered meanwhile.

### What the load test improved

The first run found queries that were fine with a few hundred orders and useless with 50,000. Migration `006_speed` and changes in the queries fixed them. Time of one request without other load:

| Query | Before | After |
| --- | --: | --: |
| Search | 173 to 205 ms | 4 ms |
| Category by price | 147 ms | 5 ms |
| Dashboard, 30 days | 4,436 ms, timeout under load | 158 ms |
| Report: orders | over 60 s | 0.46 s |
| Report: customers | over 60 s | 0.28 s |
| Report: inventory | 30 s | 0.42 s |
| Order search | 93 ms | 6 ms |
| A page deep in the order list | 1,059 ms | 20 ms |
| Payment search | 256 ms | 5 ms |
| All 15 rules of `doctor` | over 60 s | 0.05 s |

## Not tested

- Real accounts of Stripe, JazzCash, Easypaisa and Resend. See [Payments](PAYMENTS.md#providers).
- The workflow on GitHub, and the official base images of the containers.
- Firefox and Safari. All journeys ran in Chromium, on desktop size. Phone layouts were checked by measuring that no page scrolls sideways at 390 pixels.
- Screen readers.
- Load over hours or days, and more than one server under load.
- Anything by people other than the author.
