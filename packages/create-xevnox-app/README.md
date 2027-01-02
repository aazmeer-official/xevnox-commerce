# create-xevnox-app

Creates an online shop together with its own [XEVNOX Commerce](https://github.com/aazmeer-official/xevnox-commerce) server.

```sh
npx create-xevnox-app my-store
```

The package [xevnox](https://github.com/aazmeer-official/xevnox-commerce/tree/main/packages/xevnox) has the same as `npx xevnox create my-store`, and its projects need one package instead of several.

It asks for a template, the currency and the country, writes the files and installs the packages. Products, cart, checkout, accounts, orders and a dashboard work at once, with simulated payments.

| Template | |
| --- | --- |
| `nextjs` | Next.js with pages rendered on the server |
| `react` | React with Vite |
| `typescript` | TypeScript without a framework, a base for Vue, Svelte or anything else |

Everything can also be given as an option, for example in a script:

```sh
npx create-xevnox-app my-store --template react --currency pkr --country PK --pm pnpm --yes
```

`--help` lists all of them. Existing folders are never changed. Node.js 22 and PostgreSQL 16 are needed.

**Not on npm.** There it is `npx xevnox create my-store`. Run this one from the repository, with the packages made there:

```sh
pnpm build && node scripts/pack.mjs /tmp/xevnox-packages
node packages/create-xevnox-app/bin/create-xevnox-app.js ~/my-store --packages /tmp/xevnox-packages
```
