# Installation

One package has everything: the server, the dashboard, the SDK, React, Next.js and the payment plugins.

> [!NOTE]
> Version 0.2.0 is a **development preview**. It is not ready for production: no payment or email provider was tried with a real account yet. [What is open](../../project/RELEASE_READINESS.md).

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

## The separate packages

In the repository the same code is also divided into packages, such as `@xevnox/commerce` for only the SDK. **They are not on npm.** Who makes them from the source writes the names like this:

| With `xevnox` | Separate |
| --- | --- |
| `xevnox`, `xevnox/admin`, `/webhooks`, `/platform` | `@xevnox/commerce`, `@xevnox/commerce/admin`, `/webhooks`, `/platform` |
| `xevnox/react` | `@xevnox/commerce-react` |
| `xevnox/next`, `/next/server`, `/next/webhooks` | `@xevnox/commerce-next`, `/server`, `/webhooks` |
| `xevnox/server` | `@xevnox/commerce-server` |
| `xevnox/stripe`, `/jazzcash`, `/easypaisa`, `/smtp` | `@xevnox/commerce-stripe`, `-jazzcash`, `-easypaisa`, `-smtp` |
| `npx xevnox create my-store` | `create-xevnox-app my-store` |

**Use one or the other in a project, not both.** They are two copies that do not know of each other: a hook from one does not find the provider of the other.

**Is it heavier?** To install, yes: the server and its libraries come along. For your visitors, no. Browsers get only what a page imports.

## From the source

For a change that is not released yet, make the package from a copy of the repository. It is one file of about 0.4 MB.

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
