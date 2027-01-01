# Numbers and reports

The Overview page and this call show the same numbers, read straight from the orders and refunds:

```ts
const report = await admin.analytics.get({ from: "2027-01-01", to: "2027-01-31", timezone: "Asia/Karachi" });
console.log(report.totals.gross, report.totals.refunded, report.totals.net);
```

Without dates you get the last 30 days. Without a timezone, the store's own is used. A range covers at most 366 days.

## What the numbers mean

| Number | Definition |
| --- | --- |
| `totals.gross` | Totals of orders placed in the range, with tax and shipping. Cancelled orders are included; what was refunded for them is taken off below |
| `totals.refunded` | Refunds made in the range, even when the order is older |
| `totals.uncollected` | [Cash on delivery](../../PAYMENTS.md#cash-on-delivery) that never came, because the parcel was refused or the order cancelled. It counts on the day of the order |
| `totals.due` | Cash that couriers still have to bring. Part of `net`, and not yet yours |
| `totals.net` | `gross` minus `refunded` minus `uncollected`. A day with refunds and no sales is negative |
| `totals.averageOrderValue` | `gross` divided by the number of orders |
| `conversion` | Checkouts started in the range, how many reached the payment, how many became orders. What happens before a checkout is not measured |
| `buyers` | People who ordered, and how many had ordered before |
| `bestSellers`, `categories` | Units and revenue after discounts. Cancelled orders are left out |
| `coupons` | Orders and discount per promotion |
| `paymentMethods` | Payments and amounts per method. An order paid in two ways counts in both |
| `refunds`, `returns`, `shipments` | Counts, amounts, hours until shipped and delivered |
| `lowStock` | Variants at or below the store's limit, now |

- An order is counted once, however often the payment provider repeats its message.
- Days start and end at midnight in the chosen timezone, also on days when clocks change.
- Refunds of payments that never became an order are left out on both sides.
- There is no visitor tracking.

## Reports

`sales`, `product-sales`, `orders`, `products`, `categories`, `customers`, `payments`, `refunds`, `promotions`, `shipments`, `taxes`, `returns`, `inventory`, `gift-cards`, `reconciliation`

```ts
import { writeFile } from "node:fs/promises";

const sales = await admin.reports.get("sales", { from: "2027-01-01", to: "2027-01-31" });
console.log(sales.columns, sales.rows);
await writeFile("sales.csv", await admin.reports.csv("sales", { from: "2027-01-01", to: "2027-01-31" }));
```

`product-sales` and `products` can be narrowed down to one product or category:

```ts
const shirts = await admin.reports.get("product-sales", { from: "2027-01-01", to: "2027-01-31", category: "apparel" });
const tee = await admin.reports.get("product-sales", { product: "classic-tee" }); // Units, orders and revenue for every day
```

In CSV files amounts are decimal numbers that a spreadsheet can add up, and text that looks like a formula is made harmless. A report ends after 50,000 rows; `complete` is then `false`. Each report needs the permission to read what is in it.

`taxes` lists what was charged. It is not a tax return.
