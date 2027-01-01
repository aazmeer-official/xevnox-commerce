# Gift cards

A gift card is money the store owes, so it works like an account and not like a coupon. It never changes the price, the tax or the discount of an order. It changes only how much is left to pay.

## For shoppers

```ts
const card = await commerce.giftCards.balance("ABCD-EFGH-JKLM-NPQR");
console.log(card.balance, card.expiresAt);

const quote = await commerce.cart.quote({ country: "PK", giftCards: ["ABCD-EFGH-JKLM-NPQR"] });
console.log(quote.total, quote.giftCards, quote.amountDue); // total stays, amountDue drops

const checkout = await commerce.checkout.create({
  email: "sana@example.com",
  shippingAddress: address,
  shippingMethodId: methodId,
  giftCards: ["ABCD-EFGH-JKLM-NPQR"],
});
if (checkout.amountDue > 0) await commerce.payments.create({ checkoutId: checkout.id, provider: "stripe" });
else await commerce.payments.create({ checkoutId: checkout.id, provider: "free" }); // Cards paid for everything
```

Up to five cards can pay for one order, in the order the customer gives them. The rest is paid with any other method.

Signed-in customers can save a card, so they do not need the code again:

```ts
const saved = await commerce.customers.giftCards.add("ABCD-EFGH-JKLM-NPQR");
const { entries } = await commerce.customers.giftCards.get(saved.id); // Every movement
await commerce.cart.quote({ country: "PK", giftCardIds: [saved.id] });
```

In React, `useGiftCards()` keeps the chosen cards and hands them to `useQuote` and `useCheckout`.

## For the store

On the Gift cards page of the dashboard, or:

```ts
const [card] = await admin.giftCards.create({ amount: 500000, recipientEmail: "friend@example.com", message: "Eid Mubarak" });
console.log(card.code); // Shown this one time

await admin.giftCards.create({ amount: 200000, quantity: 50, active: false }); // Printed cards, activated at the till
await admin.giftCards.update(card.id, { status: "disabled" }); // And "active" again, or "cancelled" for good
await admin.giftCards.adjust(card.id, { delta: 50000, note: "Apology for the delay" }, "adjust-1234");
const replacement = await admin.giftCards.replaceCode(card.id); // The old code stops working
```

To sell them, create a product of kind `gift_card`. Each variant is worth its price. Nothing is shipped, taxed or discounted, and every unit becomes a card that is emailed to the buyer, or to the `recipientEmail` in the cart line's `metadata`. Gift cards cannot be bought with gift cards.

Managers and owners can create and change cards, support can look at them.

## What happens to the money

Every movement is one row in `gift_card_entries`. Rows can never be changed or deleted, and a trigger keeps the balance equal to their sum.

| Entry | When |
| --- | --- |
| `issue` | The card is created |
| `hold` | A checkout sets money aside. Nobody else can spend it |
| `release` | The checkout was cancelled or ran out |
| `capture` | The order exists, the money is spent |
| `refund` | Money comes back |
| `adjust` | Staff corrected the balance, with a reason |
| `void` | The card was cancelled, the rest is gone |

Example: a card worth 10,000 pays for an order of 15,000. `payments` then has two rows for this order: 10,000 `gift_card` and 5,000 `stripe`. They always add up to the total.

## Rules

- **Codes** have 16 characters from `crypto.randomInt`, 80 random bits, without 0, 1, I and O. Only a hash is stored: whoever reads the database cannot spend the cards. The dashboard shows the last four characters.
- **Guessing** is limited to 20 wrong codes per visitor in 10 minutes, whichever form they are typed into. Unknown, blocked and not yet activated cards all give the same answer.
- **Several people at once.** A card's row is locked while money is set aside. Two checkouts that spend the same card wait for each other, and the second sees what is left. Below zero is impossible: the database refuses it.
- **Expiry** comes from the store's setting or the card. An expired card is refused at the checkout. A checkout that already holds the money may finish.
- **Refunds** go to the other payment first and then back to the card. If the card has expired in the meantime, it gets more time. If it was cancelled, the customer gets a new card by email.
- **Cancelled orders** return both parts. Cards that were bought in the order are blocked while it is cancelled. If one was already spent, the order cannot be cancelled.
- **Late payments.** If the other payment arrives after the checkout has ended, the cards are charged again if they still can be. Otherwise the payment goes back.
- Coupons, promotions and free shipping are worked out before gift cards and do not notice them.

Gift cards are regulated in many countries, for example how long they must be valid. Look up the rules for yours; the software does not know them.

## Tests

`packages/server/test/gift-cards.test.ts` has 28 tests. Among them: ten checkouts that use one card at the same moment never spend more than its balance, one checkout finished from several places charges once, refunds and payments on the same card at the same moment add up, and the ledger cannot be rewritten even with SQL. `tests/e2e/gift-cards.spec.ts` does in a browser what people do: create, activate, spend a part, spend the rest, and try cards that are empty, expired or blocked. `doctor` compares every balance with its ledger.
