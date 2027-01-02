# @xevnox/commerce-easypaisa

On npm this is part of the package `xevnox`: `npm install xevnox`, and import from `xevnox/easypaisa`.

Easypaisa payments in PKR for `@xevnox/commerce-server`.

```ts
import { easypaisaPlugin } from "@xevnox/commerce-easypaisa";

export default {
  plugins: [
    easypaisaPlugin({
      storeId: process.env.EASYPAISA_STORE_ID!,
      accountNumber: process.env.EASYPAISA_ACCOUNT_NUMBER!,
      username: process.env.EASYPAISA_USERNAME!,
      password: process.env.EASYPAISA_PASSWORD!,
      environment: "staging", // or "production"
      methods: ["account"], // add "shop" for cash at an Easypaisa shop
    }),
  ],
};
```

| Method | Provider name | What the customer does |
| --- | --- | --- |
| `account` | `easypaisa` | Enters the mobile number and confirms in the Easypaisa app |
| `shop` | `easypaisa-shop` | Gets a token and pays cash at a shop. Goods stay reserved for 24 hours |

## How sure we are

Easypaisa's Merchant Integration Guide (version 4.1.2) is given to merchants and is not a public page any more. The requests, answers and codes come from excerpts of that guide and agree with two independent open source integrations. **Nothing was tested with a real merchant account.** Ask Easypaisa for the current guide, compare it with `src/index.ts`, and run payments in the staging environment first. Use `baseUrl` if your address differs.

## What counts as paid

`transactionStatus` is `PAID`, and the answer repeats our order number, our store number and the amount. If one is missing, the order waits and staff get an email.

## Good to know

- Easypaisa has no signed webhook that could be checked, so the server accepts none. It asks for the state of every open payment itself: after a minute, and later every ten minutes. A page that is open asks more often.
- A request cannot be called off. When a customer leaves it and confirms it on the phone later, the server finds the money, because it keeps asking for two days. It becomes the order if everything is still there, and a refund otherwise.
- There is no refund request in the guide. Your staff send the money and confirm it in the dashboard with the bank reference.
- An answer the code does not know counts as "still waiting" and never as paid.
