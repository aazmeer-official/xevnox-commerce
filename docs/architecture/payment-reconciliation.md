# Decision: `reconcile()`, not `settle()`

Status: accepted. Applies to `packages/server/src/payments.ts`.

## The question

The payment code had a method called `settle(provider, ref)`. Was it needed, was it in the right place, and was the name right?

## What it does

It takes a payment reference, asks the provider for the truth, and brings our records in line: it marks the payment, makes the order, turns the reservation into a sale, or refunds money that came too late for the stock.

## Decision

1. **Keep it.** It is the only path from money to an order. The provider's webhook, `payments.verify` in the browser and the expiry job all end in this one method, so there is one set of rules instead of three.
2. **Keep it in the payment service, not in the provider adapter.** Making orders and moving stock is our business logic. An adapter only answers "what is the state of this payment?". If each adapter did this, every new provider could get it wrong in its own way.
3. **Rename it to `reconcile`.** In payments, *settlement* is the bank moving funds to the merchant's account, days later. This method does not do that. Bringing two records into agreement is called reconciliation.
4. **Do not add a real `settle()`.** Nothing here tracks payouts. If that is needed one day, it reads the provider's payout reports and is a separate feature.

It does not duplicate `refund()` or `applyRefund()`. Those move money back, this one confirms that it came in.

## Why five identical webhooks make one order

- The transaction locks the checkout row first. The second webhook waits until the first has finished.
- It then finds an order for that checkout and stops.
- `orders.checkout_id` is unique, so even a mistake in the code above could not create a second order.

No list of processed event ids is needed: the outcome depends on the state of the payment, not on how many messages arrived. The event's content is not used at all, apart from the reference.

## Consequences

- A provider call happens before the transaction, never inside it, so a slow provider does not hold locks.
- Providers must return the real state from `retrieveIntent` and `cancelIntent`.
- A missed webhook is repaired within 30 minutes, when the checkout expires.

Tests: `integration.test.ts` ("duplicate concurrent webhooks create exactly one order", "refunds a late payment when the stock has gone") and `hardening.test.ts` ("refuses an intent whose amount differs from the checkout").
