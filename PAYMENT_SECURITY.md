# Payment security

What could go wrong with money, what stops it, and which test shows that it does. Tests without a file name are in `packages/server/test/payments.test.ts`. Run them with `pnpm test`.

## Who is believed

| Source | Believed? |
| --- | --- |
| The browser | Never. It may say which checkout and which provider. It cannot state a price, a status or an amount |
| The page after the payment | No. It only makes the server look |
| A webhook with a valid signature | Only as a reason to look. Amount, currency and reference in it must match, and then the provider is asked again |
| The provider's answer to our own question | Yes, if amount, currency and our payment id match our record |
| A member of staff who has the cash of a delivery | Yes, with the exact amount, once. Until then the order exists and says `pending` |
| A member of staff who confirms a bank transfer | Yes, with the exact amount and a bank reference that was never used before. It is written to the activity log |

## Attacks and accidents

| What happens | What stops it | Test |
| --- | --- | --- |
| Five identical webhooks at the same moment | `payment_events` has the primary key (provider, event id). One insert wins, four find the row and answer 200 | "handles five identical webhooks at the same moment once" |
| The same event after a restart or deployment | The row is in the database and is never deleted | "ignores a duplicate that arrives after the server was restarted" |
| Different messages, the returning customer and the worker all at once | A row lock on the checkout, and `orders.checkout_id` is unique | "creates one order when different messages, the returning customer and the worker all come at once" |
| Another request changes the checkout in the same moment | The same lock. Whoever waited works with the new state | "waits for another change to the same checkout, and then works with the new state instead of the old one" |
| Forged, missing or foreign signature | Checked over the exact bytes before anything is stored | "refuses a missing, wrong or foreign signature and stores nothing" |
| A recorded message is sent again later | Stripe's timestamp may be five minutes old at most. A known event id does nothing at any age | "refuses a replay that is older than five minutes, and ignores a fresh copy of an old event" |
| A test event is sent to a live server | `livemode` must fit the key | "refuses live events on a test server" |
| The signing secret is being changed | Several secrets can be valid at once | "accepts the old and the new secret while it is being rolled" |
| The amount was changed on the way or at the provider | Compared twice: in the message and in the provider's answer. The payment fails, staff get an email | "does not trust the provider's answer either when the amount is different there" |
| Another currency, or the id of another payment | The same checks | The same test with "currency" and "reference", and "never lets a message about one payment touch another customer's order" |
| A payment we do not know | Kept aside, retried a few times in case it is ours, never an error for the provider | "keeps an unknown transaction aside without answering with an error" |
| The customer claims to have paid | There is no such request. `sync` has no body | `integration.test.ts` "a signed event alone cannot mark an unpaid intent as paid" |
| The customer sends their own price | Unknown fields are refused | `integration.test.ts` "ignores client-supplied prices" |
| The customer pays twice | The second payment is refunded | "returns the extra money when a customer pays twice" |
| The customer begins again with the same cart, and then both payments arrive | A lock on the cart. One cart becomes one order, the other payment is refunded | "make one order when both payments arrive at the same moment", and the same one after the other |
| A discount code with a limit is used up before late money arrives | The limit is checked again under the lock that checkouts use | "goes back when the limit of the discount code … was reached in the meantime" |
| Several requests start the same payment at the same moment | One conditional `UPDATE` picks exactly one that may ask for the money. The others only look | `audit.test.ts` "asks the gateway for the money exactly once" |
| The server dies after that and before the answer | Nobody can know whether the request went out. For two minutes it is only looked at. After that the customer can start a new one, and the old one is still watched. **Both could then be confirmed on the phone**: that makes one order, and the other payment goes back | `audit.test.ts` "does not block the customer forever when the server died …" |
| The provider says "paid" but not how much, or for what | Not confirmed and not refused. Staff get one email, and the server keeps asking | `audit.test.ts` "is not believed when it leaves out …" |
| The pay button is pressed twice, or the answer is lost | One open payment per checkout, and our row id is the provider's idempotency key | `integration.test.ts` "retrying payment creation reuses one intent" |
| JazzCash cannot recognise repeats | A repeated request only looks and never asks for money again | `providers.test.ts` "does not ask for the money twice when the answer is lost or the button is pressed again" |
| An answer in JazzCash's name has a wrong signature, or Easypaisa answers about another payment | The answer is thrown away. The payment stays open and is asked about again | `providers.test.ts` "does not believe an answer that is signed with another key", "does not believe a paid answer about another …" |
| A gateway answers something unknown | Counts as "still waiting", never as paid | `providers.test.ts` "never reads an answer it does not know as paid" |
| Several refunds at the same moment | The order and its payments are locked, and the remaining amount is worked out inside the lock | "never pays back more than was paid, however many requests arrive at once" |
| The same refund request many times | `refunds` has a unique idempotency key per store | "treats the same request sent many times as one refund" |
| A refund is declined | The order stays as it was, nothing is restocked, staff are told | "a declined refund changes nothing and is reported" |
| A refund is reported as failed after it had succeeded | It moves to `failed` once, and never back | "late messages never move a refund backwards", `hardening.test.ts` "never moves backwards and ignores duplicates" |
| Somebody keeps the gift cards and takes the money back | Unspent cards must be cancelled first, spent ones are not refunded | `gift-cards.test.ts` "blocks the cards while the order is cancelled, and refuses when one was spent" |
| One bank reference is used to confirm two orders | References are unique per store | "shows the details, reserves longer, and confirms only the exact amount with a fresh reference" |
| A stolen server key redirects bank transfers | Bank details can only be changed by a signed-in person, and the store gets an email | "is offered only when the store has set it up, and a server key cannot change the account" |
| Simulated payments in production | The server does not start | `hardening.test.ts` "refuses mock payments when NODE_ENV is …" |

## Crashes

`crash.test.ts` starts real server processes and ends them with `SIGKILL` at the worst moment, then starts a new one:

| The server dies | Afterwards |
| --- | --- |
| After a webhook was stored, before anything was done | The worker finishes it: one order |
| In the middle of the transaction that creates the order | Nothing of it is visible. The next attempt creates it once |
| After Stripe booked a refund, before we heard of it | The refund is looked up at Stripe, not sent again |
| Between the refund and the stock of a cancelled order | The cancellation is finished, the stock returns once |
| While Stripe is creating the payment | The same key gives the same payment |
| While a checkout reserves stock | Nothing stays reserved |

Two more cases lose only the answer: the database commits but the server never learns it, and the provider gives up waiting and sends the message again while the first one is still being handled. Both end with one order.

`scripts/docker-smoke.mjs` does it with containers: it ends the API and then the database process from outside and checks that both come back with the order intact.

## Checks on the checks

`node scripts/check-tests.mjs` removes 71 protections from the code one at a time, for example the unique key for events, the amount check and the row locks, and runs the tests each time. All 71 removals are noticed, so the tests above really fail when the protection is missing. This check has already earned its place: five protections worked but had no test that would have noticed their loss, among them the currency in the provider's answer and JazzCash's signature on it. They have one now.

## Card data

Card numbers are typed into the provider's form or page. They never reach this server, its logs or its database. Whether and how PCI DSS applies to your shop is between you and your provider. No compliance with any standard is claimed here.

## What is left

- **No payment was ever made with a real account** of Stripe, JazzCash or Easypaisa. Endpoint addresses and some answers of the two Pakistani gateways come from open source integrations and not from an official page, see their package pages.
- JazzCash's card page needs the merchant password as a hidden form field. That is JazzCash's design. The wallet does not have this weakness and is the default.
- Cash on delivery trusts the customer until the parcel is accepted. The limits per order and per person make abuse smaller, not impossible. Booking the cash is only as reliable as the person who does it, like a bank transfer.
- A bank transfer is only as reliable as the person who confirms it. Give `payments:write` to few people.
- Providers are trusted to tell the truth about their own payments.
- The payment code was reviewed by its author, with tests and deliberate sabotage, and by nobody else. Let somebody independent look at it before large sums depend on it.
