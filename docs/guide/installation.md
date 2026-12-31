# Installation

::: warning Not on npm yet
The packages are prepared for npm but have not been published. For now, work from a copy of the repository. The `npm install` lines below will work after the first release.
:::

## Requirements

- Node.js 22 or newer
- pnpm 10
- PostgreSQL 16

## Set up the backend

```sh
pnpm install
pnpm build
cp .env.example .env
```

Create a database and put its address in `.env`:

```sh
createdb xevnox
```

```ini
DATABASE_URL=postgres://user:password@127.0.0.1:5432/xevnox
```

## Prepare the database

```sh
pnpm db:migrate
pnpm db:seed
```

`db:migrate` applies the files in `packages/server/migrations` that have not run yet. It is safe to run again, and safe to run from two servers at once.

`db:seed` creates a small demo store and prints two keys. They are shown once. For an empty store with your own currency and timezone, use this instead:

```sh
node packages/server/dist/cli.js create-store "My Shop" pkr Asia/Karachi
```

## Start it

```sh
pnpm start
curl http://127.0.0.1:4000/health
```

## Add the SDK to your website

```sh
npm install @xevnox/commerce
# with React
npm install @xevnox/commerce-react
# with Next.js
npm install @xevnox/commerce-next
```

## Or look at the demo first

Three finished storefronts share one backend. This needs a second database whose name contains `demo`; it is wiped every time you set it up.

```sh
createdb xevnox_demo
DEMO_DATABASE_URL=postgres://user:password@127.0.0.1:5432/xevnox_demo pnpm demo:setup
pnpm demo
```

| Address | Store | Built with |
| --- | --- | --- |
| http://localhost:3000 | Taana, clothing | Next.js |
| http://localhost:3001 | Kilohertz, electronics | React and Vite |
| http://localhost:3002 | Nukkar, general store | Plain JavaScript |
| http://localhost:4000/admin | Dashboard | Logins are printed by `demo:setup` |

Demo payments are simulated. No money is charged.
