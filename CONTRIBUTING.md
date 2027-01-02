# Contributing

1. `pnpm install`, then create the databases `xevnox_test` and `xevnox_demo`. `docker compose -f docker-compose.dev.yml up -d` does that too.
2. Make the change with a test. Whatever touches money, stock or permissions needs a test that fails without it.
3. Run `pnpm check && pnpm test`, and `pnpm test:e2e` when a page or the SDK changed.
4. Describe the change for people who use the packages: `pnpm changeset`.

## House rules

- Never trust a price, a total or a payment status from a client.
- Only `Payments.sync` turns money into an order. Cash on delivery is the one exception: `Payments.start` places the order, and only `Payments.collectCash` calls it paid. Only `Payments.settle` changes the state of a refund.
- Call providers, plugins and other networks outside of database transactions. Write down what you are about to do first.
- Every query on store data filters by `store_id`, and every admin route starts with `authorize`.
- Lock in this order: checkout, cart, discount code, variants, gift cards, order counter. For orders: order, payments, refunds.
- Change the database with a new file in `packages/server/migrations`. Never edit one that exists.

## Writing documentation

- Write for somebody who sees it for the first time. Short sentences, plain words, and say what to do before why.
- Say what does not work and what was not tried. Nobody is helped by a page that hopes.
- Examples in `ts` blocks are compiled, and routes, events and settings are compared with the code. `pnpm check` tells you what to update.
- `docs/reference` is made from the comments above the methods: change them there, then run `node scripts/reference.mjs`. A method without a comment is an error.
- The [tutorial](docs/guide/tutorial.md) is built and bought from by `tests/e2e/tutorial.spec.ts`, from the code on the page.
- After a change of the dashboard, take the pictures of the handbook again with `scripts/docs-pictures.mjs`, and change both languages.
- A new page needs a place in `docs/README.md` and in the menu, `docs/.vitepress/config.mts`.

## Reporting a security problem

Please do not open a public issue. Contact the maintainer privately.
