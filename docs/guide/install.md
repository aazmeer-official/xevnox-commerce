# Installation

One package has everything: the server, the dashboard, the SDK, React, Next.js and the payment plugins.

> [!NOTE]
> It is ready for npm but not published. Until then, [make the file yourself](#until-it-is-on-npm); it installs in the same way.

## Which way?

| You have | Do |
| --- | --- |
| Nothing yet | `npx xevnox create my-store`. [A new shop](new-shop.md) |
| A website, and want a shop in it | `npm install xevnox`, then the two parts below |
| A website, and a server that runs elsewhere | `npm install xevnox`, then only [the website](#the-website) |

You need Node.js 22. The server also needs PostgreSQL 16.

## The server

```sh
mkdir server && cd server
npx xevnox init        # writes .env and xevnox.config.mjs
# now put the address of your database into .env
npx xevnox migrate
npx xevnox seed        # a small store with a few products. Prints its keys, once
ADMIN_PASSWORD='at least 12 characters' npx xevnox create-admin you@example.com
npx xevnox dev
```

The API is on http://localhost:4000 and the dashboard on http://localhost:4000/admin. For an empty store use `create-store "My Shop" pkr Asia/Karachi` instead of `seed`. [All commands and settings](../../ENVIRONMENT_SETUP.md#the-xevnox-command).

## The website

```ts
import { createCommerce } from "xevnox";

export const shop = createCommerce({ apiUrl: "http://localhost:4000", publicKey: "pk_your_public_key" });
```

Go on with the [quick start](quick-start.md), [React](../integrations/react.md) or [Next.js](../integrations/nextjs.md).

## Names in the examples

The same code also exists as separate packages, for a website that should not install a server. The other pages use their names. With the one package, write it like this:

| In the examples | With `xevnox` |
| --- | --- |
| `@xevnox/commerce` | `xevnox` |
| `@xevnox/commerce/admin`, `/webhooks`, `/platform` | `xevnox/admin`, `/webhooks`, `/platform` |
| `@xevnox/commerce-react` | `xevnox/react` |
| `@xevnox/commerce-next`, `/server`, `/webhooks` | `xevnox/next`, `/next/server`, `/next/webhooks` |
| `@xevnox/commerce-server` | `xevnox/server` |
| `@xevnox/commerce-stripe`, `-jazzcash`, `-easypaisa`, `-smtp` | `xevnox/stripe`, `/jazzcash`, `/easypaisa`, `/smtp` |
| `npx create-xevnox-app my-store` | `npx xevnox create my-store` |

**Use one or the other in a project, not both.** They are two copies that do not know of each other: a hook from one does not find the provider of the other.

**Is it heavier?** To install, yes: the server and its libraries come along. For your visitors, no. Browsers get only what a page imports.

## Until it is on npm

Make the file from a copy of the repository. It is one file of about 0.4 MB, and its libraries come from npm as usual.

```sh
git clone https://github.com/aazmeer-official/xevnox-commerce.git
cd xevnox-commerce && pnpm install && pnpm build
node scripts/pack.mjs /tmp/xevnox
```

Then, anywhere:

```sh
# in a project you have
npm install /tmp/xevnox/xevnox-0.2.0.tgz

# a new shop
npx --package /tmp/xevnox/xevnox-0.2.0.tgz xevnox create my-store --packages /tmp/xevnox
```
