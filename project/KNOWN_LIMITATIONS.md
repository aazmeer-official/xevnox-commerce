# Known limitations

What the software cannot do, or not fully. What only needs somebody's account or decision is in [EXTERNAL_BLOCKERS.md](EXTERNAL_BLOCKERS.md). The security side is in [SECURITY_REVIEW.md](SECURITY_REVIEW.md).

## Shop

- One currency per store, and the same prices for everybody.
- One shipment per order.
- Discount codes can be limited in number per customer, but not to certain customers.
- Tags cannot be renamed everywhere at once.
- Abandoned carts are listed. No reminder is sent.
- [Cash on delivery](../PAYMENTS.md#cash-on-delivery) has no fee of its own, and the cash is booked order by order: no courier's payout list can be read in.
- No PayPal and no subscriptions for products.
- Emails, dashboard and invoices are in English. The invoice is a page to print, not an electronic invoice for a tax office.
- Carriers have no ready adapters. They report through the admin API.

## Starter and SDK

- The templates have no card form for Stripe, no gift cards, returns, reviews or files for sale. The [examples](https://github.com/aazmeer-official/xevnox-commerce/tree/main/examples) have.
- Tried with npm and pnpm on Linux. Yarn is an option that nobody has tried, and so are Windows and macOS.
- Node.js 22 or newer. There are no separate CommonJS files; `require()` works.
- Nobody outside has used the SDK yet, so its names may still change before 1.0.

## Hosted service

See [what is missing](../docs/operate/hosted.md#what-is-missing). The largest gap: payment and email accounts belong to the server and not to each store.

## Operation

- Plugins run inside the server. Install only what you trust.
- The general request limit is counted per server process.
- Migrations only go forward. To go back, restore the backup.
- Uploads are on one disk unless you write a storage plugin.
- Measured on one small machine for minutes, not for days and not with several servers under load.
