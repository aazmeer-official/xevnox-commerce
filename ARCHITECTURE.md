# Architecture

```
 Browser or your server            commerce-server                         Outside
+------------------------+  HTTPS +----------------------------------+    +-------------------------+
| your pages             | -----> | API      checks, prices, locks   | -> | Stripe, JazzCash,       |
| SDK or React hooks     |  pk_.. | worker   emails, webhooks, retry | -> | Easypaisa, mail service,|
+------------------------+        |          expiry, reconciliation  | -> | your own webhooks       |
| admin dashboard        | -----> | plugins  providers and rules     |    +-------------------------+
+------------------------+  login +-----------------+----------------+
                                                    |
                                              PostgreSQL 16
```

One process serves the API and the dashboard and runs the background jobs. PostgreSQL is the only other part. There is no Redis and no message queue: the tables are the queue.

## Rules the design follows

1. **The browser is never believed.** It sends ids and quantities. The server looks up prices, checks stock and asks the payment provider whether money arrived.
2. **The database settles races.** Row locks, conditional updates and unique constraints decide, never a check in memory. Several servers can run side by side.
3. **Write first, call later.** A payment or refund is a committed row before the provider is called. Emails, webhooks and plugin events are rows in the same transaction as the change they describe. Whatever is interrupted is found and finished.
4. **No network call inside a transaction.** A slow provider never holds a lock.
5. **Every row belongs to a store.** `store_id` is part of the foreign keys, so a row of one store cannot refer to a row of another.
6. **Providers are plugins.** The server package contains no code for Stripe, JazzCash, Easypaisa or a mail server.

## Packages

| Package | Runs | Contents |
| --- | --- | --- |
| `@xevnox/commerce-server` | Your server | API, dashboard, worker, migrations, `xevnox` command |
| `@xevnox/commerce` | Anywhere | SDK without dependencies. `/admin` and `/platform` for servers, `/webhooks` checks signatures |
| `@xevnox/commerce-react` | Browser | Hooks with a shared cache |
| `@xevnox/commerce-next` | Next.js | Cached server data, a provider for the browser, cache refresh by webhook |
| `@xevnox/commerce-stripe` | Your server | Stripe |
| `@xevnox/commerce-jazzcash` | Your server | JazzCash wallet and card page |
| `@xevnox/commerce-easypaisa` | Your server | Easypaisa account and shop payments |
| `@xevnox/commerce-smtp` | Your server | Email through any SMTP server |
| `create-xevnox-app` | Your machine | Makes a new project from a template |

The packages depend on each other in one direction only: plugins need the server's types, React needs the SDK, Next.js needs both.

## Where things are in the server

| File in `packages/server/src` | Does |
| --- | --- |
| `app.ts`, `routes.ts`, `storefront-routes.ts`, `admin-routes.ts`, `admin-orders-routes.ts`, `admin-settings-routes.ts` | HTTP: input checks, who may do what |
| `pricing.ts`, `tax.ts`, `states.ts`, `money.ts` | Rules without a database: totals, discounts, allowed state changes |
| `catalog.ts`, `inventory.ts`, `cart.ts`, `checkout.ts`, `orders.ts`, `returns.ts`, `reviews.ts`, `customers.ts` | The shop |
| `payments.ts`, `providers.ts`, `gift-cards.ts`, `reconciliation.ts` | Money. See [Payments](PAYMENTS.md) |
| `events.ts`, `email.ts`, `worker.ts` | Everything that happens after a commit |
| `plugins.ts`, `shipping.ts`, `storage.ts` | Extension points |
| `analytics.ts`, `reports.ts`, `metrics.ts`, `integrity.ts` | Numbers, and checks that they are right |
| `staff.ts`, `passwords.ts`, `recovery.ts`, `limits.ts` | People, roles, sign-in |
| `platform.ts`, `platform-routes.ts` | Accounts, plans and invoices for a [hosted service](docs/operate/hosted.md) |
| `cli.ts` | The `xevnox` command |

## From cart to order

1. The cart stores variants and quantities, never prices.
2. `POST /v1/checkouts` prices everything once, reserves stock and sets gift card money aside. The result is a snapshot that nobody can edit.
3. The customer pays the rest with one provider. [Payments](PAYMENTS.md) describes that step by step.
4. The order is created in one transaction: payments are tied to it, reserved stock becomes sold stock, gift card money is spent, the cart is closed, and the email and events are queued.
5. An unfinished checkout ends after 30 minutes and gives everything back.

Locks are taken in the same order, so two requests cannot wait for each other for ever: checkout, cart, discount code, variants, gift cards, then the store's order counter. For an existing order: order, payments, refunds. Changing a checkout first gives back what it held and cannot keep to that order completely. When the database stops a transaction because of a deadlock, it is repeated up to three times.

The order number comes from one counter per store, without gaps. It is taken in the last statement of the transaction, because every other order of that store waits while it is held.

## Background jobs

| Job | Every | Does |
| --- | --- | --- |
| webhooks, events | 2 s | Deliver to your endpoints and to plugins |
| emails | 5 s | Send queued emails, up to five attempts |
| payments | 30 s | Retry stored provider messages, ask about open payments and refunds, return surplus money, finish cancellations |
| expiry | 60 s | End checkouts that ran out. A payment that did arrive becomes an order instead |
| usage | 60 s | Write request counts per store |
| reconciliation | 1 h | Once a day per store and provider: compare the last three days |
| billing | 10 min | Only for a hosted service: new months, invoices, overdue accounts |
| cleanup | 1 h | Remove expired sessions, carts and old events in portions |

Jobs claim rows with `FOR UPDATE SKIP LOCKED`, so any number of servers may run them. `WORKER=off` turns them off on a server.

## Decisions

**PostgreSQL, and only PostgreSQL.** Orders, stock and money need transactions across several tables, foreign keys and check constraints. That is what PostgreSQL is for. Nothing is stored in a second place.

**SQL instead of an ORM.** The prompt suggested Prisma "or another well-maintained type-safe ORM". The important statements here are row locks, conditional updates, `ON CONFLICT` and CTEs, which an ORM would only wrap in raw SQL. Migrations are plain `.sql` files.

**No Redis.** Shared limits, queues and locks work in PostgreSQL. The prompt asked not to make Redis mandatory.

The decisions of the ecosystem are in [Architecture decisions](project/ARCHITECTURE_DECISIONS.md).

**pnpm scripts instead of Turborepo.** Eight small packages build in under 20 seconds.

**Fewer packages than the first sketch.** The prompt listed some twenty packages and also said not to create empty ones. Modules that always ship together live in one package.

**Several payments for one order.** Each row in `payments` covers a part of one checkout. Gift cards needed this, see [Gift cards](GIFT_CARDS.md).

**`settle()` became `sync()`.** See [Payments](PAYMENTS.md#names-settle-reconcile-sync).
