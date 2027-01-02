# What is XEVNOX Commerce?

XEVNOX Commerce is a backend for online shops, plus the packages you need to talk to it. It has no theme. You write the pages; it handles carts, prices, stock, checkout, payments, gift cards, orders, returns, refunds, customer accounts and emails.

## What you get

| Package | Use it for |
| --- | --- |
| `@xevnox/commerce` | The SDK. Works in any browser framework, or none. `/admin` is for your own servers, `/webhooks` verifies events |
| `@xevnox/commerce-react` | Hooks with loading and error states and a shared cache |
| `@xevnox/commerce-next` | Cached server-side data for the App Router, kept apart from browser code |
| `@xevnox/commerce-server` | The API, admin dashboard, background worker and command line tool |
| `@xevnox/commerce-stripe`, `-jazzcash`, `-easypaisa` | Payments, as plugins. Cash on delivery, bank transfer and gift cards are built in |
| `create-xevnox-app` | [A complete new shop](new-shop.md) with its server, in Next.js, React or plain TypeScript |
| `@xevnox/commerce-smtp` | Email through any mail server. Resend is built in |

New to shops? [Concepts](concepts.md) explains the words. In a hurry to write code? [The tutorial](tutorial.md) goes from an empty page to an order. How it is built: [Architecture](../../ARCHITECTURE.md).

## When it fits

- You are building your own shop and do not want to write checkout, stock and payment logic again.
- You want your data in your own PostgreSQL database.

## When it does not fit yet

- It has not carried real customers, and no payment provider was tried with a real account. Cash on delivery and bank transfer need none. See [Payments](../../PAYMENTS.md#providers).
- One currency per store. No price lists for different customer groups.
- One shipment per order.
- Payment and email accounts belong to the server and are shared by its stores.
- Nobody runs it for you: there is no hosted version you could rent. The [foundation for one](../operate/hosted.md) is in the server. No tax filing either. Tax rates are whatever you enter. Nothing here is tax or legal advice.
