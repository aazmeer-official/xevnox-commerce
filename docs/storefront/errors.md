# Errors

Every failure is a `CommerceError` with a stable `code`:

```ts
import { CommerceError } from "@xevnox/commerce";

try {
  await commerce.cart.add(variantId, 50);
} catch (error) {
  if (error instanceof CommerceError && error.code === "INSUFFICIENT_STOCK") {
    console.log(error.message, error.status, error.details); // details: { variantId, available }
  } else throw error;
}
```

| Code | Status | Meaning |
| --- | --- | --- |
| `VALIDATION_ERROR` | 400 | Wrong input. `message` names the fields, `details` has `{ path, message }` for each |
| `INVALID_PRODUCT_VARIANT` | 400 | Not sold any more, or a variant must be chosen |
| `CART_EMPTY` | 400 | Nothing to check out |
| `INVALID_COUPON` | 400 | Unknown, expired, used up or not applicable |
| `SHIPPING_UNAVAILABLE` | 400 | The method does not serve this address or weight |
| `GIFT_CARD_INVALID` | 400 | Cannot be used. One answer for every reason, so nobody can test codes |
| `GIFT_CARD_EXPIRED` | 400 | Too old |
| `GIFT_CARD_EMPTY` | 400 | Nothing left on it |
| `UNAUTHORIZED` | 401 | Bad key, or session expired |
| `MFA_REQUIRED` | 401 | Staff only: the password is right, now the code from the app is needed |
| `PAYMENT_FAILED` | 402 | The payment cannot be used |
| `REFUND_FAILED` | 402 | The provider declined the refund |
| `PLAN_LIMIT` | 402 | Staff only, on a [hosted service](../operate/hosted.md): the plan of this account allows no more |
| `FORBIDDEN` | 403 | Signed in, but not allowed |
| `MFA_SETUP_REQUIRED` | 403 | Staff only: set up two-step sign-in first |
| `REAUTH_REQUIRED` | 403 | Staff only: confirm with the password, then repeat the request |
| `STORE_SUSPENDED` | 403 | The shop is closed |
| `NOT_FOUND`, `PRODUCT_NOT_FOUND`, `CART_NOT_FOUND`, `CHECKOUT_NOT_FOUND`, `ORDER_NOT_FOUND` | 404 | Does not exist, or is not yours |
| `INSUFFICIENT_STOCK` | 409 | `details.available` has the number left |
| `PRICE_CHANGED` | 409 | The total moved. `details.total` has the new one |
| `RETURN_NOT_ALLOWED` | 409 | Outside the window, not delivered, or more than was bought |
| `INVALID_STATE_TRANSITION` | 409 | For example cancelling a shipped order |
| `CONFLICT` | 409 | Already exists, or another operation is running |
| `CHECKOUT_EXPIRED` | 410 | Start a new checkout |
| `CHECKOUT_REJECTED` | 422 | A plugin rule refused it. Show `message` |
| `RATE_LIMITED` | 429 | Wait and try again |
| `INTERNAL_ERROR` | 500 | Details are in the server log only, under the id in `details` |
| `PLUGIN_ERROR` | 502 | A plugin failed |
| `UNAVAILABLE` | 503 | Too busy, not ready, or the payment provider does not answer. The message says what the customer can do |

These come from the SDK itself and have status 0: `NETWORK_ERROR`, `TIMEOUT`, `ABORTED`, `CONFIG_ERROR`.

The server never sends stack traces or database messages.
