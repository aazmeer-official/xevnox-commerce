# Taxes

One rate per destination country, in hundredths of a percent:

```ts
await admin.taxes.set({ country: "PK", rateBps: 1800 }); // 18%
```

Tax is calculated on the discounted price of the goods and rounded once per order. A store created with `taxInclusive: true` treats its prices as already containing tax and shows how much of the total it is:

```ts
import { createPool, createStore } from "@xevnox/commerce-server";

const pool = createPool("postgres://user:password@127.0.0.1:5432/xevnox");
await createStore(pool, "EU Shop", { currency: "eur", taxInclusive: true, timezone: "Europe/Berlin" });
```

There are no regional rates, product-specific rates or exemptions. Ask an accountant which rates you must charge; the software does not know.
