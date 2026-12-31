# Contributing

1. `pnpm install`, then create the databases `xevnox_test` and `xevnox_demo`.
2. Make the change with a test. Anything that touches money, stock or permissions needs a test that fails without it.
3. Run `pnpm check && pnpm test`, and `pnpm test:e2e` when a page or the SDK changed.
4. Run `pnpm changeset` and describe the change for people who use the packages.

## House rules

- Never trust a price, total or payment status from a client.
- Only `Payments.reconcile` creates orders, only `applyRefund` changes a refund.
- Call providers, plugins and other networks outside database transactions.
- Every query on store data filters by `store_id`.
- Change the database with a new file in `packages/server/migrations`. Never edit one that has been released.
- Documentation examples are type-checked. If you change an API, `pnpm check` tells you which pages to update.

## Reporting a security problem

Please do not open a public issue. Contact the maintainer privately.
