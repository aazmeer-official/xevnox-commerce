# A new shop in one command

```sh
npx xevnox create my-store
```

It asks for a template, the currency and the country. Then `my-store` holds two things: `shop`, the website you build, and `server`, the finished commerce server you only configure.

```sh
cd my-store
docker compose up -d     # only without a PostgreSQL of your own
npm run setup            # database, sample products and your login
npm run dev
```

The shop is on http://localhost:3000 and the dashboard on http://localhost:4000/admin. You can buy something at once; the payment is simulated.

| Template | For |
| --- | --- |
| `nextjs` | Product pages rendered on the server, good for search engines |
| `react` | React with Vite |
| `typescript` | No framework. A base for Vue, Svelte or anything else |

All three have products with variants and pictures, categories, search, cart, discount code, checkout, payment, accounts, orders, order tracking and the pages that emails link to. They are made to be changed, so they are short and have one stylesheet.

**What they do not have:** the card form of Stripe, gift cards, returns, reviews and files for sale. The server and the SDK can do all of it, and the three larger [example shops](https://github.com/aazmeer-official/xevnox-commerce/tree/main/examples) show how.

## Not on npm yet

Until it is published, make it yourself from a copy of the repository:

```sh
pnpm install && pnpm build
node scripts/pack.mjs /tmp/xevnox-packages
npx --package /tmp/xevnox-packages/xevnox-0.2.0.tgz xevnox create ~/my-store --packages /tmp/xevnox-packages
```

The project then needs the one package [`xevnox`](install.md). For the separate packages, whose names the other pages use, start `node packages/create-xevnox-app/bin/create-xevnox-app.js` instead of `npx … xevnox create`, with the same options.

The package is copied into the project. `--help` lists all options, and with `--yes` nothing is asked.

Every template is tested like this on every change: packed, installed in an empty folder with npm or pnpm, set up, built, started, and something bought in a real browser.
