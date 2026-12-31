# XEVNOX Commerce (v0.1, core slice)

Headless commerce backend and TypeScript SDK. You build the UI; the server owns prices, stock, payments and orders.
Not published to npm. Not yet used in production.

## Run locally

Needs Node 22+, pnpm and PostgreSQL 16.

    pnpm install && pnpm build
    export DATABASE_URL=postgres://user:pass@127.0.0.1:5432/xevnox
    pnpm db:migrate
    pnpm db:seed          # prints pk_ and sk_ keys once
    ENABLE_MOCK_PAYMENTS=true pnpm start
    PUBLIC_KEY=pk_... node examples/quickstart.mjs

Tests use a separate database that they **wipe**: `TEST_DATABASE_URL=... pnpm test`.

## Layout

    packages/server          API, domain logic, SQL migrations, CLI (migrate, seed, serve)
    packages/commerce        Storefront SDK (+ /admin for server-side code)
    packages/commerce-stripe Stripe adapter

## Storefront

    const commerce = createCommerce({ apiUrl, publicKey });
    await commerce.products.list({ category: "apparel" });
    await commerce.cart.add(variantId, 2);
    const checkout = await commerce.checkout.create({ email, shippingAddress, shippingMethodId });
    const payment = await commerce.payments.create({ checkoutId: checkout.id, provider: "stripe" });
    // confirm payment.clientSecret with Stripe.js, then:
    await commerce.payments.verify(checkout.id);

Money is always in integer minor units. Errors are `CommerceError` with `code` and `status`.

## Stripe

Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`. Point a webhook at `/webhooks/stripe` with events
`payment_intent.succeeded`, `payment_intent.canceled`, `payment_intent.payment_failed`, `refund.updated`, `refund.failed`.

## Admin dashboard

    ADMIN_PASSWORD='at least 12 characters' node packages/server/dist/cli.js create-admin you@example.com

Then open `/admin`. Covers overview, products, orders, refunds and coupons. One owner role only.

## Email

Order, refund, verification and password reset emails are queued in the database and retried up to 5 times.
Set `RESEND_API_KEY` and `EMAIL_FROM` to send. In development they print to the console.
Set the link target with `PATCH /v1/admin/settings {"storefrontUrl": "https://..."}`.

## Payment rules

1. Checkout snapshots prices and reserves stock for 30 minutes.
2. An order is created only after the server asks the provider and sees `succeeded` with a matching amount.
3. Row locks plus one-order-per-checkout make repeated webhooks harmless.
4. Money arriving after expiry creates the order if stock remains, otherwise it is refunded.

## Deploy

`POSTGRES_PASSWORD=... docker compose up --build`. Put it behind HTTPS. Behind a proxy, configure Fastify
`trustProxy` first, otherwise all clients share one rate limit. The rate limiter is per process.

## Not built yet

- Docs site, React and Next.js packages, example storefront UIs, Playwright tests in the repo
- Account deletion, saved addresses, staff roles, editing variants, images or settings in the dashboard, charts
- SMTP, payment failure and low stock emails, outgoing webhooks, analytics, plugin system (payment and email providers are pluggable)
- Cart merge and recovery, collections, tags, automatic promotions, gift cards, product-specific discounts
- Multiple stock locations, shipment records, weight based shipping, shipping tax, invoices
- API key rotation, npm publishing setup, lint, CommonJS builds, Redis

Tax rates are whatever you configure. This makes no tax or legal compliance claim.
