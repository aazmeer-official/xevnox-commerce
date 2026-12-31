# Stripe

::: info What has been tested
Signature checks, status mapping and all order logic are tested against Stripe's own library with a stand-in for its network API. The adapter has not been run against a live Stripe account yet. Do a full pass with test keys before you go live.
:::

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
4. Copy the endpoint's signing secret into `STRIPE_WEBHOOK_SECRET` and restart.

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

On the page Stripe returns to, look at what the server says and ignore the query string:

```ts
const checkout = await commerce.checkout.current();
if (checkout) {
  const result = await commerce.payments.verify(checkout.id);
  console.log(result.order ? "Paid" : "Not paid yet");
}
```

## How Stripe's states are read

| PaymentIntent | Here |
| --- | --- |
| `succeeded` | `succeeded` |
| `canceled` | `cancelled` |
| `processing`, `requires_action`, `requires_payment_method` and others | `pending`. A declined card can be tried again on the same payment. |

One server uses one Stripe account for all its stores.
