# Security

This page lists what the software does and what is left to you. It has automated tests for the points below but **has not had an independent security audit** and claims no certification.

## What is enforced

- Prices, discounts, tax and stock are calculated on the server. Requests with unknown fields, such as a price, are refused.
- An order needs a payment that the provider confirms, with the same amount and currency.
- Passwords are hashed with scrypt and a random salt. Session, cart, reset and API key tokens are stored only as hashes.
- Reset links work once, for one hour, and sign out every device. Verification links work once, for 24 hours.
- Sign-in attempts are limited to 10 per address and email in 15 minutes, resets to 5 per email per hour, and wrong coupon guesses to 30 in 10 minutes.
- Every admin route checks a permission on the server. Tests call each one without a login and with a public key.
- All queries use parameters. Every row is tied to its store by foreign keys.
- Errors sent to clients contain no internals. Tokens are removed from logs.
- Uploaded images are recognised by their content. SVG is refused.
- Webhook targets on private networks are refused at connection time.

## CSRF

The API does not use cookies. Every token is sent in a header that a foreign website cannot add, so cross-site request forgery does not apply. If you put a session in a cookie in your own server, you need CSRF protection there.

## What you must do

- Keep secret keys (`sk_`) on servers. The SDKs refuse them in browsers, but cannot stop you from pasting one into a page.
- The customer's session token is in `localStorage`. A script injected into **your storefront** could read it, so escape all output and set a Content Security Policy.
- Webhook secrets are stored readable in the database, because the server signs with them. Protect the database and its backups.
- Plugins have full access. See [Plugins](/extend/plugins#trust).
- Run `pnpm audit --prod` regularly and install updates.

## If a key leaks

Create a new key on the API keys page, switch over, revoke the old one, and look through the Activity page.
