# What is XEVNOX Commerce?

XEVNOX Commerce is a backend for online shops, plus the packages you need to talk to it. It has no storefront theme. You write the pages; it handles carts, prices, stock, checkout, payments, orders, refunds, customer accounts and emails.

## What you get

| Package | Use it for |
| --- | --- |
| `@xevnox/commerce` | The SDK. Works in any browser framework, or none. `/admin` is for your own servers, `/webhooks` verifies events. |
| `@xevnox/commerce-react` | Hooks with loading and error states and a shared cache. |
| `@xevnox/commerce-next` | Cached server-side data for the App Router, kept apart from browser code. |
| `@xevnox/commerce-server` | The API, admin dashboard, background worker and command line tool. |
| `@xevnox/commerce-stripe` | Stripe payments, as a plugin. |

## When it fits

- You are building a custom storefront and do not want to write checkout and stock logic again.
- You want your data in your own PostgreSQL database.

## When it does not fit yet

Version 0.1 has not been used in production. These things are missing today: gift cards, several stock locations, partial shipments, tax on shipping, tax filing, and a hosted cloud version. Tax rates are whatever you type in; nothing here is tax or legal advice.
