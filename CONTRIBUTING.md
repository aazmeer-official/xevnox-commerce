# Contributing

1. `pnpm install`, then create the databases `xevnox_test` and `xevnox_demo`. `docker compose -f docker-compose.dev.yml up -d` does that too.
2. Make the change with a test. Whatever touches money, stock or permissions needs a test that fails without it.
3. Run `pnpm check && pnpm test`, and `pnpm test:e2e` when a page or the SDK changed.
4. Describe the change for people who use the packages: `pnpm changeset`.

## House rules

- Never trust a price, a total or a payment status from a client.
- Only `Payments.sync` turns money into an order, and only `Payments.settle` changes the state of a refund.
- Call providers, plugins and other networks outside of database transactions. Write down what you are about to do first.
- Every query on store data filters by `store_id`, and every admin route starts with `authorize`.
- Lock in this order: checkout, cart, discount code, variants, gift cards, order counter. For orders: order, payments, refunds.
- Change the database with a new file in `packages/server/migrations`. Never edit one that exists.
- Examples in the documentation are type-checked, and routes, events and settings are compared with the code. `pnpm check` tells you what to update.

## Reporting a security problem

Please do not open a public issue. Contact the maintainer privately.
