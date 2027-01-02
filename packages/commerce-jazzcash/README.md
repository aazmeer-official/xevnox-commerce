# @xevnox/commerce-jazzcash

On npm this is part of the package `xevnox`: `npm install xevnox`, and import from `xevnox/jazzcash`.

JazzCash payments in PKR for `@xevnox/commerce-server`.

```ts
import { jazzcashPlugin } from "@xevnox/commerce-jazzcash";

export default {
  plugins: [
    jazzcashPlugin({
      merchantId: process.env.JAZZCASH_MERCHANT_ID!,
      password: process.env.JAZZCASH_PASSWORD!,
      integritySalt: process.env.JAZZCASH_INTEGRITY_SALT!,
      environment: "sandbox", // or "production"
      methods: ["wallet"], // add "page" for cards on JazzCash's own page
    }),
  ],
};
```

Set the IPN address in the merchant portal to `https://YOUR-API/webhooks/jazzcash`, and to `https://YOUR-API/webhooks/jazzcash-page` if you use the card page.

| Method | Provider name | What the customer does |
| --- | --- | --- |
| `wallet` | `jazzcash` | Enters the mobile number and the last 6 digits of the CNIC, then confirms in the JazzCash app |
| `page` | `jazzcash-page` | Pays on JazzCash's page, also by card |

## How sure we are

**Confirmed on JazzCash's own developer pages:** field names, how `pp_SecureHash` is made (their worked example is one of our tests), the codes `000`, `121`, `124`, the status inquiry and the IPN.

**Not confirmed there:** the exact addresses of the API. The defaults come from open source integrations. Compare them with your merchant portal and pass `urls: { wallet, inquiry, page }` if they differ.

**Not tested with a real merchant account.** The tests use a local gateway that follows the documentation. Run real sandbox payments before you go live.

Because of this the code never guesses: an answer it does not know counts as "still waiting", and every payment is confirmed by a second, separate inquiry.

## What counts as paid

An answer to the inquiry with JazzCash's signature, the state `Completed` and the payment code `000` or `121`. An answer without a signature is not believed: the order waits and staff get an email. If that happens with every sandbox payment, compare the inquiry in your merchant guide with `src/index.ts`.

## Good to know

- The card page needs the merchant password as a hidden form field. That is how JazzCash built it, and every customer can read it. The integrity salt, which protects the amounts, is never sent. Prefer the wallet.
- Refunds are made by your staff in the JazzCash portal and confirmed in the dashboard. JazzCash has a refund request, but nothing in its documentation makes a repeated request harmless, so after a lost answer the customer could be paid twice.
- A wallet request the customer ignores cannot be taken back. It expires with the reservation. The server asks about it for two more days. Money that still arrives becomes the order if everything is still there, and a refund otherwise.
