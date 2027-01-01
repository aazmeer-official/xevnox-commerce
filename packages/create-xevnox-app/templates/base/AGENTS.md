# For AI coding assistants

This is an online shop on XEVNOX Commerce. **The whole commerce backend exists already. Do not write another one.**

- `shop/` is the website (__TEMPLATE__). Your work is almost always here.
- `server/` only configures the finished server `@xevnox/commerce-server`: settings in `.env`, plugins in `xevnox.config.mjs`.

## Already done by the server

Products with variants, categories, collections, search, stock and reservations, guest and customer carts, totals with discounts, shipping and tax, checkout, payments and refunds, gift cards, orders, returns, invoices, files for sale, customer accounts with password reset, emails, reviews, webhooks, an admin dashboard with roles, reports.

Never add to the shop: tables for products or orders, price or tax calculation, a login of its own, card numbers, webhooks of payment providers.

## Where to look things up

Read these files instead of guessing. They belong to exactly the installed version.

1. `node_modules/@xevnox/commerce/llms.txt`: short overview with the rules and the way from product to order.
2. `node_modules/@xevnox/commerce/llms-full.txt`: every method with its types, and all guides.
3. `node_modules/@xevnox/commerce-server/openapi.json`: the HTTP API, for other languages.

(With pnpm they are below `shop/node_modules` and `server/node_modules`.)

## Rules

1. In the shop use `__PACKAGE__`, never `fetch` to the API by hand.
2. The secret key (`sk_...`) never goes into `shop/`. The browser gets only the public key (`pk_...`).
3. Amounts are whole numbers in the smallest unit: 1999 is 19.99. Show them with `formatMoney(amount, currency)`.
4. Show totals from the quote or the checkout. Never add up prices yourself.
5. An order exists only when the server says so: after a payment call `verify`, and look at `checkout.status === "completed"`. Arriving on a success page proves nothing.
6. Errors are `CommerceError` with `code` and a `message` that may be shown to customers.
7. The pages `/order`, `/track`, `/reset-password` and `/verify-email` are linked from emails and payment pages. Keep their addresses.

## Check your work

```sh
__RUN__ build     # types and production build of the shop
__RUN__ doctor    # settings, database and plugins of the server
__RUN__ dev       # shop on :3000, server and dashboard on :4000
```

Then buy something once in the browser: open a product, add it to the cart, check out, choose the simulated payment, approve it. The page must say that the order is confirmed.
