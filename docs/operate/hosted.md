# Running stores for other people

One server can hold many stores. That has always been so: every row belongs to a store, the database itself refuses links between two of them, and keys and logins open only their own.

With `PLATFORM_TOKEN` the server also knows **accounts** with a **plan**, limits, usage and invoices. Without it none of these routes exist, and a store that belongs to no account has no limits. A shop you host yourself is not affected in any way.

**State: a tested foundation, not a finished service.** Nobody has run it with real customers. What is missing is [below](#what-is-missing).

## Switch it on

```sh
PLATFORM_TOKEN=$(openssl rand -base64 48)
```

Then open `/platform` on the server, or use the SDK on your own server:

```ts
import { createPlatform } from "@xevnox/commerce/platform";

const platform = createPlatform({ apiUrl: "https://api.example.com", token: process.env.PLATFORM_TOKEN! });
await platform.plans.create({ id: "starter", name: "Starter", price: 250000, currency: "pkr", trialDays: 14, limits: { stores: 1, products: 100, staff: 3 } });
const account = await platform.accounts.create({ name: "Noor Ceramics", email: "noor@example.com", planId: "starter" });
const keys = await platform.stores.create({
  accountId: account.id,
  name: "Noor Ceramics",
  currency: "pkr",
  timezone: "Asia/Karachi",
  owner: { email: "noor@example.com", password: "a first password to change" },
});
```

The token can suspend every store, so keep it on one server and let only your own network reach `/platform` and `/v1/platform`. It shows nothing about the customers and orders of a store.

## Limits

| Limit | When it is reached |
| --- | --- |
| `stores`, `products`, `staff`, `uploadBytes` | Adding more is refused with `PLAN_LIMIT`. Nothing that exists is taken away. Archived products do not count |
| `requests` per calendar month | Is only reported, as `over` of the account. A shop is not switched off in the middle of a sale |

A new plan counts at once for the limits, and is refused when the account holds more than it allows. The price changes with the next invoice; parts of a month are not calculated.

## Subscriptions and invoices

```
trialing -> active -> past_due -> active
                 \-> cancelled (at the end of the month)
```

- Each month brings one invoice, due after 7 days. A free plan brings none.
- Unpaid after the due date: `past_due`, everything goes on. Another 14 days later the stores of the account are suspended.
- `platform.invoices.settle(id, { status: "paid", reference })` reports the money. When nothing is overdue any more, the stores come back by themselves. A store that you suspended by hand stays suspended.
- Cancelling counts from the end of the month. Then the stores are suspended. Nothing is ever deleted.

**The server never takes money.** Connect your payment provider's subscriptions or your bank's statement with a program that calls `settle`.

## One database or many

All stores share one database. That is simple to run, and one backup holds everything. For a customer who needs a database of their own, start a second server with its own `DATABASE_URL`; the same image does it. There is no automatic placement of stores on servers.

## What is missing

- Collecting money. It needs a merchant account with recurring payments, which for Pakistan is a question for the bank first.
- Emails to account holders about invoices and suspensions.
- Sign-up and self-service for account holders. You, or a website of yours with the token on its server, do it for them.
- One login for several stores. An email address belongs to one store.
- Payment and email accounts per store. They belong to the server and are shared. **For a service with merchants of your own this is the largest gap**, because their customers' money would arrive in your account.
- A domain and a certificate per shop, and the hosting of the shops themselves.
- Deleting a store with all its data. Suspend it; removing it for good is a decision for a person, with SQL and a backup.
- Row-level security of PostgreSQL as a second wall. Today foreign keys and the program keep stores apart, and [tests](../../TESTING.md) try every route with the ids of another store.
