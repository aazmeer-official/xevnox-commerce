# Stripe

> [!NOTE]
> Every request was checked by `stripe-mock`, Stripe's own server that knows the official API description, and the order logic was tested with lost answers, repeated events and disputes. **No real Stripe account was used yet.** Do a full pass with test keys before you go live.

## Turn it on

1. In Stripe, open **Developers, API keys** and copy the secret key (`sk_test_...`) and the publishable key (`pk_test_...`).
2. Set the server variables:

```ini
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
```

3. In **Developers, Webhooks**, add the endpoint `https://api.shop.example/webhooks/stripe` with these events:
   - `payment_intent.succeeded`, `payment_intent.canceled`, `payment_intent.payment_failed`
   - `refund.created`, `refund.updated`, `refund.failed`
   - `charge.dispute.created`, `charge.dispute.closed`
4. Copy the endpoint's signing secret into `STRIPE_WEBHOOK_SECRET` and restart. To change it later without losing an event, put the old and the new one there, separated by a comma.

5. Run `xevnox doctor`. It asks Stripe whether the key works, and says whether it is a test key or a live one.

To try real test payments in the demo, run `STRIPE_PUBLISHABLE_KEY=pk_test_... pnpm demo:setup`, build the stores again, and start `pnpm demo` with the two variables above in your shell.

For local work, `stripe listen --forward-to localhost:4000/webhooks/stripe` prints a signing secret.

Stripe's publishable key and the XEVNOX public key both start with `pk_`. They are different keys: the first goes to Stripe.js, the second to `createCommerce`.

## Show the form

```ts
import { loadStripe } from "@stripe/stripe-js";

const payment = await commerce.payments.create({ checkoutId, provider: "stripe" });
const stripe = await loadStripe("pk_test_from_stripe");
const elements = stripe!.elements({ clientSecret: payment.clientSecret });
elements.create("payment").mount("#payment");

async function pay() {
  const { error } = await stripe!.confirmPayment({ elements, confirmParams: { return_url: `${location.origin}/order` } });
  if (error) alert(error.message);
}
document.querySelector("#pay")!.addEventListener("click", pay);
```

The example stores do this in `examples/nextjs-store/components/stripe-payment.tsx`, `examples/react-store/src/card.tsx` and `examples/vanilla-js-store/src/card.js`. They read the publishable key from `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` or `VITE_STRIPE_PUBLISHABLE_KEY`.

If your shop has a Content Security Policy, it must allow the addresses in [Stripe's security guide](https://docs.stripe.com/security/guide). The policy in `deploy/Caddyfile` does.

On the page Stripe returns to, look at what the server says and ignore the query string:

```ts
const checkout = await commerce.checkout.current();
if (checkout) {
  const result = await commerce.payments.verify(checkout.id);
  console.log(result.order ? "Paid" : "Not paid yet");
}
```

## Currencies

Amounts go to Stripe as they are, in the smallest unit. The exceptions, from [Stripe's list of currencies](https://docs.stripe.com/currencies):

- **ISK** is written with two decimals, here and at Stripe: `50000` is 500 kr. Stripe cannot charge a part of a króna, so such an amount is refused. Use whole prices, and discounts that leave whole amounts.
- **BHD, JOD, KWD, OMR and TND** have three decimals. Stripe wants all three written, and the last one must be 0. This shop counts them in hundredths, so `520` is 5.20 KWD. The plugin converts them in both directions. Prices like 5.255 KWD are not possible.
- **UGX** is refused. Stripe's pages can be read in two ways, and a wrong guess would charge a hundredth or a hundred times the price.

## How Stripe's states are read

| PaymentIntent | Here |
| --- | --- |
| `succeeded` | `succeeded` |
| `canceled` | `cancelled` |
| `processing`, `requires_action`, `requires_payment_method` and others | `pending`. A declined card can be tried again on the same payment. |

Test events are refused by a server with a live key, and the other way round. One server uses one Stripe account for all its stores.
