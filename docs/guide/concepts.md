# Concepts

The words that appear everywhere, and how they belong together. Ten minutes here save an hour later.

## The big picture

```mermaid
flowchart LR
  customer([Customer]) --> shop[Your shop<br>any framework]
  staff([You and your staff]) --> dashboard[Dashboard]
  shop -- "public key pk_" --> server[XEVNOX server]
  dashboard -- login --> server
  programs[Your programs] -- "secret key sk_" --> server
  server --> database[(PostgreSQL)]
  server <--> providers[Payment providers]
  server --> email[Email]
  server -- webhooks --> programs
```

Your shop shows things and asks. The server decides. That is the whole idea, and the reason why a mistake in the shop can look bad but cannot sell something at the wrong price.

## Words for the catalogue

| Word | Means |
| --- | --- |
| **Store** | One business on the server, with its own products, orders, staff and keys. A server can hold many, and none sees another |
| **Product** | What the customer looks at: a shirt, with text and pictures |
| **Variant** | What the customer buys: the shirt in size M. It has the price, the stock and a SKU. Every product has at least one |
| **SKU** | Your own short name for a variant, such as `SHIRT-M` |
| **Category** | Where a product belongs. A tree: Clothing, then Shirts |
| **Collection** | Products that you put together by hand, such as "New this week" |
| **Location** | A place where stock lies. Most stores have one |

## From cart to order

These four look alike and are not the same. Mixing them up is the most common mistake.

| | What it is | Reserves stock? | Price fixed? |
| --- | --- | :-: | :-: |
| **Cart** | A list of variants and quantities | no | no |
| **Quote** | What this cart would cost right now, with shipping, tax and discounts | no | no |
| **Checkout** | The cart frozen for one purchase, with an address | yes, for 30 minutes | yes |
| **Order** | The purchase itself. It gets a number, and it never goes away | sold | yes |

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Cart
  Cart --> Checkout: customer orders
  Checkout --> Order: the provider confirms the money
  Checkout --> Order: cash on delivery, paid later
  Checkout --> Cart: 30 minutes without a payment
  Order --> [*]
```

An order is made by the server, never by your code. You ask with `payments.verify`, and read `checkout.order`.

## The three states of an order

An order does not have one state but three, because they move separately. A parcel can be delivered and not paid yet.

| Field | Values | Answers |
| --- | --- | --- |
| `status` | `confirmed`, `processing`, `cancelling`, `cancelled` | Is this order going ahead? |
| `paymentStatus` | `pending`, `paid`, `partially_refunded`, `refunded`, `cancelled` | Where is the money? |
| `fulfillmentStatus` | `unfulfilled`, `shipped`, `delivered` | Where is the parcel? |

`pending` and `cancelled` in the middle line only happen with cash on delivery: the money has not come yet, or it never came.

## What happens when somebody pays

```mermaid
sequenceDiagram
  actor C as Customer
  participant S as Your shop
  participant X as XEVNOX server
  participant P as Payment provider
  C->>S: Order
  S->>X: checkout.create
  X-->>S: fixed prices, stock reserved
  S->>X: payments.create
  X->>P: start a payment
  P-->>C: payment page
  C->>P: pays
  P->>X: message: paid
  X->>P: really? how much?
  P-->>X: yes, 1,500
  X->>X: order, stock, email: all or nothing
  C->>S: comes back
  S->>X: payments.verify
  X-->>S: the order
```

If the customer closes the browser after paying, the last three lines do not happen. The order is there all the same.

## Money is a whole number

Every amount is in the smallest unit of the currency: `1999` is $19.99, and `150000` is PKR 1,500.00. Computers make mistakes with decimal fractions, and never with whole numbers. Show amounts with `formatMoney(amount, currency)`. Do not calculate with them: take totals from the quote, the checkout or the order.

## Keys

| | Begins with | May be in a browser | Can do |
| --- | --- | :-: | --- |
| Public key | `pk_` | yes | Read products, use its own carts and checkouts |
| Secret key | `sk_` | **never** | What you allowed when you made it, up to everything except staff, keys and bank details |

## Who tells whom

- **Webhook:** the server tells *your* programs that something happened, for example `order.paid`. See [Webhooks](../../WEBHOOKS.md).
- **Plugin:** a piece of code that runs *in* the server and teaches it something new, such as another payment provider. See [Plugins](../extend/plugins.md).
- **Worker:** the part of the server that does things later: emails, webhooks, asking about open payments. It starts by itself.

Next: [build a shop from an empty page](tutorial.md).
