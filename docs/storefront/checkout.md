# Checkout

A checkout is a snapshot of the cart with an address, a shipping method and final prices. It reserves the stock and the gift card money for 30 minutes.

```ts
const checkout = await commerce.checkout.create({
  email: "sana@example.com",
  shippingAddress: address,
  billingAddress: address, // Optional, the shipping address is used otherwise
  shippingMethodId: methodId,
  couponCode: "WELCOME10",
  giftCards: ["ABCD-EFGH-JKLM-NPQR"],
  note: "Please ring twice",
  expectedTotal: 4310, // Optional but recommended: the total you showed
});
```

With `expectedTotal`, the server refuses with `PRICE_CHANGED` when a price moved after the customer looked. Show the new quote and let them decide.

`country` is a two-letter code such as `PK` or `US`. A double click, or a request that is repeated after a lost answer, gives one checkout.

## Change it

Until a payment is started, everything can be changed. Prices, stock and gift cards are worked out again.

```ts
await commerce.checkout.update(checkoutId, { shippingMethodId: methodId, couponCode: null }); // null removes it
```

## Pay

```ts
const payment = await commerce.payments.create({ checkoutId, provider: "stripe" });
const checkout = await commerce.payments.verify(checkoutId);
```

[Payments](../../PAYMENTS.md#use-it-in-a-shop) shows the whole way, with payment pages, cash on delivery, bank transfers and wallets.

**When a payment fails,** the checkout stays open with its stock: `status` is still `awaiting_payment`, and `payment.status` is `failed` with the reason in `payment.failure`. Call `payments.create` again with the same checkout, with the same or another method. Never create a second checkout for it.

```ts
const again = await commerce.checkout.current();
if (again?.status === "awaiting_payment" && again.payment?.status === "failed")
  await commerce.payments.create({ checkoutId: again.id, provider: "mock" });
```

In React the same is `useCheckout().pay.mutate(provider)`. `useCheckout().checkout` shows what the server said last, so call `verify` or `resume` to see the new state.

When gift cards or a full discount cover everything, call `payments.create` all the same. The order is created at once and no provider is asked.

## States

```mermaid
stateDiagram-v2
  direction LR
  [*] --> pending
  pending --> awaiting_payment: a payment is started
  awaiting_payment --> completed: paid
  pending --> completed: nothing to pay, or cash on delivery
  pending --> ended
  awaiting_payment --> ended
  ended: expired or cancelled
```

A checkout becomes `completed` only after the server has confirmed the payment with the provider. With cash on delivery it is completed at once, and `checkout.order.amountDue` says what the courier collects. If money still arrives after it has ended, the order is created when goods and gift cards are still there, and the money goes back when they are not.

## Later pages

```ts
const last = await commerce.checkout.current(); // For the page the payment provider returns to
const same = await commerce.checkout.get(checkoutId);
await commerce.checkout.cancel(checkoutId); // Gives everything back
```

Creating a new checkout for the same cart cancels the unfinished one first.
