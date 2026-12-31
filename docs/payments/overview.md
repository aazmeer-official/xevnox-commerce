# How payments work

1. `checkout.create` fixes the prices and reserves the stock.
2. `payments.create` starts a payment for exactly that amount and returns a `clientSecret` for the provider's form.
3. The customer pays the provider. Card details never reach your server or ours.
4. `payments.verify`, or the provider's webhook, makes our server **ask the provider** what happened.
5. If the provider says the payment succeeded, and the amount and currency match, the order is created.

```ts
const payment = await commerce.payments.create({ checkoutId, provider: "stripe" });
// ... show the provider's form with payment.clientSecret ...
const checkout = await commerce.payments.verify(checkoutId);
if (checkout.order) console.log(`Order ${checkout.order.number}`);
```

Calling `verify` does not claim that the payment worked. It only asks the server to look. Steps 4 and 5 can happen many times and still make one order; [this page](/architecture/payment-reconciliation) explains why.

`commerce.store.get()` lists the providers that are switched on.

## Refunds

```ts
const order = await admin.orders.get(orderId);
await admin.payments.refund(order.paymentId, { amount: 500 }, "refund-for-ticket-1234");
```

The last argument is an idempotency key. Sending the same one again returns the first refund instead of making another.

- Refunds can never add up to more than was paid.
- A refund only moves forward: `pending` to `succeeded` or `failed`. A bank can still bounce a refund that was reported as successful, so `succeeded` to `failed` is possible.
- Refunds made in the provider's own dashboard are recorded through its webhook.

## Cancelling

```ts
await admin.orders.update(orderId, { status: "cancelled" });
```

This refunds what is left **and then** returns the stock. If the refund is declined, the order stays as it was and nothing is restocked. If the connection drops halfway, the order waits in `cancelling`; send the same request again to finish it.

## Simulated payments

Set `ENABLE_MOCK_PAYMENTS=true` with `NODE_ENV=development` and use the provider `mock`:

```ts
await commerce.payments.create({ checkoutId, provider: "mock" });
await commerce.payments.mockComplete(checkoutId, "failed"); // or "succeeded"
await commerce.payments.verify(checkoutId);
```

The server will not start with this setting in production.
