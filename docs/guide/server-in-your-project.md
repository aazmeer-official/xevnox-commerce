# The server in your own project

[`xevnox create`](new-shop.md) makes all of this for you. This page is for adding the server to a project that exists, and for scripts that set it up. Everything needed is here; no source has to be read.

## Three files

Install `@xevnox/commerce-server` and `@xevnox/commerce`, or the one package `xevnox`, which is [both](install.md#names-in-the-examples). Then make a folder `server` with these.

**`.env`** holds settings and secrets. Git must ignore it.

```ini
NODE_ENV=development
DATABASE_URL=postgres://user:password@127.0.0.1:5432/my_shop
PORT=4000
PUBLIC_URL=http://localhost:4000
CORS_ORIGINS=http://localhost:3000
MEDIA_DIR=./media
```

- `CORS_ORIGINS` names the addresses of the website. Without the right one the browser refuses every answer.
- Simulated payments need `NODE_ENV=development`. `xevnox dev` switches them on; with `xevnox serve` also set `ENABLE_MOCK_PAYMENTS=true`. On a live server they are refused.
- A visitor may send 300 requests a minute, and 20 to sign in, register and the like. In automatic tests everybody has the same address, so raise `RATE_LIMIT_MAX` and `RATE_LIMIT_STRICT_MAX` there.
- `HOST` is `127.0.0.1` unless you set it.

**`xevnox.config.mjs`** lists plugins for payments and email. `export default { plugins: [] };` is enough to begin with. Emails are then printed to the terminal.

**`setup.mjs`** fills an empty database:

```ts
import { createAdmin } from "@xevnox/commerce/admin";
import { buildApp, createAdminUser, createPool, createStore, migrate } from "@xevnox/commerce-server";

process.loadEnvFile(new URL(".env", import.meta.url));
const pool = createPool(process.env.DATABASE_URL ?? "");
await migrate(pool);
const store = await createStore(pool, "My Shop", { currency: "usd", timezone: "UTC" });
await createAdminUser(pool, store.storeId, "owner@example.com", process.env.ADMIN_PASSWORD ?? ""); // At least 12 characters

// Products and settings go in through the same API that the dashboard uses.
const { app } = await buildApp({ pool, rateLimitMax: 10_000 });
const admin = createAdmin({ apiUrl: await app.listen({ port: 0, host: "127.0.0.1" }), secretKey: store.secretKey });
await admin.settings.update({ storefrontUrl: "http://localhost:3000", paymentReturnUrl: "http://localhost:3000/order" });
await admin.products.create({
  title: "Mug",
  slug: "mug",
  category: "Kitchen",
  status: "active", // Without this it is a draft that nobody sees
  variants: [{ sku: "MUG", title: "Default", price: 1200, stock: 10 }], // 12.00. Every product has at least one variant
});
await admin.shipping.create({ name: "Standard", country: "*", price: 500 }); // "*" is every country
await admin.discounts.create({ code: "SAVE10", type: "percent", value: 10 }); // Off the goods, not off the shipping
await app.close();
await pool.end();
console.log(store.publicKey); // For the website. The secret key is store.secretKey
```

Good to know:

- Lists of products show the newest first, so the last one in the script comes first. Ask with `sort`, or use a collection for an order of your own.
- A secret key can set `storefrontUrl` only once. Afterwards only a signed-in owner can change it in the dashboard, because links for forgotten passwords lead there. Set it here, not at every start.
- `paymentReturnUrl` is where payment pages send the customer back to. The simulated payment has no page, so it does not use it.
- To upload pictures in the script, give `buildApp` a storage: `storage: diskStorage({ dir: "./media", publicUrl: "http://localhost:4000" })` from the same package. SVG is refused. Pictures in the folder of the website need no upload.

To start over, drop the database, or run `DROP SCHEMA public CASCADE; CREATE SCHEMA public` in it, and run the script again.

## Start

```sh
cd server
npx xevnox dev       # applies migrations, simulated payments on
npx xevnox serve     # the same server as on a live machine, with what .env says
npx xevnox doctor    # finds mistakes in the settings
```

The dashboard is at `/admin` of this address. `GET /health/ready` answers 200 when the server can work.

## With packages from files

The easiest is [the one package](install.md#until-it-is-on-npm): a single file that needs no others. The separate packages come, until they are on npm, as `.tgz` files that need each other. In the `package.json` of a project with one folder:

```json
{
  "dependencies": {
    "@xevnox/commerce": "file:./packages/xevnox-commerce-0.2.0.tgz",
    "@xevnox/commerce-react": "file:./packages/xevnox-commerce-react-0.2.0.tgz",
    "@xevnox/commerce-server": "file:./packages/xevnox-commerce-server-0.2.0.tgz"
  },
  "overrides": { "@xevnox/commerce": "$@xevnox/commerce", "@xevnox/commerce-react": "$@xevnox/commerce-react" }
}
```

For Next.js add `@xevnox/commerce-next` in the same way.
