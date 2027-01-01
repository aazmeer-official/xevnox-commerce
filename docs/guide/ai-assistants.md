# Working with an AI assistant

The server already contains what an assistant would otherwise write again for every shop: tables, prices, stock, checkout, payments, accounts, a dashboard. What it has to know is that these exist, and how to call them.

## What it can read

| File | Contents |
| --- | --- |
| `llms.txt` | One page: what exists, which package, the rules, the whole way from product to order |
| `llms-full.txt` | All guides for building a shop, and every type of the SDK |
| `openapi.json` | The HTTP API for other languages. Every running server also has it at `/v1/openapi.json` |

The first two are inside the package `@xevnox/commerce`, the third inside `@xevnox/commerce-server`. So they always belong to the installed version, also without internet. All three are generated from the source, and `pnpm check` fails when they are out of date.

A project made with [create-xevnox-app](new-shop.md) has an `AGENTS.md` that points there. In any other project, put this into the file your assistant reads:

```md
The commerce backend is XEVNOX Commerce. It is finished: never write tables, price calculation, checkout logic or login for the shop.
Read node_modules/@xevnox/commerce/llms.txt first, and llms-full.txt for details.
```

## A good task

Say what the shop should look like and do for its customers. Leave the backend out:

> Build a shop for ceramics with a page per category, a product page with large pictures, a cart in a side panel and a checkout in two steps. Use the existing XEVNOX server at http://localhost:4000.

## Check the result

1. The production build works.
2. In the browser: open a product, add it to the cart, check out with the simulated payment, approve it. The page says that the order is confirmed, and the order is in the dashboard.
3. Decline a payment. The customer can try again.
4. Search the code for `sk_`. A secret key must not be in the website.
5. Search for sums of prices. Totals come from `cart.quote()` and the checkout, never from the page.

What an assistant really saves with this was [measured once](../../BENCHMARK.md), with the method and its limits.
