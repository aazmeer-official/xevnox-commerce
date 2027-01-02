# Release notes

## Cash on delivery, 2 January 2027

**Published on npm as [`xevnox@0.2.0`](https://www.npmjs.com/package/xevnox), a development preview.**

**New**

- One package for everything: `npm install xevnox`, or `npx xevnox create my-store`. The separate packages stay in the repository and are not on npm. See [Installation](docs/guide/install.md).
- [Cash on delivery](PAYMENTS.md#cash-on-delivery), with limits per order, country and person. Staff book the cash when it arrives, and a refused parcel goes back into stock without a refund. Off until you switch it on.
- `deploy/offsite.sh` copies the newest backup to another place and proves that the copy is whole.

- New documentation: [a tutorial from an empty page](docs/guide/tutorial.md) whose code is bought from by a test, [concepts](docs/guide/concepts.md) with diagrams, a [handbook for shop owners](docs/handbook/README.md) in English and [Roman Urdu](docs/handbook/roman-urdu.md), [one path to go live](docs/operate/going-live.md), and a [reference](docs/reference/sdk.md) made from the source. [All pages](docs/README.md). Older reports moved to `project/history`.

**What changes for you**

- Orders have `amountDue`, and `paymentStatus` can also be `pending` or `cancelled`. Both only happen after you switch cash on delivery on. A program that treats every order as paid has to look at `paymentStatus` then.
- `analytics` has `due` and `uncollected`. The reports for sales and orders have new columns.

**Update:** back up, run `xevnox migrate` (`014`), then `xevnox doctor`. Existing orders stay as they are. Take the new `deploy/backup.sh` along with it: with `BACKUP_VERIFY=1` the old one stops at the first order that is not paid yet.

## The ecosystem, 1 January 2027

Part of `xevnox@0.2.0`.

**New**

- `npx create-xevnox-app`: a shop with its server in Next.js, React or plain TypeScript. See [A new shop](docs/guide/new-shop.md).
- Categories form a tree and have a page in the dashboard. A filter or discount for a category also counts for those below it.
- Secret keys can have few rights and an end. The dashboard shows when each was last used.
- Staff reset a forgotten password by email. `xevnox reset-password` does it without.
- The dashboard shows what became of every email.
- `openapi.json`, `llms.txt` and `llms-full.txt`, generated from the source, and guides for [AI assistants](docs/guide/ai-assistants.md) and for [the server in your own project](docs/guide/server-in-your-project.md).
- A foundation for [a hosted service](docs/operate/hosted.md): accounts, plans, limits, usage, invoices. Off unless you set `PLATFORM_TOKEN`.

**Corrected**

- React: when something changed twice while the hooks were still asking, the second change was lost. After a payment the cart could show its old number.
- Customers no longer see the refund that the system suggests to staff for a return.
- Types of the admin SDK: `storefrontUrl` and the `code` and `title` of discounts can be `null`, a return in the admin SDK has `suggestedRefund`, and some answers have more fields than were written down.

**What changes for you**

- `Category` has more fields: `id`, `parentId`, `description`, `image`, `position`, `totalProducts`. `name` and `products` mean what they did.
- The message of `VALIDATION_ERROR` names the fields instead of saying "Invalid input". Programs should look at `code`, as before.

**Update:** back up, run `xevnox migrate` (`011` to `013`), then `xevnox doctor`. `011` makes a category from every name that products and discounts use. Nothing else in existing rows changes.

## After the review of 1 January 2027

Not released yet; the packages still say 0.2.0. The reasons are in [Security](SECURITY.md#found-by-the-second-review).

**New:** two-step sign-in for staff, a new confirmation for sensitive changes, encrypted and tried-out daily backups with an alarm.

**Corrected:** a webhook whose receiver could not be reached was marked as delivered when its name has both an IPv6 and an IPv4 address. It is now tried again like every other failure. Deliveries from before keep their state: look in the dashboard for delivered ones with an empty last result, and send them again.

**What changes for you:**

- On a live server, owners, managers and everybody else who can move money or hand out rights set up an authenticator app when they next sign in. Until then their session can do nothing else. Passwords and roles stay. `xevnox reset-mfa` helps somebody who is locked out.
- Code that signs in with `/v1/admin/login` has to handle `MFA_REQUIRED`, `MFA_SETUP_REQUIRED` and `REAUTH_REQUIRED`. Secret API keys work as before. Everything in the SDK stays as it was.
- Payment plugins of your own: an answer `succeeded` with `amount: null` is no longer confirmed, unless the provider sets `amountSignedByUs`.
- `deploy/backup.sh` refuses `pg_dump` of another version than the server.
- JazzCash: an unsigned answer, or one without a payment code, is no longer believed. Easypaisa: an answer without order number, store number or amount neither.

**Update:** back up, run `xevnox migrate` (`008` to `010`), then `xevnox doctor`. `008` stops without changing anything if an old row breaks one of its two rules, and says which table to look at.

## 0.2.0, 1 January 2027

The first version that is prepared for publishing. Nothing was published to npm yet.

### New

**Payments**
- Several payments for one order: any number of gift cards up to five, and one provider.
- Every message from a provider is stored before it is used. Repeats, crashes and lost answers end with one order, see [Payment security](PAYMENT_SECURITY.md).
- JazzCash, Easypaisa and bank transfer. Payouts for providers without a refund API.
- Daily comparison with the provider, with a list of differences and safe repairs.
- Disputes, surplus payments and late payments are handled without anybody asking.
- Card form with Stripe in all three example stores.

**Gift cards** with a ledger: create, activate, sell, spend in parts, combine, refund, block, correct, replace a code, save in an account. See [Gift cards](GIFT_CARDS.md).

**Shop**
- Collections, featured and related products, search by SKU and barcode, text for search engines.
- Files for sale, product reviews, returns, invoices, order tracking without an account.
- Stock in several locations. Shipping zones by region. Taxes by region and class, on shipping, and exemptions.
- Promotions for single products, and promotions that can be combined.
- Customers can export their data and sign out everywhere.

**Staff**
- Roles of your own. Returns, reviews, collections, gift cards, payments and reports in the dashboard.
- 15 reports, also as CSV, for one product or category too. Conversion, payment methods, shipments, categories.
- Order notes and history. Low-stock alerts.

**Integrations**
- Webhooks: 34 events, change of the secret without losing one, test button, switched off after ten losses in a row.
- Plugins declare permissions and can be switched off for a store. New: tax and search providers.
- Emails as HTML and text, through Resend or any SMTP server.

**Operation**
- Containers that restart, stop cleanly and keep nothing but data. HTTPS with Caddy. Backup and restore scripts.
- `/health/live`, `/health/ready`, `/metrics`, and `doctor`, which checks 15 rules over all data.
- `xevnox init`, `dev`, `suspend-store`, `activate-store`.

### Changed: read this before you update

| Before | Now |
| --- | --- |
| A refund that failed for a technical reason threw an error | It answers `pending` and the server finishes it. Repeating the request is not needed |
| Cancelling an order finished at once | The order stays `cancelling` until the refund is confirmed |
| `order.paymentId` was the payment | `order.payments` lists all of them. `paymentId` is the first one |
| `best sellers` counted revenue before discounts | After discounts |
| Any plugin could register anything | A plugin has to declare `permissions`, or it does not load |
| A shipping method belonged to one country | It belongs to a zone. Creating one with a single `country` still works |
| A secret key could change everything in the settings | Not the bank details, and not a shop address that is already set |
| A forgotten `NODE_ENV` meant development | It means live: no simulated payments, no emails in the terminal |
| `RATE_LIMIT_MAX` also set the limit for signing in | `RATE_LIMIT_STRICT_MAX`, default 20 |
| People with `keys:write`, `webhooks:write` or `analytics:read` could reach data beyond their role | They need the matching permissions too |
| Orders with files could be placed without a country | The country is needed, because it decides the tax |
| Emails came from the address in `EMAIL_FROM` with its name | The name is the store's |
| `adjust` for a variant of another store answered `NOT_FOUND` | `INVALID_PRODUCT_VARIANT` |
| `Payments.reconcile`, for code that uses the server as a library | `Payments.sync`. Reconciliation is now the comparison of a period |
| `FreeProvider` and a payment row for orders that cost nothing | No row. `payments.create` answers with `provider: "free"` and `id: null` |
| The `webhookSecret` of Stripe was one value | One or several |
| A mistyped setting was ignored, for example an address in `CORS_ORIGINS` with a slash at the end | The server does not start and names it |
| An address needed a postal code | It is optional. `address.postalCode` can be missing |

### Fixed

- Two refunds on the same gift card payment could not both be booked.
- A database connection that dropped in the middle of a transaction ended the server.
- Search, price sorting, dashboard and reports were unusable with 50,000 orders. See [Testing](TESTING.md#what-the-load-test-improved).
- Without an address for alerts, a store heard nothing about failed refunds and disputes. Now every owner does.
- A card payment could be chosen in Kilohertz and Nukkar, but there was no form for it.
- A customer who started to pay, began again with the same cart and then completed both payments got two orders. Now it is one, and the second payment goes back.
- A JazzCash or Easypaisa request that was confirmed after the customer had left it was only found by the daily comparison. Now the server finds it within minutes.
- Staff could not book a bank transfer that arrived after its checkout had ended.
- Card payments in BHD, JOD, KWD, OMR and TND charged a tenth of the price, because Stripe writes these currencies with three decimals.
- With a wrong Stripe key, customers saw "Bad request" and the log stayed empty. Now they are told to pay in another way, the log has the reason, and `xevnox doctor` checks the key.
- A return could never be finished when its refund was first refused because part of the money had gone back already.
- The commands of this repository only worked in a shell like bash, and the demo not in a folder with spaces in its name.
- 18 findings of the security audit, see [Security](SECURITY.md#what-the-audit-found).

### Update

1. Back up. Try the migration on a copy, as described in [Database](DATABASE.md#before-you-migrate-a-live-shop).
2. Stop the old servers, run `xevnox migrate` (`004` to `007`), start the new ones, run `xevnox doctor`.
3. Add `permissions` to your own plugins. Check `NODE_ENV`, `PUBLIC_URL` and `RATE_LIMIT_STRICT_MAX`.
4. In Stripe, add the events `charge.dispute.created` and `charge.dispute.closed` to the webhook.

Old orders, payments, refunds, customers, sessions and passwords keep working. Passwords get the stronger hash at the next sign-in.

### Known limits

One shipment per order, one currency per store, no cash on delivery, emails in English only, provider accounts shared by all stores of a server. No real account of any payment or email provider has been used. See [Scope](project/history/FINAL_PROJECT_SCOPE.md#what-is-not-finished).

## 0.1.0

Phases 1 to 3: engine, SDK, React and Next.js packages, dashboard, Stripe adapter, three example stores, webhooks, plugins, analytics.
