# Analytics

The dashboard's Overview page and this call show the same numbers, read straight from the orders and refunds tables:

```ts
const report = await admin.analytics.get({ from: "2027-01-01", to: "2027-01-31", timezone: "Asia/Karachi" });
console.log(report.totals.gross, report.totals.refunded, report.totals.net);
```

Without dates you get the last 30 days. Without a timezone, the store's own is used. A range covers at most 366 days.

## What the numbers mean

| Number | Definition |
| --- | --- |
| `gross` | Totals of orders placed in the range, with tax and shipping. Cancelled orders are included, because they were paid. |
| `refunded` | Refunds made in the range, even when the order is older. |
| `net` | `gross` minus `refunded`. A day with refunds and no sales is negative. |
| `averageOrderValue` | `gross` divided by the number of orders |
| `bestSellers` | Units and value before discounts. Cancelled orders are left out. |

- An order is counted once, however often the payment provider repeats its message.
- Days start and end at midnight in the chosen timezone, including on the days when clocks change.
- Refunds of payments that never became an order are left out of both sides.

The report also has `series` (one entry per day), `orderStatus`, `coupons`, `refunds` and `lowStock`.

There is no visitor tracking, so there is no conversion rate.
