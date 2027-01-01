# HTTP API

The [SDK](docs/guide/quick-start.md) and the [admin SDK](docs/admin/sdk.md) cover all of this. Use the API directly from other languages. Everything is JSON and lives under `/v1`; a breaking change would get a new prefix.

`pnpm check` compares this page with the source: every route that exists is listed, and no other.

**For programs:** `GET /v1/openapi.json` on every server, or [the same file here](packages/server/openapi.json), describes all routes with the types of their fields (OpenAPI 3.1). It is generated, and the tests compare it with what the server really answers.

## Headers

| Header | Meaning |
| --- | --- |
| `x-api-key` | Public key (`pk_`) for the shop's routes, secret key (`sk_`) for the admin's |
| `x-customer-token` | Session of a signed-in customer |
| `x-cart-token` | Secret of a guest cart |
| `x-checkout-token` | Secret of a checkout |
| `x-order-token` | Opens one order without an account. It is in the link of every order email |
| `x-admin-token` | Staff session, instead of a secret key |
| `idempotency-key` | Required for refunds and gift card corrections, useful for `POST /v1/checkouts`. The same key has an effect only once |

```sh
curl -H "x-api-key: pk_..." "http://localhost:4000/v1/products?limit=5"
```

A failure looks like this, with the codes from [Errors](docs/storefront/errors.md). `x-request-id` in the answer helps to find it in the log.

```json
{ "error": { "code": "INSUFFICIENT_STOCK", "message": "Not enough stock", "details": { "variantId": "var_1", "available": 2 } } }
```

Lists take `limit` (at most 100) and `offset`. Unknown fields in a body are refused. Money is a whole number in hundredths (paisa, cents), and in whole units for currencies like JPY that have none.

## Catalogue

| Route | What it does |
| --- | --- |
| `GET /v1/store` | Name, currency, return window, payment methods with the fields they need |
| `GET /v1/products` | `category`, `collection`, `tag`, `kind`, `search`, `minPrice`, `maxPrice`, `inStock`, `featured`, `sort`, `limit`, `offset` |
| `GET /v1/products/:id` | One active product by id or slug |
| `GET /v1/products/:id/related` | Products that share collections, category or tags: `limit` |
| `GET /v1/products/:id/reviews` | Approved reviews, average, distribution |
| `PUT /v1/products/:id/review` | `{ rating, title, body }`. For customers whose order was sent out |
| `DELETE /v1/products/:id/review` | Removes the customer's own review |
| `GET /v1/categories` | Categories in which there is something to buy, with the one above and product counts |
| `GET /v1/collections` | Active collections |
| `GET /v1/collections/:id` | One collection by id or slug |
| `GET /v1/shipping` | The store's own methods for `country` and `region` |

## Customers

| Route | What it does |
| --- | --- |
| `POST /v1/auth/register` | `{ name, email, password }`, returns `{ customer, token }` |
| `POST /v1/auth/login` | `{ email, password }`, returns `{ customer, token }` |
| `POST /v1/auth/logout` | Ends this session |
| `POST /v1/auth/logout-everywhere` | Ends all sessions |
| `POST /v1/auth/password-reset` | `{ email }`. Always the same answer |
| `POST /v1/auth/password-reset/confirm` | `{ token, password }` |
| `POST /v1/auth/verify-email` | `{ token }` |
| `POST /v1/auth/verify-email/resend` | Sends the link again |
| `GET /v1/customers/me` | The signed-in customer |
| `PATCH /v1/customers/me` | `{ name }` or `{ currentPassword, newPassword }` |
| `POST /v1/customers/me/delete` | `{ password }`. Deletes the account |
| `GET /v1/customers/me/export` | Everything the store holds about the customer |
| `GET /v1/customers/me/reviews` | Own reviews, also unapproved ones |
| `GET /v1/customers/me/addresses` | Saved addresses |
| `POST /v1/customers/me/addresses` | `{ address, isDefault }` |
| `PUT /v1/customers/me/addresses/:id` | `{ address, isDefault }` |
| `DELETE /v1/customers/me/addresses/:id` | Removes one |
| `GET /v1/customers/me/gift-cards` | Saved gift cards |
| `POST /v1/customers/me/gift-cards` | `{ code }`, saves a card |
| `GET /v1/customers/me/gift-cards/:id` | One card with its movements |
| `POST /v1/gift-cards/balance` | `{ code }`. Works without an account |

## Cart and checkout

| Route | What it does |
| --- | --- |
| `POST /v1/carts` | New cart, returns `{ cart, token }`. The token is null for a signed-in customer who already has a cart |
| `POST /v1/carts/merge` | `{ cartId }`, joins a guest cart to the signed-in customer's |
| `GET /v1/carts/:id` | The cart |
| `POST /v1/carts/:id/items` | `{ variantId, quantity, metadata }` or `{ productId, quantity, metadata }` |
| `PATCH /v1/carts/:id/items/:itemId` | `{ quantity }` |
| `DELETE /v1/carts/:id/items/:itemId` | Removes one item |
| `DELETE /v1/carts/:id/items` | Empties the cart |
| `POST /v1/carts/:id/shipping` | `{ country, region, city, postalCode }`, returns the methods for this cart |
| `POST /v1/carts/:id/quote` | `{ country, region, couponCode, shippingMethodId, email, giftCards, giftCardIds }`, returns all totals. Reserves nothing |
| `POST /v1/checkouts` | `{ cartId, email, shippingAddress, shippingMethodId, billingAddress, country, region, couponCode, giftCards, giftCardIds, note, metadata, expectedTotal, replaceOpen }`, returns `{ checkout, token }` |
| `GET /v1/checkouts/:id` | The checkout |
| `PATCH /v1/checkouts/:id` | The same fields, until a payment is started. `null` removes a value |
| `POST /v1/checkouts/:id/cancel` | Cancels and gives everything back |
| `POST /v1/checkouts/:id/payment` | `{ provider, details }`, starts or continues the payment |
| `POST /v1/checkouts/:id/sync` | Asks the provider and returns the checkout. It has no body on purpose |
| `POST /v1/checkouts/:id/mock-pay` | `{ outcome }`. Exists only with simulated payments |

## Orders

| Route | What it does |
| --- | --- |
| `GET /v1/orders/mine` | The customer's orders |
| `GET /v1/orders/mine/:id` | One of them, with returns and downloads |
| `GET /v1/orders/mine/:id/invoice` | A printable page |
| `GET /v1/orders/mine/:id/downloads/:fileId` | A bought file. Counts as one download |
| `POST /v1/orders/mine/:id/returns` | `{ items: [{ orderItemId, quantity }], reason }` |
| `POST /v1/orders/mine/:id/returns/:returnId/cancel` | Takes the request back |
| `GET /v1/orders/track` | One order with `x-order-token`, without an account |
| `GET /v1/orders/track/invoice` | The same for the invoice |
| `GET /v1/orders/track/downloads/:fileId` | The same for a file |
| `POST /v1/orders/track/returns` | The same for a return |
| `GET /v1/downloads/:token` | The link in the email. Needs no key |

## Payment providers

| Route | What it does |
| --- | --- |
| `POST /webhooks/:provider` | Messages from a provider, checked by signature. See [Webhooks](WEBHOOKS.md) |
| `POST /payments/:provider/return` | A payment page sends the customer back here, and from here to the shop |
| `GET /payments/:provider/return` | The same |

## Admin: staff session

Send a secret key or a staff session. Which role may do what is under [Roles](docs/admin/dashboard.md#roles).

| Route | Permission | What it does |
| --- | --- | --- |
| `POST /v1/admin/login` | none | `{ email, password, code }`, returns `{ token }`, valid for 8 hours. `code` is the one from the authenticator app or a recovery code. Without it, accounts with two-step sign-in get `MFA_REQUIRED` |
| `POST /v1/admin/password-reset` | none | `{ email }`. Always the same answer. The email has a link to the dashboard |
| `POST /v1/admin/password-reset/confirm` | none | `{ token, password }`. Signs out everywhere. Two-step sign-in stays |
| `POST /v1/admin/logout` | none | Ends the session |
| `GET /v1/admin/me` | none | Who is signed in, with permissions and `mfa: { enabled, required, recoveryCodesLeft }` |
| `POST /v1/admin/me/confirm` | none | `{ password, code }` proves again who is there, for the next 15 minutes of sensitive changes |
| `POST /v1/admin/me/mfa/setup` | none | Starts two-step sign-in, or a change of phone. Returns `{ secret, uri, qr }`, where `qr` is an SVG |
| `POST /v1/admin/me/mfa/enable` | none | `{ code }` from the app switches it on, signs out other devices and returns `{ recoveryCodes }`, once |
| `POST /v1/admin/me/mfa/recovery-codes` | none | Ten new recovery codes. The old ones stop working |
| `POST /v1/admin/me/mfa/disable` | none | Switches it off and signs out. Refused when the rights of the role need it |
| `POST /v1/admin/me/password` | none | `{ currentPassword, newPassword }` |

## Admin: catalogue and stock

| Route | Permission | What it does |
| --- | --- | --- |
| `GET /v1/admin/products` | `catalog:read` | All products, also drafts. The same filters and `status` |
| `GET /v1/admin/products/:id` | `catalog:read` | One product with stock and files |
| `POST /v1/admin/products` | `catalog:write` | Creates it with its variants |
| `PATCH /v1/admin/products/:id` | `catalog:write` | Changes the fields you send |
| `DELETE /v1/admin/products/:id` | `catalog:write` | Only if nobody bought it. Archive it otherwise |
| `POST /v1/admin/products/:id/variants` | `catalog:write` | Adds a variant |
| `PATCH /v1/admin/variants/:id` | `catalog:write` | Changes a variant |
| `POST /v1/admin/variants/:id/files` | `catalog:write` | A file for sale as the body, `?filename=`, up to 50 MB |
| `DELETE /v1/admin/files/:id` | `catalog:write` | Removes it |
| `POST /v1/admin/media` | `catalog:write` | An image as the body, up to 5 MB, returns `{ url }` |
| `GET /v1/admin/categories` | `catalog:read` | All categories, also empty ones. The counts include drafts |
| `POST /v1/admin/categories` | `catalog:write` | `{ name, parentId, description, image, position }`. At most five levels |
| `PATCH /v1/admin/categories/:id` | `catalog:write` | The same fields. A new name reaches products and discounts by itself |
| `DELETE /v1/admin/categories/:id` | `catalog:write` | Only when nothing uses it |
| `GET /v1/admin/collections` | `catalog:read` | All collections |
| `POST /v1/admin/collections` | `catalog:write` | Creates one |
| `PATCH /v1/admin/collections/:id` | `catalog:write` | Changes it |
| `PUT /v1/admin/collections/:id/products` | `catalog:write` | `{ productIds }` in the order of the shop |
| `DELETE /v1/admin/collections/:id` | `catalog:write` | Deletes it. The products stay |
| `GET /v1/admin/inventory/:variantId` | `catalog:read` | Movements |
| `POST /v1/admin/inventory/:variantId` | `catalog:write` | `{ delta, reason, locationId }` |
| `GET /v1/admin/inventory/:variantId/levels` | `catalog:read` | Stock by location |
| `POST /v1/admin/inventory-transfers` | `catalog:write` | `{ variantId, from, to, quantity }` |
| `GET /v1/admin/locations` | `catalog:read` | Locations |
| `POST /v1/admin/locations` | `settings:write` | `{ name, address, priority, active }` |
| `PATCH /v1/admin/locations/:id` | `settings:write` | The same fields |
| `GET /v1/admin/coupons` | `catalog:read` | The newest 200 codes and promotions, with their use |
| `POST /v1/admin/coupons` | `discounts:write` | Creates one |
| `PATCH /v1/admin/coupons/:id` | `discounts:write` | Changes it |
| `DELETE /v1/admin/coupons/:id` | `discounts:write` | Only if it was never used |
| `GET /v1/admin/reviews` | `reviews:write` | `status` |
| `PATCH /v1/admin/reviews/:id` | `reviews:write` | `{ status, reply }` |

## Admin: orders and returns

| Route | Permission | What it does |
| --- | --- | --- |
| `GET /v1/admin/orders` | `orders:read` | `status`, `fulfillment`, `search` by number, email, name or tracking number |
| `GET /v1/admin/orders/:id` | `orders:read` | One order |
| `GET /v1/admin/orders/:id/timeline` | `orders:read` | Everything that happened to it |
| `GET /v1/admin/orders/:id/invoice` | `orders:read` | A printable page |
| `POST /v1/admin/orders/:id/notes` | `orders:read` | `{ body }`, only for staff |
| `PATCH /v1/admin/orders/:id` | `orders:fulfil`, `orders:cancel` | `{ status, reason }` or `{ fulfillmentStatus, trackingNumber }`. Cancelling refunds first |
| `POST /v1/admin/orders/:id/shipment` | `orders:fulfil` | `{ carrier, trackingNumber, trackingUrl }` |
| `PATCH /v1/admin/orders/:id/shipment` | `orders:fulfil` | The same and `status` |
| `POST /v1/admin/orders/:id/refunds` | `refunds:write` | `{ amount, reason, paymentId }` with an `idempotency-key` |
| `GET /v1/admin/returns` | `orders:read` | `status`, `orderId` |
| `GET /v1/admin/returns/:id` | `orders:read` | One return with the suggested refund |
| `POST /v1/admin/orders/:id/returns` | `returns:write` | For a customer who calls. Not bound to the return window |
| `POST /v1/admin/returns/:id/decision` | `returns:write` | `{ decision, note }` |
| `POST /v1/admin/returns/:id/receive` | `returns:write` | `{ restock, note }` |
| `POST /v1/admin/returns/:id/refund` | `refunds:write` | `{ amount }`, or what the items cost, at most what is left. 0 closes the return without paying |

## Admin: money

| Route | Permission | What it does |
| --- | --- | --- |
| `GET /v1/admin/payments` | `payments:read` | `status`, `provider`, `search` |
| `GET /v1/admin/payments/:id` | `payments:read` | One payment with refunds, messages and history |
| `POST /v1/admin/payments/:id/sync` | `payments:write` | Asks the provider now |
| `POST /v1/admin/payments/:id/refunds` | `refunds:write` | `{ amount, reason }` with an `idempotency-key` |
| `GET /v1/admin/refunds` | `payments:read` | `status` |
| `POST /v1/admin/refunds/:id/payout` | `refunds:write` | `{ status, bankReference, note }`, for refunds that staff send |
| `GET /v1/admin/payment-events` | `payments:read` | Messages from providers: `status` |
| `POST /v1/admin/orders/:id/cash` | `payments:write` | The cash of a [cash on delivery](PAYMENTS.md#cash-on-delivery) order has arrived: `amount`, `reference`, `note` |
| `GET /v1/admin/transfers` | `payments:read` | Bank transfers and payouts: `direction`, `status`, `search` for a reference or email |
| `POST /v1/admin/transfers/:ref/confirm` | `payments:write` | `{ amount, bankReference, note }` |
| `POST /v1/admin/transfers/:ref/reject` | `payments:write` | `{ note }` |
| `GET /v1/admin/reconciliations` | `payments:read` | Past runs |
| `POST /v1/admin/reconciliations` | `payments:write` | `{ provider, from, to }`, at most three months |
| `GET /v1/admin/reconciliations/:id` | `payments:read` | One run with its differences |
| `GET /v1/admin/reconciliation-issues` | `payments:read` | `status` |
| `POST /v1/admin/reconciliation-issues/:id/resolve` | `payments:write` | `{ note }` |
| `GET /v1/admin/gift-cards` | `gift_cards:read` | `status`, `search` |
| `POST /v1/admin/gift-cards` | `gift_cards:write` | `{ amount, quantity, active, expiresAt, recipientEmail, recipientName, message, note }`, returns the codes once |
| `GET /v1/admin/gift-cards/:id` | `gift_cards:read` | One card with its ledger |
| `PATCH /v1/admin/gift-cards/:id` | `gift_cards:write` | `{ status, expiresAt, note }` |
| `POST /v1/admin/gift-cards/:id/adjust` | `gift_cards:write` | `{ delta, note }` with an `idempotency-key` |
| `POST /v1/admin/gift-cards/:id/replace-code` | `gift_cards:write` | A new code, returned once |

## Admin: customers and numbers

| Route | Permission | What it does |
| --- | --- | --- |
| `GET /v1/admin/customers` | `customers:read` | `search` |
| `GET /v1/admin/customers/:id` | `customers:read` | Profile, addresses, recent orders |
| `PATCH /v1/admin/customers/:id` | `customers:write` | `{ name, disabled, taxExempt, metadata }` |
| `DELETE /v1/admin/customers/:id` | `customers:write` | Deletes the account, keeps the amounts of orders |
| `GET /v1/admin/customers/:id/export` | `customers:write` | Everything about the customer |
| `GET /v1/admin/carts/abandoned` | `customers:read` | `idleHours`, `limit` |
| `GET /v1/admin/analytics` | `analytics:read` | `from`, `to`, `timezone` |
| `GET /v1/admin/reports` | `analytics:read` | The reports this person may see |
| `GET /v1/admin/reports/:name` | `analytics:read` and what the report shows | `from`, `to`, `timezone`, `product`, `category`, `format=csv` |
| `GET /v1/admin/emails` | `customers:read` | What was sent to whom, and what went wrong: `status`, `search` |
| `GET /v1/admin/usage` | `analytics:read` | Requests per day |

## Admin: settings

| Route | Permission | What it does |
| --- | --- | --- |
| `GET /v1/admin/settings` | `settings:write` | Store, shipping, taxes, plugins |
| `PATCH /v1/admin/settings` | `settings:write` | The fields of `store`. Bank details and a shop address that is already set need a signed-in person |
| `POST /v1/admin/shipping-zones` | `settings:write` | `{ name, countries, regions, fallback }` |
| `PATCH /v1/admin/shipping-zones/:id` | `settings:write` | The same fields |
| `DELETE /v1/admin/shipping-zones/:id` | `settings:write` | Only without methods |
| `POST /v1/admin/shipping-methods` | `settings:write` | `{ name, zoneId or country, price, pricePerKg, maxWeightGrams, freeOver, active }` |
| `PATCH /v1/admin/shipping-methods/:id` | `settings:write` | The same fields |
| `DELETE /v1/admin/shipping-methods/:id` | `settings:write` | Deletes it |
| `PUT /v1/admin/tax-rates` | `settings:write` | `{ country, region, taxClass, name, rateBps, appliesToShipping }` |
| `DELETE /v1/admin/tax-rates` | `settings:write` | `?country=&region=&taxClass=` |
| `GET /v1/admin/plugins` | `plugins:write` | Plugins with their permissions |
| `PATCH /v1/admin/plugins/:name` | `plugins:write` | `{ enabled }` for this store |
| `GET /v1/admin/webhooks` | `webhooks:write` | Endpoints and event names |
| `POST /v1/admin/webhooks` | `webhooks:write` | `{ url, events }`, returns the secret once |
| `PATCH /v1/admin/webhooks/:id` | `webhooks:write` | `{ active, url, events }` |
| `POST /v1/admin/webhooks/:id/rotate-secret` | `webhooks:write` | A new secret. The old one signs along for 24 hours |
| `POST /v1/admin/webhooks/:id/test` | `webhooks:write` | Sends `webhook.test` |
| `DELETE /v1/admin/webhooks/:id` | `webhooks:write` | Deletes it with its history |
| `GET /v1/admin/webhook-deliveries` | `webhooks:write` | `endpointId`, `status` |
| `POST /v1/admin/webhook-deliveries/:id/replay` | `webhooks:write` | Sends it again |
| `GET /v1/admin/staff` | `staff:write` | Staff |
| `POST /v1/admin/staff` | `staff:write` | `{ email, password, role }` |
| `PATCH /v1/admin/staff/:id` | `staff:write` | `{ role }` |
| `DELETE /v1/admin/staff/:id` | `staff:write` | Removes the person |
| `POST /v1/admin/staff/:id/mfa/reset` | `staff:write` | Switches off two-step sign-in for a colleague who lost the phone. Needs at least the same rights |
| `GET /v1/admin/roles` | `staff:write` | Roles and all permissions |
| `PUT /v1/admin/roles/:name` | `staff:write` | `{ permissions }` |
| `DELETE /v1/admin/roles/:name` | `staff:write` | Only when nobody has it |
| `GET /v1/admin/api-keys` | `keys:write` | Keys without their secrets |
| `POST /v1/admin/api-keys` | `keys:write` | `{ kind, name, permissions, expiresAt }`, returns the key once. Without `permissions` a secret key has all rights of a server key |
| `POST /v1/admin/api-keys/:id/revoke` | `keys:write` | Revokes it at once |
| `GET /v1/admin/audit` | `audit:read` | Activity log: `action`, `actor`, `target` |

## Platform

For a service that runs stores for other people. These routes exist only when `PLATFORM_TOKEN` is set, and take that token as a bearer token. See [Hosted service](docs/operate/hosted.md).

| Route | What it does |
| --- | --- |
| `GET /v1/platform/overview` | Accounts, stores, subscriptions, open invoices and the state of the server |
| `GET /v1/platform/plans` | All plans |
| `POST /v1/platform/plans` | `{ id, name, price, currency, trialDays, limits }` |
| `PATCH /v1/platform/plans/:id` | `{ name, price, trialDays, limits, active }` |
| `GET /v1/platform/accounts` | `search` |
| `POST /v1/platform/accounts` | `{ name, email, planId }`, starts the subscription |
| `GET /v1/platform/accounts/:id` | One account with subscription, use of the plan, stores and invoices |
| `PUT /v1/platform/accounts/:id/plan` | `{ planId }`. Limits change at once, the price with the next invoice |
| `POST /v1/platform/accounts/:id/cancel` | Ends the subscription at the end of the month |
| `POST /v1/platform/accounts/:id/resume` | Takes that back |
| `GET /v1/platform/stores` | `search` |
| `POST /v1/platform/stores` | `{ accountId, name, currency, timezone, taxInclusive, owner }`, returns the keys once |
| `PATCH /v1/platform/stores/:id` | `{ status }`: `active` or `suspended` |
| `GET /v1/platform/invoices` | `status` |
| `POST /v1/platform/invoices/:id/settle` | `{ status, reference }`: reports that it was paid, or is `void`. Moves no money |
| `GET /v1/platform/log` | What was done to accounts, stores and invoices |

## Server

| Route | What it does |
| --- | --- |
| `GET /v1/openapi.json` | This API for programs |
| `GET /health/live` | 200 while the process runs |
| `GET /health/ready` | 200 when the database answers and is up to date, otherwise 503 |
| `GET /health` | The same as `/health/ready` |
| `GET /metrics` | Numbers for Prometheus, with the metrics token as a bearer token |
| `GET /media/:key` | An uploaded image |
