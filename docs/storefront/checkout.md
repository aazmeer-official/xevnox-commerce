# Checkout

A checkout is a snapshot of the cart with an address, a shipping method and final prices. It reserves the stock for 30 minutes.

```ts
const checkout = await commerce.checkout.create({
  email: "sana@example.com",
  shippingAddress: address,
  billingAddress: address, // Optional, the shipping address is used otherwise
  shippingMethodId: methodId,
  couponCode: "WELCOME10",
  expectedTotal: 4310, // Optional but recommended: the total you showed
});
```

With `expectedTotal`, the server refuses with `PRICE_CHANGED` when a price moved after the customer looked. Show the new quote and let them decide.

`country` is a two-letter code such as `PK` or `US`.

## States

```
pending -> awaiting_payment -> completed
   |              |
   +--------------+--> expired or cancelled
```

A checkout becomes `completed` only after the server has confirmed the payment with the provider. If money still arrives after a checkout expired, the order is made when the stock is there, and refunded in full when it is not.

## Later pages

```ts
const last = await commerce.checkout.current(); // For the page the payment provider returns to
const same = await commerce.checkout.get(checkoutId);
await commerce.checkout.cancel(checkoutId); // Frees the stock
```

Creating a new checkout in the same browser cancels the unfinished one first.

A checkout with a total of zero, for example with a 100% coupon, still goes through `payments.create` and `payments.verify`. No payment provider is contacted.
