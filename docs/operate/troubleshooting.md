# Troubleshooting

### The browser says "blocked by CORS policy"

Add the storefront's origin to `CORS_ORIGINS`, exactly as in the address bar without a path, and restart. `http://localhost:3000` and `http://127.0.0.1:3000` are different origins.

### `Mock payments need NODE_ENV to be "development" or "test"`

That is on purpose. Set `NODE_ENV=development` on your own machine. On a real server, turn `ENABLE_MOCK_PAYMENTS` off.

### `UNAUTHORIZED` on every call

The key is wrong, revoked, or from another database. Seeding again makes new keys and does not change old ones. Look at the last four characters on the API keys page.

### `FORBIDDEN: A secret key is required`

You called an admin route with a public key. Use `createAdmin` on a server.

### `CONFLICT: This cart already has an open checkout`

The checkout was made by another device or without the SDK. Cancel it, or wait until it expires after 30 minutes.

### The customer paid but there is no order

Call `payments.verify`, or resend the event from Stripe's dashboard; both are safe to repeat. A lost webhook also repairs itself: when the checkout expires after 30 minutes, the server asks the provider one last time. If nothing helps, search the log for `Amount mismatch` or `Unknown payment reference`.

### Stock looks too low

Compare `onHand` and `reserved` on the product page of the dashboard. Reserved items belong to open checkouts and come back when those expire. That needs a running worker, which `serve` starts.

### Emails do not arrive

In development they are printed to the console. In production, check the two Resend variables, then the `emails` table: `failed` means five attempts were refused, and the reason is in the log.

### A webhook stays `pending`

Open the Webhooks page and read the last result. `Host resolves to a private address` means the target is not public; for local work set `ALLOW_PRIVATE_WEBHOOKS=true` with `NODE_ENV=development`.

### Next.js: `'server-only' cannot be imported from a Client Component`

A file with `"use client"` imports `@xevnox/commerce-next/server`. Load the data in a server component and pass it down, or use a hook.

### Next.js shows old products

Pages are cached for 60 seconds. Set up the [webhook handler](/integrations/nextjs#refresh-at-once-when-the-store-changes) for instant updates.

### `RATE_LIMITED` for everybody at once

The server is behind a proxy and `TRUST_PROXY` is not set, so all visitors share one address.
