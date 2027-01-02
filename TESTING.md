# Testing

| Command | Does | Needs |
| --- | --- | --- |
| `pnpm test` | Unit and integration tests | PostgreSQL. **Empties** the database in `TEST_DATABASE_URL`, by default `xevnox_test` on this machine |
| `pnpm test:unit` | Only those without a database | `pnpm build` before it |
| `pnpm test:integration` | The rest | The same, and `STRIPE_MOCK` for the four Stripe contract tests |
| `pnpm test:e2e` | Sets up the demo, builds the three shops, runs every journey in Chromium | A database whose name contains `demo` |
| `pnpm check` | Lint, types, examples and facts in the documentation, package contents, browser boundaries, secrets | Nothing |
| `node scripts/check-tests.mjs` | Removes protections from the code one by one and checks that a test notices | PostgreSQL |
| `node scripts/load-test.mjs` | Performance, and 400 buyers for 100 pieces | A database whose name contains `load` |
| `node scripts/docker-smoke.mjs --https` | The containers as a whole | Docker |
| `node scripts/check-starters.mjs`, also with `--one` | Makes, builds and uses a project from each template. With `--one` from the package `xevnox` alone, with `--npm` from the one on npm | PostgreSQL, the ports 3000 and 4000 |
| `pnpm ci:local` | Everything the CI does, in fresh clones | All of the above |

## Results

Measured on 2 January 2027, Node.js 22.24, PostgreSQL 16.16, two processors, Linux.

| Check | Result |
| --- | --- |
| Unit and integration tests, 26 files | 447 of 447 passed |
| Browser journeys with production builds of the shops | 23 of 23 passed in Chromium, and on GitHub also in Firefox and in WebKit, the engine of Safari |
| Protections removed on purpose | 88 of 88 noticed |
| A new project from each template, installed, built and used to buy something | 3 of 3 passed on Linux, and on GitHub also on Windows and macOS |
| Answers of the server compared with `openapi.json` in all tests | No difference left |
| Container test | 23 of 23 passed, on GitHub with the official base images, see [Docker](DOCKER.md#the-test) |
| The workflow on GitHub | All five jobs passed, see [Test results](project/TEST_RESULTS.md). The [first run](CI_CD.md#status) had failed in three |
| Known vulnerabilities | None |
| Archive unpacked in an empty folder, installed, built and tested | Passed |

## What is tested where

| File in `packages/server/test` | About |
| --- | --- |
| `unit.test.ts` | Prices, discounts, taxes, allowed state changes |
| `integration.test.ts` | A whole purchase through the SDK, overselling, duplicate webhooks, isolation of stores |
| `cash.test.ts` | Cash on delivery: limits, collecting, refused parcels, the numbers |
| `payments.test.ts` | Webhooks, recovery, refunds, bank transfers, reconciliation |
| `audit.test.ts` | The findings of the second review: starting one payment many times at once, files and orders of others, lost and incomplete answers |
| `staff-mfa.test.ts` | Two-step sign-in, recovery codes, confirming sensitive changes, a lost phone |
| `backup.test.ts` | The backup scripts with real encryption, trial restores, changed files, backups that stop |
| `crash.test.ts` | Real server processes that are killed at the worst moment |
| `categories-keys.test.ts` | Trees of categories, keys with few rights and an end |
| `staff-reset.test.ts` | Forgotten passwords of staff, the list of emails |
| `platform.test.ts` | Accounts, plans, limits, months, invoices, suspension |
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
| Two-step sign-in: set up, sign in with a code, confirm a change, lose the phone | `admin.spec.ts` |
| Staff: sign in, do permitted work, be refused the rest, also by direct API requests | `admin.spec.ts` |
| Payment: start, callback, order, duplicate, reconciliation, refund, reconciliation | `payments.test.ts` |
| Card payment in every shop: a declined card, a visit to the success page that proves nothing, a good card. With stand-ins for Stripe | `card.spec.ts` |
| The three shops, each in its own way | `stores.spec.ts` |
| Hosted service: a plan, an account, a store, a suspension, an invoice | `platform.spec.ts` |
| Staff: a forgotten password, with the real email | `admin.spec.ts` |

Several at once, each in a test: five identical webhooks, different events about one payment, refunds, gift cards, the last pieces in stock, double clicks on checkout, coupon limits, sign-ins on two devices, two servers running the same jobs.

QR codes, kitchens and WebSockets do not exist in this project, so there is nothing to test.

## Performance

One small machine for everything: two processors (Intel Xeon, 2.3 GHz), 8 GB. The server, PostgreSQL **and the load itself** shared it, so a real installation has more room. The shop had 10,000 customers, 5,000 products, 50,000 orders and 20,000 reviews. Each row ran for 12 seconds without pauses. Times are in milliseconds: half of the requests were faster than p50, 95% faster than p95.

| What | At once | Per second | p50 | p95 | p99 |
| --- | --: | --: | --: | --: | --: |
| Product list | 50 | 885 | 55 | 74 | 85 |
| Category, cheapest first | 50 | 674 | 73 | 90 | 100 |
| Search | 50 | 927 | 54 | 69 | 78 |
| Product page | 50 | 2,368 | 21 | 28 | 35 |
| Reviews of a product | 50 | 2,303 | 21 | 30 | 35 |
| Whole purchase, 7 requests | 10 | 48 | 206 | 248 | 316 |
| Whole purchase, 7 requests | 50 | 54 | 919 | 1,009 | 1,031 |
| Whole purchase, 7 requests | 100 | 50 | 1,863 | 2,547 | 2,636 |
| Whole purchase, 7 requests | 200 | 51 | 3,883 | 4,107 | 4,168 |
| Sign in | 10 | 7.6 | 1,309 | 1,362 | 1,383 |
| Staff: orders, newest first | 5 | 411 | 12 | 21 | 26 |
| Staff: search an order by email | 5 | 184 | 26 | 47 | 55 |
| Staff: customers | 5 | 1,276 | 4 | 7 | 12 |
| Staff: numbers of 30 days | 5 | 9 | 518 | 647 | 783 |
| Staff: numbers of a year | 2 | 5 | 394 | 467 | 519 |
| CSV of all 50,000 orders | 1 | 2 | 588 | 619 | 619 |

**Purchases** stop at 50 to 58 per second in five runs, whether 50 or 200 people buy. Orders of one store take their number one after the other, and the two processors are busy. More buyers wait longer; nothing breaks. The rule that one cart cannot become two orders costs a part of it: measured in turns on this machine, the version before that rule was 3 to 11% faster.

**Measured again after the work on the ecosystem:** product list 873, search 987, product page 2,510 per second; whole purchases 49, 54, 56 and 58 per second with 10, 50, 100 and 200 buyers. That is the same as before, give or take. **Lists of a category became slower: 533 instead of 674 per second**, because the categories below are looked up first. The first version of that made 419 and was improved. 400 buyers for 100 pieces: 100 orders, 300 refusals, and everything consistent after 6,657 orders.

**Signing in** is slow on purpose, because passwords are hashed with an expensive function. It uses one processor here, so a flood of sign-ins cannot stop the shop: while 60 people signed in at the same moment, product pages still took 6 ms (p50) and 12 ms (p99), and the last of the 60 waited 15 seconds.

**Everything mixed**, 40 people for the same time: 188 requests and 26 purchases per second, half of all requests under 8 ms.

**Memory**: 83 MB after the start, 328 MB at most under load, and no growth in 13 samples. **Processor**: about half of one for the server and 1.2 for PostgreSQL during purchases.

### Registered is not the same as at once

There were 10,000 registered customers in the database. That says nothing about how many shop at the same moment. What counts is the table above: on this machine, 50 purchases per second with up to 200 people buying without a pause.

### Many buyers, few pieces

400 people bought the same item at the same moment, with 100 in stock. 100 got an order, 300 were told that it is sold out. Nothing was left, nothing stayed reserved. After 9,291 orders in this test, all 15 rules of `doctor` held.

### How many database connections

| Connections | Purchases per second, 50 buyers | p95 |
| --: | --: | --: |
| 2 | 45 | 1,417 |
| 5 | 51 | 1,148 |
| 10 | 48 | 1,312 |
| 20 | 44 | 1,381 |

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
| All 15 rules of that time of `doctor` | over 60 s | 0.05 s |

## Not tested

- Real accounts of Stripe, JazzCash, Easypaisa and Resend. See [Payments](PAYMENTS.md#providers).
- Safari on a real Mac or iPhone; only its engine was tried. All journeys ran on desktop size. Phone layouts were checked by measuring that no page scrolls sideways at 390 pixels.
- Screen readers.
- Load over hours or days, and more than one server under load.
- Anything by people other than the author.
