# HTTP API

The SDKs cover all of this. Use the API directly from other languages. Everything is JSON and lives under `/v1`; a breaking change would get a new prefix.

## Headers

| Header | Meaning |
| --- | --- |
| `x-api-key` | Public or secret key. Needed on every storefront route. |
| `x-customer-token` | Session of a signed-in customer |
| `x-cart-token` | Secret of a guest cart |
| `x-checkout-token` | Secret of a checkout |
| `x-admin-token` | Staff session, instead of a secret key |
| `idempotency-key` | Needed for refunds |

```sh
curl -H "x-api-key: pk_..." "http://localhost:4000/v1/products?limit=5"
```

A failure looks like this, with the codes from [Errors](/storefront/errors):

```json
{ "error": { "code": "INSUFFICIENT_STOCK", "message": "Not enough stock", "details": { "variantId": "var_1", "available": 2 } } }
```

## Storefront

| Route | What it does |
| --- | --- |
| `GET /v1/products` | List and filter: `category`, `tag`, `search`, `minPrice`, `maxPrice`, `inStock`, `sort`, `limit`, `offset` |
| `GET /v1/products/:id` | One active product by id or slug |
| `GET /v1/categories` | Category names with product counts |
| `GET /v1/store` | Name, currency, payment providers |
| `GET /v1/shipping` | The store's own methods for `?country=PK`, for an empty cart |
| `POST /v1/auth/register` | `{ name, email, password }`, returns `{ customer, token }` |
| `POST /v1/auth/login` | `{ email, password }`, returns `{ customer, token }` |
| `POST /v1/auth/logout` | Ends the session |
| `POST /v1/auth/password-reset` | `{ email }` |
| `POST /v1/auth/password-reset/confirm` | `{ token, password }` |
| `POST /v1/auth/verify-email` | `{ token }` |
| `GET /v1/customers/me` | The signed-in customer |
| `PATCH /v1/customers/me` | `{ name }` or `{ currentPassword, newPassword }` |
| `POST /v1/customers/me/delete` | `{ password }` |
| `GET /v1/customers/me/addresses` | Saved addresses |
| `POST /v1/customers/me/addresses` | `{ address, isDefault }` |
| `PUT /v1/customers/me/addresses/:id` | `{ address, isDefault }` |
| `DELETE /v1/customers/me/addresses/:id` | Remove one |
| `POST /v1/carts` | New cart, returns `{ cart, token }`. The token is null for a signed-in customer who already has a cart |
| `POST /v1/carts/merge` | `{ cartId }`, joins a guest cart to the signed-in customer's cart |
| `GET /v1/carts/:id` | The cart |
| `POST /v1/carts/:id/items` | `{ variantId, quantity }` or `{ productId, quantity }` |
| `PATCH /v1/carts/:id/items/:itemId` | `{ quantity }` |
| `DELETE /v1/carts/:id/items/:itemId` | Remove one item |
| `DELETE /v1/carts/:id/items` | Empty the cart |
| `POST /v1/carts/:id/shipping` | `{ country, region, city, postalCode }`, returns the methods for this cart |
| `POST /v1/carts/:id/quote` | `{ couponCode, country, shippingMethodId, email }`, returns totals |
| `POST /v1/checkouts` | `{ cartId, email, shippingAddress, billingAddress, shippingMethodId, couponCode, expectedTotal }`, returns `{ checkout, token }` |
| `GET /v1/checkouts/:id` | The checkout |
| `POST /v1/checkouts/:id/cancel` | Cancel and free the stock |
| `POST /v1/checkouts/:id/payment` | `{ provider }`, starts or resumes the payment |
| `POST /v1/checkouts/:id/sync` | Ask the provider and update the checkout |
| `POST /v1/checkouts/:id/mock-pay` | `{ outcome }`, exists only when mock payments are on |
| `POST /webhooks/:provider` | For payment providers. Checked by signature, no key |
| `GET /v1/orders/mine` | The customer's orders: `limit`, `offset` |
| `GET /v1/orders/mine/:id` | One of them |

## Admin

Send a secret key or a staff session. See [Roles](/admin/dashboard#roles).

| Route | Permission | What it does |
| --- | --- | --- |
| `POST /v1/admin/login` | none | `{ email, password }`, returns `{ token }` for `x-admin-token`, valid 8 hours |
| `POST /v1/admin/logout` | none | Ends the staff session |
| `GET /v1/admin/me` | none | Who is signed in, with permissions |
| `POST /v1/admin/me/password` | none | `{ currentPassword, newPassword }` |
| `GET /v1/admin/products` | `catalog:read` | All products, also drafts. Same filters plus `status` |
| `GET /v1/admin/products/:id` | `catalog:read` | One product with stock numbers |
| `POST /v1/admin/products` | `catalog:write` | Create with variants |
| `PATCH /v1/admin/products/:id` | `catalog:write` | Change the fields you send |
| `POST /v1/admin/products/:id/variants` | `catalog:write` | Add a variant |
| `PATCH /v1/admin/variants/:id` | `catalog:write` | Change a variant |
| `POST /v1/admin/media` | `catalog:write` | Image bytes as the body with an `image/*` content type, returns `{ url }` |
| `POST /v1/admin/inventory/:variantId` | `catalog:write` | `{ delta, reason }` |
| `GET /v1/admin/inventory/:variantId` | `catalog:read` | Stock movements |
| `GET /v1/admin/coupons` | `catalog:read` | Discounts with usage |
| `POST /v1/admin/coupons` | `discounts:write` | Create a discount |
| `PATCH /v1/admin/coupons/:id` | `discounts:write` | `{ active, expiresAt }` |
| `GET /v1/admin/orders` | `orders:read` | All orders: `status`, `limit`, `offset` |
| `GET /v1/admin/orders/:id` | `orders:read` | One order |
| `PATCH /v1/admin/orders/:id` | `orders:cancel`, `orders:fulfil` | `{ status }` or `{ fulfillmentStatus, trackingNumber }`. Cancelling refunds first |
| `POST /v1/admin/orders/:id/shipment` | `orders:fulfil` | `{ carrier, trackingNumber, trackingUrl }` |
| `PATCH /v1/admin/orders/:id/shipment` | `orders:fulfil` | The same fields and `status` |
| `POST /v1/admin/payments/:id/refunds` | `refunds:write` | `{ amount }` with an `Idempotency-Key` header |
| `GET /v1/admin/customers` | `customers:read` | `search`, `limit`, `offset` |
| `GET /v1/admin/carts/abandoned` | `customers:read` | `idleHours`, `limit` |
| `GET /v1/admin/analytics` | `analytics:read` | `from`, `to`, `timezone` |
| `GET /v1/admin/settings` | `settings:write` | Store, shipping methods, tax rates, plugins |
| `PATCH /v1/admin/settings` | `settings:write` | `{ name, storefrontUrl, timezone, lowStockThreshold }` |
| `POST /v1/admin/shipping-methods` | `settings:write` | Add a method |
| `PATCH /v1/admin/shipping-methods/:id` | `settings:write` | `{ active }` |
| `PUT /v1/admin/tax-rates` | `settings:write` | `{ country, rateBps }` |
| `GET /v1/admin/webhooks` | `webhooks:write` | Endpoints and event names |
| `POST /v1/admin/webhooks` | `webhooks:write` | `{ url, events }`, returns the secret once |
| `PATCH /v1/admin/webhooks/:id` | `webhooks:write` | `{ active }` |
| `DELETE /v1/admin/webhooks/:id` | `webhooks:write` | Delete with its history |
| `GET /v1/admin/webhook-deliveries` | `webhooks:write` | `endpointId`, `status`, `limit`, `offset` |
| `POST /v1/admin/webhook-deliveries/:id/replay` | `webhooks:write` | Send again |
| `GET /v1/admin/staff` | `staff:write` | Staff list |
| `POST /v1/admin/staff` | `staff:write` | `{ email, password, role }` |
| `PATCH /v1/admin/staff/:id` | `staff:write` | `{ role }` |
| `DELETE /v1/admin/staff/:id` | `staff:write` | Remove |
| `GET /v1/admin/api-keys` | `keys:write` | Keys without their secrets |
| `POST /v1/admin/api-keys` | `keys:write` | `{ kind, name }`, returns the key once |
| `POST /v1/admin/api-keys/:id/revoke` | `keys:write` | Revoke at once |
| `GET /v1/admin/audit` | `audit:read` | Activity log: `limit`, `offset` |

## Server

| Route | What it does |
| --- | --- |
| `GET /health` | Answers `{ status: "ok" }` when the database is reachable |
| `GET /media/:key` | Uploaded image, when the storage provider lets the API serve it |
