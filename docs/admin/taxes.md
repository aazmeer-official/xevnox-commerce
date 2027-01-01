# Taxes

Rates are in hundredths of a percent, per country, and where needed per region and class of goods:

```ts
await admin.taxes.set({ country: "PK", name: "GST", rateBps: 1800 }); // 18%
await admin.taxes.set({ country: "PK", region: "Punjab", name: "Punjab", rateBps: 1600, appliesToShipping: true });
await admin.taxes.set({ country: "PK", taxClass: "books", name: "Books", rateBps: 0 });
```

- A rate for a region replaces the rate of its country.
- `taxClass` on a product chooses the class. The default is `standard`, other names are your own.
- `appliesToShipping` taxes the shipping price with this rate.
- A customer marked as tax exempt pays none: `admin.customers.update(id, { taxExempt: true })`.
- Files are taxed where the customer lives. The checkout asks for the country and cannot be finished without it.
- Tax is calculated on the discounted price and rounded once per rate. Each order keeps the calculation: rates, amounts and every line's share.

A store created with `taxInclusive: true` treats its prices as already containing tax and shows how much of the total it is:

```ts
import { createPool, createStore } from "@xevnox/commerce-server";

const pool = createPool("postgres://user:password@127.0.0.1:5432/xevnox");
await createStore(pool, "EU Shop", { currency: "eur", taxInclusive: true, timezone: "Europe/Berlin" });
```

An outside tax service can be connected with a [plugin](../extend/plugins.md). If it does not answer, the checkout is refused instead of selling without tax.

Ask an accountant which rates you must charge; the software does not know.
