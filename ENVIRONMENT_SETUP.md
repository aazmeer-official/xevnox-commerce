# Environment setup

From an empty machine to a running shop, and every setting.

> [!NOTE]
> The packages are ready for npm but not published. Work from this repository. Or make the one file that [installs everything](docs/guide/install.md#until-it-is-on-npm). The `npm install` lines in the guides work after the first release.

## You need

- Node.js 22 or newer
- pnpm 10 (`npm install -g pnpm@10.28.0`)
- PostgreSQL 16. Without one, start it in a container: `docker compose -f docker-compose.dev.yml up -d`. It makes all the databases below, with the user and password `xev`.

## Look at the demo

Three finished shops share one backend. `demo:setup` **wipes** the database it gets, so the name must contain `demo`.

```sh
pnpm install
createdb xevnox_demo
DEMO_DATABASE_URL=postgres://user:password@127.0.0.1:5432/xevnox_demo pnpm demo:setup
pnpm demo
```

| Address | What |
| --- | --- |
| http://localhost:3000 | Taana, clothing, built with Next.js |
| http://localhost:3001 | Kilohertz, electronics, built with React |
| http://localhost:3002 | Nukkar, a general store in plain JavaScript |
| http://localhost:4000/admin | Dashboard. `demo:setup` prints the logins |
| http://localhost:8025 | Every email the shops send |

Payments in the demo are simulated. No money is ever charged.

## Your own shop

```sh
cp .env.example .env          # then put your database address into it
createdb xevnox
pnpm install
pnpm build
pnpm db:migrate
pnpm xevnox create-store "My Shop" pkr Asia/Karachi
ADMIN_PASSWORD='at least 12 characters' pnpm xevnox create-admin you@example.com
pnpm dev
```

`create-store` prints a public and a secret key, once. `pnpm db:seed` is the alternative with a few products in it. `pnpm dev` keeps running: the API is on http://localhost:4000, the dashboard on http://localhost:4000/admin. Check everything in a second window with:

```sh
pnpm xevnox doctor
```

After the release, an empty folder will be enough: `npx xevnox create my-store`. See [Installation](docs/guide/install.md).

## Windows

The server, the shops and the demo use nothing that Windows lacks, and work in folders with spaces in the name. A new project from every template was made, built and bought from on Windows, on a machine of GitHub. The demo and the tests were only run on Linux. Three things are different:

- In PowerShell, a variable is set before the command: `$env:ADMIN_PASSWORD='at least 12 characters'; pnpm xevnox create-admin you@example.com`.
- `createdb` and `psql` are in the `bin` folder of PostgreSQL. The program pgAdmin, which comes with it, can create the user and the databases as well.
- `pnpm ci:local` and the container test need Linux, for example WSL.

## The xevnox command

| Command | Does |
| --- | --- |
| `create <folder>` | Makes a [new shop](docs/guide/new-shop.md) with its server. Only in the package `xevnox` |
| `init` | Writes `.env` and `xevnox.config.mjs` for a new project. Never overwrites |
| `migrate` | Applies missing migrations |
| `seed` | Creates a small demo store and prints its keys |
| `create-store <name> [currency] [timezone]` | Creates an empty store and prints its keys |
| `create-admin <email> [storeId] [role]` | Creates a staff login with the password in `ADMIN_PASSWORD` |
| `reset-password <email>` | Sets a new password, from `ADMIN_PASSWORD`, for a staff login. Two-step sign-in stays |
| `reset-mfa <email>` | Switches off two-step sign-in for somebody who lost the phone and the recovery codes |
| `suspend-store <storeId>`, `activate-store <storeId>` | Closes and opens a shop. Staff can still sign in |
| `doctor` | Checks settings, database and the consistency of all data |
| `dev` | Migrates and starts with development settings and simulated payments |
| `serve` | Starts API, dashboard and background jobs |

## Settings

The server reads environment variables, and a `.env` file in the current folder. Real variables win over the file. An empty value is the same as none. A mistyped value stops the server with a message that names it. `.env.example` lists them all.

| Variable | Meaning |
| --- | --- |
| `DATABASE_URL` | Address of PostgreSQL. Required |
| `DATABASE_POOL_MAX` | Connections per server process, default 10 |
| `NODE_ENV` | `production` on a live server. Anything that is not exactly `development` or `test` is treated as live |
| `PORT`, `HOST` | Default `4000` and `127.0.0.1`. `HOST=0.0.0.0` in a container |
| `PUBLIC_URL` | The address of this API as the internet sees it. Needed for download links, uploaded images and payment pages |
| `CORS_ORIGINS` | Addresses of your shops, separated by commas, without a slash at the end: `https://shop.example`. Browsers on other addresses are refused |
| `TRUST_PROXY` | Number of proxies in front of the server. Empty without one |
| `RATE_LIMIT_MAX` | Requests per minute and visitor, default 300 |
| `RATE_LIMIT_STRICT_MAX` | The same for sign-in, registration, resets, card codes and downloads, default 20 |
| `MEDIA_DIR` | Folder for uploads. Empty turns them off |
| `METRICS_TOKEN` | At least 16 characters. Turns on `GET /metrics` |
| `WORKER` | `off` runs no background jobs on this server |
| `SHUTDOWN_SECONDS` | How long a stopping server may finish its work, default 25 |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe. Several webhook secrets are separated by commas |
| `JAZZCASH_MERCHANT_ID`, `_PASSWORD`, `_INTEGRITY_SALT`, `_ENVIRONMENT`, `_METHODS` | JazzCash. `sandbox` or `production`; `wallet` or `wallet,page` |
| `EASYPAISA_STORE_ID`, `_ACCOUNT_NUMBER`, `_USERNAME`, `_PASSWORD`, `_ENVIRONMENT`, `_METHODS` | Easypaisa. `staging` or `production`; `account` or `account,shop` |
| `RESEND_API_KEY`, `EMAIL_FROM` | Email through Resend. The domain in `EMAIL_FROM` must be verified there |
| `PLATFORM_TOKEN` | At least 32 characters. Turns on accounts, plans and invoices for a [hosted service](docs/operate/hosted.md) |
| `OPERATOR_EMAIL` | Gets an email when daily backups stop |
| `SMTP_HOST`, `_PORT`, `_USER`, `_PASSWORD`, `_FROM`, `_INSECURE` | Email through any mail server |
| `STAFF_MFA` | `required` tries out two-step sign-in in development, where it is `optional`. A live server always asks for it |
| `ENABLE_MOCK_PAYMENTS`, `ALLOW_PRIVATE_WEBHOOKS` | Development only. The server refuses to start with them anywhere else |
| `XEVNOX_CONFIG` | Path of the configuration file, default `xevnox.config.mjs` |

A provider is on when all its values are set. With only some of them the server does not start and names the missing ones. Payment and email accounts belong to the server, not to one store.

## The configuration file

`xevnox.config.mjs` lists plugins. The one in this repository reads the variables above. In a project of your own:

```js
import { stripePlugin } from "@xevnox/commerce-stripe";

export default {
  plugins: [stripePlugin({ secretKey: process.env.STRIPE_SECRET_KEY, webhookSecret: process.env.STRIPE_WEBHOOK_SECRET })],
  onError: (error, info) => console.error(info, error), // For example an error tracker
};
```

## Use the server as a library

```ts
import { buildApp, createPool, migrate } from "@xevnox/commerce-server";

const pool = createPool("postgres://user:password@127.0.0.1:5432/xevnox");
await migrate(pool);
const { app, worker } = await buildApp({ pool, corsOrigins: ["https://shop.example"], publicUrl: "https://api.shop.example", logger: true });
worker.start();
await app.listen({ port: 4000, host: "0.0.0.0" });
```

## SDK options

```ts
import { createCommerce, memoryStorage } from "@xevnox/commerce";

const commerce = createCommerce({
  apiUrl: "https://api.shop.example",
  publicKey: "pk_your_public_key",
  timeoutMs: 10_000, // Default 15 seconds
  retries: 1, // For reads, and for writes that the server recognises when they are repeated. Default 2
  storage: memoryStorage(), // Default localStorage in browsers
  fetch: async (input, init) => {
    // Sees every request and answer, for example to log or to add a header
    const response = await fetch(input, init);
    console.log(response.status, String(input));
    return response;
  },
});
```
