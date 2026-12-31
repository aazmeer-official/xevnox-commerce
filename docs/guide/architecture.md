# Architecture

```
Browser or your server          commerce-server                     Outside
+----------------------+  HTTPS  +-------------------------------+   +-----------------+
| your pages           | ------> | API: validates, prices, locks | > | payment provider|
| commerce SDK / hooks |  pk_... | Worker: emails, webhooks,     | > | email provider  |
+----------------------+         |         expiry, cleanup       | > | your webhooks   |
| admin dashboard      | ------> | Plugins                       |   +-----------------+
+----------------------+  login  +---------------+---------------+
                                                 | PostgreSQL
```

## Rules the design follows

1. **The browser is never believed.** It sends ids and quantities. The server looks up prices, checks stock and asks the payment provider whether money arrived.
2. **The database settles races.** Stock is changed with conditional updates and row locks, and unique constraints allow one order per checkout. Two servers can run side by side.
3. **Slow things happen later.** Emails, webhooks and plugin events are written to the database in the same transaction as the change they describe. A worker sends them afterwards.
4. **Every row belongs to a store.** `store_id` is part of the foreign keys, so a row in one store cannot refer to a row in another.
5. **Providers are plugins.** The server package contains no Stripe code.

## Code map

| Path | Contents |
| --- | --- |
| `packages/server/src/pricing.ts`, `states.ts` | Pure functions: totals, discounts, allowed state changes |
| `packages/server/src/checkout.ts`, `payments.ts`, `orders.ts` | The order lifecycle |
| `packages/server/src/events.ts`, `worker.ts` | Outbox, webhooks, background jobs |
| `packages/server/src/storefront-routes.ts`, `admin-routes.ts` | HTTP layer |
| `packages/server/migrations` | Plain SQL, applied in order |

No Redis or message queue is needed. PostgreSQL does both jobs with `FOR UPDATE SKIP LOCKED`.
