# Scope

What this repository is, what is in it, and how it relates to XEVNOX Campus Eats.

## Answer

**This is B: a separate XEVNOX e-commerce project.** It is XEVNOX Commerce, a headless commerce engine. XEVNOX Campus Eats, the ordering platform for a university cafeteria, is **not** in this repository and has not evolved into it.

How that was checked on 1 January 2027:

| Looked at | Found |
| --- | --- |
| All project files, for campus, cafeteria, kitchen, cashier, student, seat and QR | Nothing that belongs to such a system. The words appear as a product category ("kitchen") and in one comment about shared networks |
| Every commit, from the first | The first commit already is the commerce engine. Nothing was ever removed that belonged to Campus Eats |
| The original project prompt with its 34 sections | Describes XEVNOX Commerce only. It does not mention Campus Eats |
| Packages, tables and routes | Shops, products, orders. No menu, seat, kitchen or collection code |

So nothing was discarded or replaced, and nothing here should be read as an implementation of Campus Eats.

## Products

| Product | Here? | What it is |
| --- | --- | --- |
| **XEVNOX Commerce** | Yes | The engine: API, dashboard, SDK, framework packages, payment and email plugins |
| **Taana** | Yes, `examples/nextjs-store` | Clothing store, Next.js. Shows the engine in use |
| **Kilohertz** | Yes, `examples/react-store` | Electronics store, React |
| **Nukkar** | Yes, `examples/vanilla-js-store` | General store, plain JavaScript |
| **XEVNOX Campus Eats** | No | A project of its own, kept elsewhere |

The three stores share one backend, each with its own store id, keys, products, customers, staff and look.

| Feature | Engine and dashboard | Taana | Kilohertz | Nukkar |
| --- | :-: | :-: | :-: | :-: |
| Catalogue, search, variants, stock | yes | yes | yes | yes |
| Collections | yes | yes | yes | yes |
| Comparing products | | | yes | |
| Cart, coupons, shipping, tax, checkout | yes | yes | yes | yes |
| Simulated payment, bank transfer, wallets with fields | yes | yes | yes | yes |
| Stripe's form | yes | yes | yes | yes |
| Gift cards: buy, pay with, check, save | yes | yes | yes | yes |
| Files for sale | yes | yes | yes | yes |
| Accounts, orders, tracking without account, returns, reviews | yes | yes | yes | yes |

## What earlier phases made

1. **Phase 1 and 2:** engine, SDK, simulated payments, Stripe adapter, orders, stock, coupons, customers, emails, dashboard, staff login.
2. **Phase 3:** React and Next.js packages, the three stores, documentation site, analytics, outgoing webhooks, plugins, roles, shipments, promotions. Its report claimed 223 of 225 tasks, with gift cards missing and the Docker image not built.
3. **This phase:** several payments per order, gift cards, stored provider messages and crash recovery, reconciliation, JazzCash, Easypaisa, bank transfer, SMTP, returns, reviews, files for sale, locations, zones, regional taxes, own roles, reports with CSV, plugin permissions, a security audit, a load test and what it showed, containers that were really run, and these documents. [Release notes](RELEASE_NOTES.md) has the details.

4. **After a second review:** the [findings](SECURITY.md#found-by-the-second-review), two-step sign-in for staff, and daily encrypted backups.

5. **The ecosystem:** the project generator, categories as a tree, limited keys, descriptions for programs and AI assistants, and a foundation for a hosted service. [Module status](project/MODULE_STATUS.md) has every module.

## What is not finished

The full list with evidence is in the [master checklist](MASTER_CHECKLIST.md). This needs something from outside:

| Open | Needs |
| --- | --- |
| A real payment with Stripe, JazzCash and Easypaisa | Accounts and keys, see [Payments](PAYMENTS.md#set-up-a-provider) |
| A real email through Resend | An API key and a verified domain |
| Base images pinned to exact versions | One run of `scripts/pin-images.mjs` on a machine that can reach Docker Hub |
| Publishing to npm | The `@xevnox` organisation and a decision |
| A security review by an independent expert | A person other than the author. The review of 1 January 2027 was made by an AI assistant that read the source and did not run it |

**Named in the original prompt for later, and not built:** PayPal, other international gateways, subscription plans for products. A hosted version has a [foundation](docs/operate/hosted.md) and cannot collect money. Each gateway would be a plugin like the one for Stripe.

**Left out, and in no list of requirements:** cash on delivery and wishlist (an order here exists only when its money is confirmed), several shipments for one order, several currencies or customer groups per store.

## If Campus Eats should use this engine

Nothing forces that, and no code was prepared for it. What the engine could take over: products as the menu, carts, checkout, coupons, stock, reviews, staff roles, reports, and payments with JazzCash, Easypaisa, bank transfer and cards, including everything about duplicate webhooks and refunds.

What it does not have and Campus Eats needs: seats and tables, opening and preparation times, a kitchen and a cashier screen, live updates, single-use QR codes for collection. They would be a module or a service of their own that listens to `order.paid`, with the code marked as used by one atomic statement, so that two cashiers can never both succeed.

**Two things to decide first.** Campus Eats is planned with MongoDB, this engine needs PostgreSQL. Keeping orders in both would create two sources of truth, so one of them has to own orders and payments. And the two projects should stay two repositories: one is a product for developers, the other an app for one university.
