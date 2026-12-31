# Configuration

`xevnox serve` reads environment variables, and a `.env` file in the current folder. Real environment variables win over the file.

| Variable | Meaning |
| --- | --- |
| `DATABASE_URL` | PostgreSQL address. Required. |
| `NODE_ENV` | `production` on a live server. Mock payments need exactly `development` or `test`. |
| `PORT`, `HOST` | Default `4000` and `127.0.0.1`. Use `HOST=0.0.0.0` in a container. |
| `CORS_ORIGINS` | Comma-separated storefront origins, for example `https://shop.example`. Browsers on other origins are refused. |
| `TRUST_PROXY` | Number of proxies in front of the server, or their addresses. See [Deployment](/operate/deployment). |
| `RATE_LIMIT_MAX` | Requests per minute per IP address. Default 300. |
| `MEDIA_DIR`, `PUBLIC_URL` | Folder for uploaded images, and this server's public address. Leave `MEDIA_DIR` empty to turn uploads off. |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Both turn Stripe on, through `xevnox.config.mjs`. |
| `RESEND_API_KEY`, `EMAIL_FROM` | Both turn email sending on. In development, emails are printed to the console otherwise. |
| `ENABLE_MOCK_PAYMENTS` | `true` allows simulated payments. The server refuses to start with it unless `NODE_ENV` is `development` or `test`. |
| `ALLOW_PRIVATE_WEBHOOKS` | `true` lets webhooks reach `http` and local addresses. Same restriction. |
| `XEVNOX_CONFIG` | Path of the config file. Default `xevnox.config.mjs`. |

## The config file

Plugins are listed in `xevnox.config.mjs`:

```js
import { stripePlugin } from "@xevnox/commerce-stripe";

export default {
  plugins: [stripePlugin({ secretKey: process.env.STRIPE_SECRET_KEY, webhookSecret: process.env.STRIPE_WEBHOOK_SECRET })],
};
```

## Using the server as a library

```ts
import { buildApp, createPool, migrate } from "@xevnox/commerce-server";

const pool = createPool("postgres://user:password@127.0.0.1:5432/xevnox");
await migrate(pool);
const { app, worker } = await buildApp({ pool, corsOrigins: ["https://shop.example"], logger: true });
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
  retries: 1, // Only for reads. Writes are never repeated automatically. Default 2
  storage: memoryStorage(), // Default localStorage in browsers
});
```
