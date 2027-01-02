# Payments

How money moves through the engine, which providers exist, and what has and has not been tried with a real account. How each step is protected is in [Payment security](PAYMENT_SECURITY.md).

## Providers

| Provider | Name in the API | Currency | Customer does | Refunds | Tested with |
| --- | --- | --- | --- | --- | --- |
| Stripe | `stripe` | What your account allows | Pays in Stripe's form | By API | Stripe's own request checker `stripe-mock`, and a stand-in for lost answers and events. **No real account** |
| JazzCash wallet | `jazzcash` | PKR | Confirms in the app | By staff in the portal | A local gateway built from the documentation. **No real account** |
| JazzCash page | `jazzcash-page` | PKR | Pays on JazzCash's page, also by card | By staff in the portal | The same |
| Easypaisa account | `easypaisa` | PKR | Confirms in the app | By staff | The same |
| Easypaisa shop | `easypaisa-shop` | PKR | Pays cash with a token | By staff | The same |
| Bank transfer | `bank_transfer` | Any | Transfers, with a reference | By staff | Complete. No outside service is involved |
| [Cash on delivery](#cash-on-delivery) | `cash_on_delivery` | Any | Gives a phone number, pays the courier | By staff | Complete. No outside service is involved |
| Gift cards | not a provider | The store's | Enters a code | Back to the card | Complete. See [Gift cards](GIFT_CARDS.md) |
| Simulated | `mock` | Any | Presses a button | By API | Development only. The server refuses to start with it in production |

A provider whose currency is not the store's is not offered. Stripe does not include JazzCash, Easypaisa or Pakistani bank transfers, and it does not open accounts for businesses in every country: look at [stripe.com/global](https://stripe.com/global) first.

## Use it in a shop

```ts
const info = await commerce.store.get();
console.log(info.paymentMethods); // [{ name: "jazzcash", fields: [{ name, label, pattern }] }, ...]

const payment = await commerce.payments.create({
  checkoutId,
  provider: "jazzcash",
  details: { mobileNumber: "03001234567", cnicLast6: "345678" }, // The fields the method asked for
});

if (payment.action?.type === "instructions") console.log(payment.action.details); // Show the bank details
else commerce.payments.follow(payment.action); // Opens the provider's page, if there is one

const checkout = await commerce.payments.verify(checkoutId);
if (checkout.order) console.log(`Order ${checkout.order.number}`);
else if (checkout.payment?.status === "failed") console.log(checkout.payment.failure);
```

`verify` claims nothing. It asks the server to ask the provider. Call it when the customer returns from a payment page, and again every few seconds while you wait. If the customer closes the page, the order is created all the same.

Calling `create` again with the same provider continues the same payment. With another provider, the first payment is called off.

JazzCash and Easypaisa cannot call off a request. The customer may still confirm it on the phone, and Easypaisa does not tell us when that happens. So the server keeps asking about requests that were left behind, for two days and less and less often.

Stripe's form is described in [Stripe](docs/payments/stripe.md).

## The life of a payment

| # | Step | Where | What can go wrong, and what happens |
| --- | --- | --- | --- |
| 1 | Cart is checked | `cart.ts` | Items that are gone or too few are refused |
| 2 | Checkout is created | `checkout.ts` | Stock and gift card money are set aside. A double click gives one checkout |
| 3 | Amount is worked out | `pricing.ts` | Only from the database. `expectedTotal` protects the customer from a price that changed |
| 4 | Payment row is saved | `payments.ts` `begin` | Committed **before** the provider is called. Its id is the idempotency key |
| 5 | Provider is asked | the plugin | Crash or lost answer: the worker asks again with the same key, so there is no second charge |
| 6 | Provider answers | `start` | The reference is saved. If that was lost, the provider's message contains our id and joins the two |
| 7 | Customer pays | the provider | Card data never reaches this server |
| 8 | Customer returns | `/payments/:provider/return` | Checked like a webhook. The shop only learns where to send the customer |
| 9 | Webhook arrives | `/webhooks/:provider` | Exact bytes are kept |
| 10 | Signature is checked | the plugin | Wrong or missing: 401, and nothing is stored |
| 11 | Message is stored, then used | `receive` | Repeats stop here. A crash afterwards: the worker continues |
| 12 | Provider is asked for the truth | `sync` | Amount, currency and our reference must match, otherwise nothing is confirmed and the store is told |
| 13 | Order is created | `placeOrder` | One transaction behind locks on the checkout and the cart. `orders.checkout_id` is unique |
| 14 | Stock is sold, gift cards are spent | same transaction | All or nothing |
| 15 | Customer is told | queue in the same transaction | Sent afterwards. A fixed key stops duplicates |
| 16 | Refund | `refundOrder`, `settle` | See below |
| 17 | Reconciliation | `reconciliation.ts` | See below |

If no webhook ever comes, the worker asks the provider by itself: after a minute, later every ten minutes, as long as the payment is open.

**What counts as paid.** Every provider has to prove three things: that it was paid, how much, and for which payment.

| Provider | Proof |
| --- | --- |
| Stripe | The PaymentIntent, asked with our key: state, amount, currency, and our id in its metadata |
| Easypaisa | `transactionStatus` is `PAID`, and the answer has our order number, our store number and the amount. Without one of them nothing is confirmed |
| JazzCash | An answer signed by JazzCash, state `Completed`, payment code `000` or `121`. Its documented inquiry has no amount, which is the one exception: the amount was part of the request that we signed. If the answer does state amount, currency, reference or merchant, they must be ours |
| Bank transfer | A member of staff types the amount and the bank's reference |
| Cash on delivery | A member of staff types the amount that the courier handed over. The order exists before that, and is not called paid |

What of this was checked against what, on 1 January 2027:

| Provider | Official documentation | Sandbox | Stand-ins | Waiting for |
| --- | --- | --- | --- | --- |
| Stripe | Yes: signatures, idempotency keys (kept for at least 24 hours), refund lists (newest first, 100 a page) | No | Yes, also Stripe's own `stripe-mock` | Test keys |
| JazzCash | In part: field names, the signature with its worked example, payment codes. Its public pages do **not** state the addresses of the interface, and the pages on the inquiry could not be opened again on that day | No | Yes | Merchant ID, password, integrity salt, and the addresses from the merchant portal |
| Easypaisa | No official public page exists. Excerpts of the Merchant Integration Guide 4.1.2 list three calls (app, shop, inquiry) and **none for refunds** | No | Yes | Store ID, account number, username, password and the current guide |
| Bank transfer | Not needed | Not needed | Yes | Nothing |
| Cash on delivery | Not needed | Not needed | Yes | Nothing |

**Late money.** A payment can succeed after its checkout has ended. If the goods, the gift cards and a discount code with a limit are still free, the order is created. If the customer had begun again with the same cart, the new checkout gives back what it held, and its payment is called off. If something is gone, or the customer has deleted the account since, the money goes back automatically. Bank transfers that come late are found under **Bank transfers**, by reference or email, and booked there.

**Paid twice.** One payment becomes the order. The other is refunded automatically. That is also true when a customer started to pay, began again with the same cart, and then completed both payments: one cart becomes one order.

## Cash on delivery

This is the one method that needs no contract with anybody. It is also the one where the order comes **before** the money, so it has rules of its own.

Switch it on in the dashboard under **Settings**, or with a program:

```ts
await admin.settings.update({ cashOnDelivery: { maxAmount: 1_000_000, countries: ["PK"], maxOpenOrders: 3 } });
```

The shop then offers it like every other method, with a field for the phone number:

```ts
await commerce.payments.create({ checkoutId, provider: "cash_on_delivery", details: { phone: "0300 1234567" } });
const { order } = await commerce.payments.verify(checkoutId);
if (order?.amountDue) console.log("Please have the cash ready");
```

```mermaid
flowchart LR
  ordered[Ordered<br>payment pending] --> shipped[Shipped]
  shipped --> delivered[Delivered]
  delivered -- staff book the cash --> paid[Paid]
  shipped -- refused --> returned[Returned]
  returned -- staff cancel --> cancelled[Cancelled<br>stock back, no refund]
```

| Step | The order says | What staff do |
| --- | --- | --- |
| Ordered | `paymentStatus: "pending"`, `amountDue: 150000` | Call the customer if you like, then **Mark shipped** |
| The courier brings the money | `paid`, and the event `order.paid` is sent now, not earlier | **Cash received**, with the exact amount and the courier's receipt. `admin.orders.collectCash()` does the same for a program |
| The parcel is refused | `cancelled`, and nothing is refunded | **Mark returned**, then **Cancel order**. The items go back into stock |

- It is refused when something in the cart is a file or a gift card, above your maximum, outside your countries, or without a phone number.
- One email address or phone number can have only so many unpaid orders at a time, three unless you change it. `0300 1234567` and `+92 300 1234567` count as the same phone. This slows down people who order for fun. It does not stop somebody who uses many numbers, so call before you send something expensive.
- A gift card can pay a part, and the courier collects the rest.
- An order that was paid in cash and comes back later is refunded by hand: send the money, then confirm it under **Refunds**.
- There is no fee for it. Add what the courier charges to the price of shipping.
- In the numbers, `due` is what couriers still have to bring, and `uncollected` what never came. Net revenue leaves out the second.
- A program that waits for `order.paid` before it packs a parcel has to listen for `order.created` instead, because such an order is paid last.

## States

```
payment    pending -> succeeded                 the end: money that goes back is a refund of its own
           pending -> failed, cancelled -> succeeded     the provider's word wins, even late
refund     pending -> succeeded -> failed       a bank can return a refund later
           pending -> failed                    never back to pending
cash       pending (the order exists) -> succeeded by staff, or cancelled with the order
order      confirmed -> processing              cancelling -> cancelled, or back if the refund fails
```

## Refunds

```ts
const order = await admin.orders.get(orderId);
const refund = await admin.orders.refund(order.id, { amount: 50000, reason: "Scratched" }, "ticket-1234");
console.log(refund.status); // "succeeded", "pending" or "failed"
```

- The last argument is an idempotency key. Sending the same one again returns the same refund.
- The refund is saved first and sent afterwards. `pending` means it is on its way; the worker finishes it, also after a crash or a lost answer. You do not have to try again.
- An order paid in several ways gives back the provider's money first and gift cards last. `paymentId` picks one payment.
- Refunds can never add up to more than was paid, however many requests arrive at once.
- An order counts as refunded only when the provider says so. Pressing the button changes nothing by itself.
- A refund made in the provider's own dashboard is recorded too.
- Every step is in the payment's history with the person who did it.

**Providers without a refund API.** The refund waits as a payout on the Payments page. Staff send the money, enter the bank reference, and only then it counts.

**Cancelling an order** refunds what is left and then returns the stock. Until the refund is confirmed the order is `cancelling` and cannot ship. If the refund is declined, the order goes back to what it was and nothing is restocked.

**Disputes.** A lost card dispute is recorded as a chargeback, so the order is shown as refunded. The store gets an email when a dispute opens.

## Reconciliation

Webhooks tell the server about single payments. Reconciliation looks at a whole period and finds what no message ever said. It runs once a day for the last three days, and by hand:

```ts
const run = await admin.reconciliation.run({ provider: "stripe", from: "2027-01-01T00:00:00Z", to: "2027-01-08T00:00:00Z" });
for (const issue of run.issues) console.log(issue.kind, issue.status, issue.message);
await admin.reconciliation.resolve(run.issues[0].id, { note: "Refunded in the portal" });
```

| Finds | And then |
| --- | --- |
| `missing_confirmation`: the provider has the money, we had not confirmed it | Repaired: the order is created, or the money goes back |
| `refund_not_recorded`, `refund_state` | Repaired: our record follows the provider |
| `duplicate_payment`, already returned | Noted |
| `duplicate_payment` not returned, `payment_without_order` | Open |
| `unknown_payment`, `missing_at_provider`, `reversed` | Open |
| `amount_mismatch`, `refund_amount_mismatch`, `refund_missing_at_provider` | Open |
| `order_total_mismatch`: our own records disagree | Open |

It repairs only what a normal webhook would have done. Everything else waits for a person, and the store gets an email. The report `reconciliation` has it as CSV.

Stripe and the simulated provider can list all their payments. JazzCash and Easypaisa have no such list, so there every payment we know is looked up one by one, and a payment they have and we never heard of cannot be found this way. Compare their monthly statement for that.

## Names: settle, reconcile, sync

The first version had `settle(provider, ref)`. Phase 3 renamed it to `reconcile`, because *settlement* means the bank paying out the merchant. That was still not exact: it looked at one payment, while reconciliation in accounting compares a whole period. Now there is one word for each thing:

| Function | Responsibility |
| --- | --- |
| `Payments.sync(provider, ref)` | Brings **one payment** in line with the provider. The only way from money to an order |
| `Payments.settle(...)`, private | Moves **one refund** to its final state. The only place where that happens |
| `Reconciliation.run(...)` | Compares **a period** with the provider and reports differences |

Payouts from the provider to your bank account are not tracked.

## Set up a provider

Put the values into `.env`, see [Environment setup](ENVIRONMENT_SETUP.md). With only some of the values the server does not start, and says which are missing.

| Provider | You need | From |
| --- | --- | --- |
| Stripe | Secret key, webhook signing secret, and the publishable key in the shop | Stripe dashboard. Test keys are free |
| JazzCash | Merchant ID, password, integrity salt | JazzCash merchant portal, after approval. There is a sandbox |
| Easypaisa | Store ID, account number, username, password | Easypaisa, after approval |
| Cash on delivery | The most a courier may collect, the countries, unpaid orders per person | Dashboard, Settings |
| Bank transfer | Account title and IBAN | Dashboard, Settings. Only a signed-in person can change them, and the store is told by email |

The pages of the packages say what was confirmed in the providers' documentation and what was not: [Stripe](packages/commerce-stripe/README.md), [JazzCash](packages/commerce-jazzcash/README.md), [Easypaisa](packages/commerce-easypaisa/README.md).

**Before you take real money:** make a payment, a declined payment, a partial and a full refund with the provider's test account, and run a reconciliation afterwards. Nobody has done that yet.

To add another provider, write a [plugin](docs/extend/plugins.md).
