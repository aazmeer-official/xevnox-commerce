# Module status

The sixteen modules as they are on 2 January 2027. The words in capitals are explained in [the checklist](MASTER_IMPLEMENTATION_CHECKLIST.md), which has every single line. The tests are in [TEST_RESULTS.md](TEST_RESULTS.md).

| Module | Final status | Not done or only partly |
| --- | --- | --- |
| [A. Core commerce engine](#a-core-commerce-engine) | INTEGRATION TESTED | 2 |
| [B. Commerce operations](#b-commerce-operations) | INTEGRATION TESTED | 2 |
| [C. Sign-in and access](#c-sign-in-and-access) | INTEGRATION TESTED | 1 |
| [D. Payments](#d-payments) | INTEGRATION TESTED with stand-ins. Real providers BLOCKED | 4 |
| [E. Email](#e-email) | INTEGRATION TESTED. Real provider BLOCKED | nothing |
| [F. Webhooks](#f-webhooks) | INTEGRATION TESTED | nothing |
| [G. Dashboard and admin API](#g-dashboard-and-admin-api) | INTEGRATION TESTED | nothing |
| [H. SDK](#h-sdk) | INTEGRATION TESTED | nothing |
| [I. Shops and examples](#i-shops-and-examples) | LOCALLY TESTED, also on GitHub | nothing |
| [J. Plugins](#j-plugins) | INTEGRATION TESTED, without isolation | 3 |
| [K. Database](#k-database) | INTEGRATION TESTED | nothing |
| [L. Infrastructure](#l-infrastructure) | Containers EXTERNALLY VERIFIED on GitHub. Backups elsewhere INTEGRATION TESTED | nothing |
| [M. Packages](#m-packages) | LOCALLY TESTED. Publishing BLOCKED | nothing |
| [N. Project generator](#n-project-generator) | LOCALLY TESTED, also on GitHub | 1 |
| [O. For AI assistants](#o-for-ai-assistants) | LOCALLY TESTED | nothing |
| [P. Hosted service](#p-hosted-service) | PARTIALLY IMPLEMENTED: a tested foundation | 5 |

## A. Core commerce engine

| | |
| --- | --- |
| Existed before | Everything except categories, which were only a word on a product |
| Work now | Categories as a tree with texts and pictures, in the API, the SDK and the dashboard. Filters, reports and discounts include what is below |
| Defects found | None in this part |
| Missing or partly | Tag management (Tags are words on a product. There is no page to rename one everywhere)<br>Cart recovery (Abandoned carts are listed for staff, and a signed-in customer finds the cart on every device. No reminder email is sent) |
| Tests | `admin.spec.ts`, `categories-keys.test.ts`, `commerce.test.ts`, `crash.test.ts`, `customer.spec.ts`, `features.test.ts`, `integration.test.ts`, `payments.test.ts`. All passed |
| Security | Ids of other stores tried on every route |
| Documentation | `docs/storefront/products.md`, `docs/storefront/categories.md`, `docs/storefront/cart.md`, `docs/storefront/checkout.md` |
| Blocked by | None |
| **Status** | **INTEGRATION TESTED** |

## B. Commerce operations

| | |
| --- | --- |
| Existed before | Everything |
| Work now | Discounts for a category count for those below it |
| Defects found | Customers could read the refund that is suggested to staff. Corrected |
| Missing or partly | Customer restrictions (A number of uses per customer. Not "only for these customers")<br>Webhook-based updates where supported (Every change is sent out as a webhook. A carrier reports in through the admin API with a limited key; there is no ready adapter for a carrier) |
| Tests | `analytics-webhooks-plugins.test.ts`, `audit.test.ts`, `commerce.test.ts`, `crash.test.ts`, `customer.spec.ts`, `features.test.ts`, `gift-cards.spec.ts`, `gift-cards.test.ts`, `payments.test.ts`, `reports.test.ts`, `security.test.ts`, `unit.test.ts`. All passed |
| Security | Amounts are decided on the server |
| Documentation | `docs/admin/discounts.md`, `docs/admin/shipping.md`, `docs/admin/taxes.md`, `GIFT_CARDS.md` |
| Blocked by | None |
| **Status** | **INTEGRATION TESTED** |

## C. Sign-in and access

| | |
| --- | --- |
| Existed before | Everything except a password reset for staff and limits for keys |
| Work now | Both, and when a key was last used |
| Defects found | Every secret key could do everything for ever. Corrected |
| Missing or partly | No plaintext secret storage (Keys, passwords, sessions and codes are hashes. The secrets of webhooks and authenticator apps are readable in the database, because the server has to compute with them) |
| Tests | `admin.spec.ts`, `categories-keys.test.ts`, `customer.spec.ts`, `email-admin.test.ts`, `features.test.ts`, `hardening.test.ts`, `security.test.ts`, `staff-mfa.test.ts`, `staff-reset.test.ts`. All passed |
| Security | Every route tried with every role |
| Documentation | `docs/admin/dashboard.md`, `SECURITY.md` |
| Blocked by | An independent review |
| **Status** | **INTEGRATION TESTED** |

## D. Payments

| | |
| --- | --- |
| Existed before | Core, simulated payments, Stripe, JazzCash, Easypaisa, bank transfer |
| Work now | Cash on delivery |
| Defects found | None new; the earlier ones are in `SECURITY.md` |
| Missing or partly | PayPal (Deferred: a plugin like the one for Stripe. Not started without an account to try it with)<br>Subscription payments (Deferred: recurring charges need an agreement with a provider first. Plans and invoices of a hosted service exist, see P4)<br>Provider sandbox testing (Needs sandbox accounts, see EXTERNAL_BLOCKERS.md)<br>Real-account integration verification (Needs merchant accounts, see EXTERNAL_BLOCKERS.md) |
| Tests | `cash.test.ts`, `cash.spec.ts`, `audit.test.ts`, `contract.test.ts`, `crash.test.ts`, `payments.test.ts`, `providers.test.ts`. All passed |
| Security | Signatures, amounts, repeats and races tested with stand-ins |
| Documentation | `PAYMENTS.md`, `PAYMENT_SECURITY.md` |
| Blocked by | **Merchant accounts**, for cards and wallets. No real payment was ever made. Cash on delivery and bank transfer need none |
| **Status** | **INTEGRATION TESTED with stand-ins. Real providers BLOCKED** |

## E. Email

| | |
| --- | --- |
| Existed before | Everything except a way to see what became of an email |
| Work now | A page for that, and the email for a staff password |
| Defects found | None |
| Missing or partly | Nothing of the list |
| Tests | `analytics-webhooks-plugins.test.ts`, `customer.spec.ts`, `email-admin.test.ts`, `features.test.ts`, `providers.test.ts`, `staff-reset.test.ts`. All passed |
| Security | The text is deleted after sending |
| Documentation | `docs/admin/emails.md` |
| Blocked by | An account at Resend or a mail provider |
| **Status** | **INTEGRATION TESTED. Real provider BLOCKED** |

## F. Webhooks

| | |
| --- | --- |
| Existed before | Everything |
| Work now | Nothing new |
| Defects found | A receiver that could not be reached was sometimes counted as reached. Corrected after the first run on GitHub |
| Missing or partly | Nothing of the list |
| Tests | `admin.spec.ts`, `analytics-webhooks-plugins.test.ts`, `security.test.ts`. All passed |
| Security | Only public addresses, signatures, rights per event |
| Documentation | `WEBHOOKS.md` |
| Blocked by | None |
| **Status** | **INTEGRATION TESTED** |

## G. Dashboard and admin API

| | |
| --- | --- |
| Existed before | Everything except categories and emails |
| Work now | Pages for both, rights and end of keys, forgotten password |
| Defects found | None |
| Missing or partly | Nothing of the list |
| Tests | `admin.spec.ts`, `hardening.test.ts`. All passed |
| Security | Server checks each right; the pages only hide what would be refused |
| Documentation | `docs/admin/dashboard.md` |
| Blocked by | None |
| **Status** | **INTEGRATION TESTED** |

## H. SDK

| | |
| --- | --- |
| Existed before | SDK, React and Next.js packages |
| Work now | A client for the hosted service. All types compared with real answers |
| Defects found | Five wrong or missing types. React lost the second of two quick changes. All corrected |
| Missing or partly | Nothing of the list |
| Tests | `check-boundaries.mjs`, `check-packages.mjs`, `check-starters.mjs`, `commerce.test.ts`, `hooks.test.tsx`, `integration.test.ts`, `next.test.ts`, `stores.spec.ts`. All passed |
| Security | Secret keys refused in browsers |
| Documentation | `docs/guide/quick-start.md`, `docs/integrations/react.md`, `docs/integrations/nextjs.md` |
| Blocked by | Nobody outside has used it |
| **Status** | **INTEGRATION TESTED** |

## I. Shops and examples

| | |
| --- | --- |
| Existed before | Three example shops |
| Work now | Three more, smaller, as templates |
| Defects found | None |
| Missing or partly | Nothing of the list |
| Tests | `card.spec.ts`, `check-starters.mjs`, `customer.spec.ts`, `stores.spec.ts`. All passed |
| Security | Secrets searched in the browser files |
| Documentation | `docs/guide/new-shop.md` |
| Blocked by | Safari on a real device, screen readers |
| **Status** | **LOCALLY TESTED, also on GitHub** |

## J. Plugins

| | |
| --- | --- |
| Existed before | Plugins with permissions, seven kinds of extension |
| Work now | Nothing new |
| Defects found | None |
| Missing or partly | Plugin isolation (Permissions, time limits and caught errors. Plugins run in the process of the server, so a hostile one could do anything)<br>Version compatibility (A plugin names its own version. It cannot say which server it needs, except through npm)<br>Security boundaries (See plugin isolation) |
| Tests | `analytics-webhooks-plugins.test.ts`. All passed |
| Security | A plugin is trusted code, see `SECURITY.md` |
| Documentation | `docs/extend/plugins.md` |
| Blocked by | None |
| **Status** | **INTEGRATION TESTED, without isolation** |

## K. Database

| | |
| --- | --- |
| Existed before | 56 tables, 10 migrations |
| Work now | 3 migrations with 7 tables, tried on a database with old data |
| Defects found | None |
| Missing or partly | Nothing of the list |
| Tests | `audit.test.ts`, `integration.test.ts`, `upgrade.test.ts`. All passed |
| Security | Foreign keys carry the store |
| Documentation | `DATABASE.md` |
| Blocked by | None |
| **Status** | **INTEGRATION TESTED** |

## L. Infrastructure

| | |
| --- | --- |
| Existed before | Containers, encrypted backups, health, metrics |
| Work now | Tried with the official images on GitHub |
| Defects found | Backups made with tools of another version could not be restored. Now refused |
| Missing or partly | Nothing of the list. Copies elsewhere were tried with an S3 service on the same machine |
| Tests | `backup.test.ts`, `cli.test.ts`, `crash.test.ts`, `docker-smoke.mjs`, `features.test.ts`. All passed |
| Security | Ordinary user, read-only file system |
| Documentation | `DOCKER.md`, `DEPLOYMENT.md` |
| Blocked by | A storage account and a server of your own |
| **Status** | **Containers EXTERNALLY VERIFIED on GitHub. Backups elsewhere INTEGRATION TESTED** |

## M. Packages

| | |
| --- | --- |
| Existed before | Eight packages |
| Work now | The generator as the ninth. All installed from files in an empty folder |
| Defects found | None |
| Missing or partly | Nothing of the list |
| Tests | `check-packages.mjs`, `check-starters.mjs`. All passed |
| Security | Contents checked before publishing |
| Documentation | Each has a `README.md` |
| Blocked by | **Your decision to publish** |
| **Status** | **LOCALLY TESTED. Publishing BLOCKED** |

## N. Project generator

| | |
| --- | --- |
| Existed before | Nothing |
| Work now | The generator and three templates |
| Defects found | None left: each template is installed, built and used to buy something on every change |
| Missing or partly | Validate the generated project (The program reports a failed installation, and `doctor` and `build` check the rest. It does not build the project by itself, because that needs the database first) |
| Tests | `check-starters.mjs`, `create.test.ts`. All passed |
| Security | Secrets only in the folder of the server |
| Documentation | `docs/guide/new-shop.md` |
| Blocked by | The short command needs npm |
| **Status** | **LOCALLY TESTED, also on GitHub** |

## O. For AI assistants

| | |
| --- | --- |
| Existed before | Guides for people |
| Work now | `openapi.json`, `llms.txt`, `llms-full.txt`, a guide, a benchmark with four runs |
| Defects found | The first run found a defect and many gaps in the guides. Corrected |
| Missing or partly | Nothing of the list |
| Tests | `acceptance.mjs`, `check-docs.mjs`, `helpers.ts`. All passed |
| Security | Nothing secret in them |
| Documentation | `docs/guide/ai-assistants.md`, `BENCHMARK.md` |
| Blocked by | None |
| **Status** | **LOCALLY TESTED** |

## P. Hosted service

| | |
| --- | --- |
| Existed before | Separate stores, requests per day |
| Work now | Accounts, plans, limits, invoices, a page for the operator |
| Defects found | Plan prices were a hundredth of what they should be, for a few minutes. Found by a test, corrected |
| Missing or partly | Store lifecycle (Created, suspended, brought back. Deleting a store for good is not offered)<br>Tenant-aware storage (Uploads are counted per store and sold files checked per store. All lie in one folder or bucket, and pictures of products are public)<br>Resource management (Limits of a plan. No limits on computing time per store)<br>Billing architecture (Invoices, due dates and suspension. Collecting money is BLOCKED by a merchant account with recurring payments)<br>Platform admin (One token for all operators. No personal logins and no second step) |
| Tests | `platform.spec.ts`, `platform.test.ts`, `security.test.ts`. All passed |
| Security | No customer data, one long token |
| Documentation | `docs/operate/hosted.md` |
| Blocked by | Recurring payments, and a legal decision |
| **Status** | **PARTIALLY IMPLEMENTED: a tested foundation** |

## Whole ways through the system

| Workflow | Tried by | Result |
| --- | --- | --- |
| 1. Set up a store | `check-starters.mjs`, `docker-smoke.mjs` | Passed |
| 2. From product to order | `customer.spec.ts`, `check-starters.mjs` | Passed |
| 3. Discounted checkout with tax and shipping | `customer.spec.ts`, `commerce.test.ts` | Passed |
| 4. Payment and repeated messages | `payments.test.ts`, `audit.test.ts` | Passed with stand-ins |
| 5. Failed payment, then again | `payments.test.ts`, `check-starters.mjs` | Passed |
| 6. Full and partial refund | `payments.test.ts`, `admin.spec.ts` | Passed with stand-ins |
| 7. Customer with account | `customer.spec.ts` | Passed |
| 8. Staff with two-step sign-in and rights | `admin.spec.ts` | Passed |
| 9. Many buyers for few pieces | `integration.test.ts`, `load-test.mjs` | Passed |
| 10. Webhooks that fail, repeat and give up | `analytics-webhooks-plugins.test.ts` | Passed |
| 11. An outside program with the packages | `check-packages.mjs`, `check-starters.mjs` | Passed, from files and not from npm |
| 12. A generated project | `check-starters.mjs` | Passed for all three templates |
| 13. Hosting with containers | `docker-smoke.mjs` | Passed here and on GitHub. Not on a server on the internet |
| 14. Stores kept apart | `security.test.ts`, `platform.test.ts` | Passed |
| 15. An AI assistant builds a shop | `acceptance.mjs` | Passed in three runs, see [Benchmark](../BENCHMARK.md) |
