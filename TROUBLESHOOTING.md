# Troubleshooting

Start with `node packages/server/dist/cli.js doctor`, or `docker compose run --rm api doctor`. It finds most of what is listed here. Every error message shown to a customer has an id; search the server's log for it.

## Start

**`DATABASE_URL is required`.** There is no `.env` in the folder you are in, or it has no address.

**`Mock payments need NODE_ENV to be "development" or "test"`.** On purpose. Set `NODE_ENV=development` on your own machine. On a live server turn `ENABLE_MOCK_PAYMENTS` off.

**`Also set STRIPE_WEBHOOK_SECRET, or leave out STRIPE_SECRET_KEY`.** A provider needs all its values or none.

**`Plugin "...": invalid configuration`.** The message names the field. It never prints the value.

**`UNAVAILABLE: Database migrations are missing`**, or `/health` answers 503. Run `migrate`.

**`... was changed after it had been applied`.** Somebody edited an old migration file. Put it back and write a new one.

## Requests

**"blocked by CORS policy" in the browser.** Add the shop's address to `CORS_ORIGINS`, exactly as in the address bar and without a path, and restart. `http://localhost:3000` and `http://127.0.0.1:3000` are different.

**`UNAUTHORIZED` on every call.** The key is wrong, revoked or from another database. Compare its last four characters with the API keys page.

**`FORBIDDEN: A secret key is required`.** An admin route was called with a public key. Use `createAdmin` on a server.

**`FORBIDDEN: This action needs the ... permission`.** The role lacks it. An owner can change roles on the Staff page.

**`STORE_SUSPENDED`.** The shop was closed with `suspend-store`. Open it with `activate-store`.

**`RATE_LIMITED` for everybody at once.** The server is behind a proxy and `TRUST_PROXY` is not set, so all visitors share one address. Or a Next.js shop renders its pages on one server: raise `RATE_LIMIT_MAX`.

## Checkout and payment

**`PRICE_CHANGED`.** Prices, tax or discounts moved since the customer looked. Show the new quote and ask again.

**`VALIDATION_ERROR: Payment provider "..." is not configured`.** It is not in the configuration, is switched off for this store, or does not take the store's currency. `commerce.store.get()` lists what is offered.

**"This payment method does not work at the moment" in the shop.** The provider refused the request or could not be reached. The reason is in the server's log, in a line with `Payment provider`. Most often a key is wrong: run `doctor`, which asks Stripe whether the key works.

**The customer paid but there is no order.** Open the payment in the dashboard and press Sync, or wait: the server asks by itself, and every day for the last three days. If it stays like this, look at the payment's messages. `The provider reported a different amount` means exactly that. Compare it at the provider before you do anything else.

**Stripe webhooks answer 401.** The signing secret belongs to another endpoint, or something in front changes the body. Also check that test events go to a server with a test key.

**A refund stays `pending`.** For JazzCash, Easypaisa and bank transfers it waits for a person: send the money, then confirm it under Payments. With Stripe it can take days for some banks. After a week the store gets an email.

**An order stays `cancelling`.** Its refund is not confirmed yet. It ends by itself.

**Stock looks too low.** Compare "on hand" and "reserved" on the product page. Reserved items belong to open checkouts and come back after 30 minutes, for bank transfers after two days. That needs a running worker.

**A gift card "cannot be used".** The form gives this one answer for wrong, blocked and not activated cards. Staff see the real reason on the Gift cards page.

## Emails and webhooks

**Emails do not arrive.** In development they are printed to the terminal, in the demo they are on http://localhost:8025. On a live server the log says `No email provider configured` if that is the reason. `failed` in the `emails` table means five attempts were refused; the reason is in the log. With Resend, the domain in `EMAIL_FROM` must be verified.

**Links in emails lead nowhere.** Set the shop's address in the settings. A shop made of files needs the rule from [Deployment](DEPLOYMENT.md#the-shops).

**A webhook stays `pending`.** Open the Webhooks page and read the last result. `Host resolves to a private address` means the target is not public. For local work set `ALLOW_PRIVATE_WEBHOOKS=true` with `NODE_ENV=development`.

**A webhook was switched off.** Ten deliveries in a row were lost. Switch it on again and send the failed ones from the list.

## Next.js

**`'server-only' cannot be imported from a Client Component`.** A file with `"use client"` imports `@xevnox/commerce-next/server`. Load the data in a server component and pass it down, or use a hook.

**Old products on the page.** Pages are cached for 60 seconds. The [webhook handler](docs/integrations/nextjs.md#refresh-at-once-when-the-store-changes) refreshes them at once.

## Docker

**`POSTGRES_PASSWORD` was changed and nothing connects.** The password is set when the database is created. Change it inside as well: `docker compose exec db psql -U xevnox -c "ALTER USER xevnox PASSWORD '...'"`.

**Docker cannot download `node:22-slim`.** Your network blocks Docker Hub. Name a mirror: `NODE_IMAGE=registry.example.com/node:22-slim docker compose build`.

## Tests

**`connection refused` in every test.** PostgreSQL is not running, or `TEST_DATABASE_URL` points elsewhere. The tests **empty** that database.

**The Stripe contract tests are skipped.** They need `stripe-mock`: set `STRIPE_MOCK=127.0.0.1:12111`.
