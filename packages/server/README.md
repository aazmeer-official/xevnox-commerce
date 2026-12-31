# @xevnox/commerce-server

The commerce API, admin dashboard, background worker and command line tool. Needs Node.js 22 and PostgreSQL 16.

```sh
export DATABASE_URL=postgres://user:password@127.0.0.1:5432/xevnox
npx xevnox migrate
npx xevnox create-store "My Shop" usd UTC
npx xevnox serve
```

Or use it as a library:

```ts
import { buildApp, createPool, migrate } from "@xevnox/commerce-server";

const pool = createPool(process.env.DATABASE_URL!);
await migrate(pool);
const { app, worker } = await buildApp({ pool, logger: true });
worker.start();
await app.listen({ port: 4000 });
```

Extend it with `definePlugin`: payment providers, couriers, email, storage, checkout rules and event handlers.
