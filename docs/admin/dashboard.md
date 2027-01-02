# Admin dashboard

The server serves it at `/admin`. This page is for developers and owners: logins, roles and keys. The daily work, with pictures, is in the [handbook](../handbook/README.md). Create the first login on the command line:

```sh
ADMIN_PASSWORD='at least 12 characters' pnpm xevnox create-admin you@example.com
```

With more than one store, add the store id and a role: `create-admin you@example.com store_... manager`.

| Page | For |
| --- | --- |
| Overview | Sales, conversion, best sellers, low stock |
| Orders, Returns | Ship, book cash on delivery, cancel, refund, notes, history, invoice |
| Payments | Payments and refunds with every message from the provider, bank transfers to confirm, payouts to send, daily comparison |
| Gift cards | Create, block, correct, replace a code, ledger |
| Products, Collections, Stock, Discounts, Reviews | The catalogue |
| Customers | Profile, orders, tax exemption, block, export, delete |
| Reports | 15 reports, on screen and as CSV |
| Webhooks, Plugins, API keys, Staff, Activity, Settings | The rest |

Somebody who forgot the password gets a link by email from the sign-in page, or you set a new one with `ADMIN_PASSWORD=... pnpm xevnox reset-password you@example.com`. Neither goes around two-step sign-in.

On a live server, people who can move money or hand out rights then set up two-step sign-in: they scan a QR code with an authenticator app and get ten recovery codes. Refunds, keys, staff and bank details also ask for the password again, a quarter of an hour after it was last typed. A lost phone is reset by another owner on the page **Staff**, or with `pnpm xevnox reset-mfa you@example.com`.

## Roles

| Can | Support | Manager | Owner | Permission |
| --- | :-: | :-: | :-: | --- |
| See products, orders, payments, gift cards and customers | yes | yes | yes | `catalog:read`, `orders:read`, `payments:read`, `gift_cards:read`, `customers:read` |
| Ship orders | yes | yes | yes | `orders:fulfil` |
| Handle returns, approve reviews | yes | yes | yes | `returns:write`, `reviews:write` |
| Edit products and stock | | yes | yes | `catalog:write` |
| Discounts | | yes | yes | `discounts:write` |
| Cancel orders and send refunds | | yes | yes | `orders:cancel`, `refunds:write` |
| Confirm bank transfers, book cash on delivery, run the comparison with the provider | | yes | yes | `payments:write` |
| Create and change gift cards | | yes | yes | `gift_cards:write` |
| Change, block and delete customers | | yes | yes | `customers:write` |
| Numbers and reports | | yes | yes | `analytics:read` |
| Settings, shipping, taxes | | | yes | `settings:write` |
| Webhooks, plugins | | | yes | `webhooks:write`, `plugins:write` |
| Staff and roles, API keys | | | yes | `staff:write`, `keys:write` |
| Activity | | | yes | `audit:read` |

On the Staff page an owner can make other roles out of these permissions. Nobody can give away a permission they do not have themselves.

The server checks the permission on every request; the dashboard only hides what would be refused. Changing a role or removing a person takes effect at once. A store always keeps one owner.

## API keys

Public keys (`pk_`) go in shops, secret keys (`sk_`) on your servers. A new key is shown once, afterwards only its last four characters. To change a key, create a new one, switch your site over, then revoke the old one.

Give a key only the rights it needs, and an end if it is for a limited time: a courier that reports deliveries needs `orders:read` and `orders:fulfil`, nothing else. The page shows when each key was last used, so you can find those that nobody needs any more.

A secret key for which you choose no rights can do everything an owner can, except manage staff and API keys, change the bank details, and move a shop address that is already set.

## Activity

The Activity page shows who changed what: products, stock, orders, refunds, gift cards, settings, staff and keys. The log cannot be edited, not even with SQL.
