# Tutorial: a shop from an empty page

In about half an hour you write a small shop by hand: products, a cart, a checkout that takes simulated payments and cash on delivery. No framework, about 150 lines. Afterwards you know every part that a bigger shop is made of.

You need to know some HTML and JavaScript. You do not need to know anything about shops, databases or payments.

> [!NOTE]
> The code on this page is run by a test. It builds exactly these files and buys with them in a real browser, so if something does not work for you, compare it with the page first.

## 1. Get a server

Make a new project from the template `typescript`, as shown in [A new shop](new-shop.md). Until the packages are on npm, follow [Not on npm yet](new-shop.md#not-on-npm-yet) there. The code below uses the separate packages; with the one package write `xevnox` instead of `@xevnox/commerce`. Then:

```sh
cd my-store
npm run setup    # prints your login for the dashboard. Keep it
npm run dev
```

The dashboard on http://localhost:4000/admin and the finished template on http://localhost:3000 both work now. The server stays. The shop you write yourself: stop the program with Ctrl+C, and **delete everything in `shop/src`**.

`setup` has written two lines into `shop/.env.local`, the address of the server and the public key of your store. The key may be seen by everybody. It can read products and fill its own carts, nothing else.

## 2. The page

Replace `shop/index.html`. It has a place for everything that the code will fill.

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>My shop</title>
  </head>
  <body>
    <h1>My shop</h1>
    <p id="message" role="status"></p>
    <ul id="products"></ul>

    <h2>Cart</h2>
    <ul id="cart"></ul>

    <form id="checkout" hidden>
      <p><label>Email <input name="email" type="email" required /></label></p>
      <p><label>Name <input name="name" required /></label></p>
      <p><label>Street and house <input name="line1" required /></label></p>
      <p><label>City <input name="city" required /></label></p>
      <fieldset id="payment"><legend>Payment</legend></fieldset>
      <p id="total"></p>
      <button>Order</button>
    </form>

    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
```

## 3. Talk to the server

One client for the whole shop. It remembers the cart in the browser.

```ts
// src/commerce.ts
import { createCommerce, formatMoney } from "@xevnox/commerce";

export const commerce = createCommerce({
  apiUrl: import.meta.env.VITE_COMMERCE_API_URL,
  publicKey: import.meta.env.VITE_COMMERCE_PUBLIC_KEY,
});
export const store = await commerce.store.get();

/** Amounts are whole numbers in the smallest unit: 1999 is 19.99. */
export const money = (amount: number) => formatMoney(amount, store.currency);
```

And three small helpers for the page:

```ts
// src/page.ts
import { CommerceError } from "@xevnox/commerce";

export const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export const say = (text: string) => {
  byId("message").textContent = text;
};

/** Does something, and shows the reason when the server refuses. Its messages are written for customers. */
export async function attempt(action: () => Promise<void>) {
  say("");
  try {
    await action();
  } catch (error) {
    if (!(error instanceof CommerceError)) throw error;
    say(error.message);
  }
}
```

`attempt` is all the error handling this shop needs. Sold out, wrong phone number, no connection: the SDK always throws a `CommerceError`. [Errors](../storefront/errors.md) has the list.

## 4. Show the products

```ts
// src/products.ts
import { commerce, money } from "./commerce";
import { attempt, byId } from "./page";

export async function showProducts(changed: () => Promise<void>) {
  const { items } = await commerce.products.list({ limit: 50 });
  const rows = items.flatMap((product) =>
    product.variants.map((variant) => {
      const row = document.createElement("li");
      const size = product.variants.length > 1 ? `, ${variant.title}` : "";
      row.textContent = `${product.title}${size}: ${money(variant.price)} `;
      const button = document.createElement("button");
      button.textContent = variant.available > 0 ? "Add to cart" : "Sold out";
      button.disabled = variant.available === 0;
      button.onclick = () =>
        attempt(async () => {
          await commerce.cart.add(variant.id);
          await changed();
        });
      row.append(button);
      return row;
    }),
  );
  byId("products").replaceChildren(...rows);
}
```

**What is a variant?** What a customer really buys: the shirt in size M. It has the price and the stock. A product without choices has exactly one.

Notice what the code does not send: a price. The browser says *which* variant and *how many*. Everything else is the server's business, so there is nothing to cheat with.

## 5. Show the cart

```ts
// src/cart.ts
import type { Cart } from "@xevnox/commerce";
import { commerce, money } from "./commerce";
import { attempt, byId } from "./page";

export async function showCart(changed: () => Promise<void>): Promise<Cart> {
  const cart = await commerce.cart.get();
  const rows = cart.items.map((item) => {
    const row = document.createElement("li");
    row.textContent = `${item.quantity} × ${item.title}: ${money(item.unitPrice * item.quantity)} `;
    const button = document.createElement("button");
    button.textContent = "Remove";
    button.onclick = () =>
      attempt(async () => {
        await commerce.cart.remove(item.id);
        await changed();
      });
    row.append(button);
    return row;
  });
  byId("cart").replaceChildren(...rows);
  return cart;
}
```

## 6. Totals and payment methods

Shipping, tax and discounts are not yours to calculate either. A **quote** is the exact amount that an order would cost right now. It reserves nothing, so ask as often as you like.

```ts
// src/checkout.ts
import type { ShippingOption } from "@xevnox/commerce";
import { commerce, money, store } from "./commerce";
import { byId, say } from "./page";

const country = "PK"; // This shop sends to one country. Two letters
const names: Record<string, string> = {
  mock: "Simulated payment",
  cash_on_delivery: "Cash on delivery",
  bank_transfer: "Bank transfer",
};
let method: ShippingOption | undefined;
let total = 0;

export async function showTotal() {
  [method] = await commerce.cart.shippingOptions({ country });
  const quote = await commerce.cart.quote({ country, shippingMethodId: method?.id });
  total = quote.total;
  byId("total").textContent = `To pay: ${money(quote.total)}, with ${money(quote.shipping)} for shipping`;
}

/** One choice for every method that the store offers, with the fields that this method asks for. */
export function showPaymentMethods() {
  for (const { name, fields } of store.paymentMethods) {
    const label = document.createElement("label");
    const choice = document.createElement("input");
    Object.assign(choice, { type: "radio", name: "provider", value: name, required: true });
    label.append(choice, names[name] ?? name);
    const details = document.createElement("fieldset");
    details.hidden = details.disabled = true; // A disabled field is not sent and not required
    for (const field of fields) {
      const input = document.createElement("input");
      Object.assign(input, { name: field.name, required: true, pattern: field.pattern });
      const text = document.createElement("label");
      text.append(field.label, " ", input);
      details.append(text);
    }
    byId("payment").append(label, details);
    byId("payment").addEventListener("change", () => {
      details.hidden = details.disabled = !choice.checked || fields.length === 0;
    });
  }
}

export async function order(form: HTMLFormElement) {
  const { email, name, line1, city, provider, ...details } = Object.fromEntries(new FormData(form)) as Record<string, string>;
  const checkout = await commerce.checkout.create({
    email: email!,
    shippingAddress: { name: name!, line1: line1!, city: city!, country },
    shippingMethodId: method?.id,
    expectedTotal: total, // If a price changed since the customer looked, the server refuses instead of taking more
  });
  const payment = await commerce.payments.create({ checkoutId: checkout.id, provider: provider!, details });
  if (provider === "mock") await commerce.payments.mockComplete(checkout.id); // Only in development
  if (commerce.payments.follow(payment.action)) return; // The browser is on its way to a payment page
  if (payment.action?.type === "instructions") {
    say(payment.action.details.map((d) => `${d.label}: ${d.value}`).join(", ")); // Where to send a bank transfer
    return;
  }
  await showResult(checkout.id);
}

/** Asks the server what became of it. Never decide that yourself. */
export async function showResult(checkoutId: string) {
  const { order, payment } = await commerce.payments.verify(checkoutId);
  if (order?.amountDue) say(`Order ${order.number} is on its way. Please have ${money(order.amountDue)} ready in cash.`);
  else if (order) say(`Thank you! Order ${order.number} is paid.`);
  else say(payment?.failure ?? "We are waiting for your payment.");
}
```

The most important line is the one with `verify`. A customer who comes back to your page has proven nothing: they may have closed the payment page or typed the address by hand. Only the server asks the provider, and only then there is an order.

## 7. Put it together

```ts
// src/main.ts
import { showCart } from "./cart";
import { order, showPaymentMethods, showResult, showTotal } from "./checkout";
import { commerce } from "./commerce";
import { attempt, byId } from "./page";
import { showProducts } from "./products";

async function refresh() {
  const cart = await showCart(refresh);
  const empty = cart.items.length === 0;
  byId("checkout").hidden = empty;
  if (!empty) await showTotal();
}

byId("checkout").onsubmit = (event) => {
  event.preventDefault();
  void attempt(async () => {
    await order(event.target as HTMLFormElement);
    await showProducts(refresh); // The stock has changed
    await refresh();
  });
};

await attempt(async () => {
  showPaymentMethods();
  await showProducts(refresh);
  await refresh();
  // Somebody who returns from a payment page, or has closed the browser while paying
  const last = await commerce.checkout.current();
  if (last?.status === "awaiting_payment") await showResult(last.id);
});
```

Start it with `npm run dev` and buy something with the simulated payment. Then look at http://localhost:4000/admin: the order is there, the stock has gone down, and the terminal shows the email that the customer would get.

## 8. Sell with cash on delivery

In the dashboard open **Settings**, find **Cash on delivery** and press **Accept cash on delivery**. Reload your shop.

There is a new choice, and it asks for a phone number. You did not write a line for that, because `showPaymentMethods` shows whatever the store offers. Bank transfer, JazzCash or a method that does not exist yet appear in the same way.

Order something with it. This order is not paid yet, and your shop says so. In the dashboard you mark it as shipped, and when the courier brings the money, as paid. [Cash on delivery](../../PAYMENTS.md#cash-on-delivery) explains the whole way.

## 9. Try to break it

- **Buy the last one twice.** Set the stock of a product to 1 in the dashboard. Open the shop in a normal and in a private window, so that you are two customers. Put it in both carts and order in both. One gets it. The other is told.
- **Change a price** in the dashboard while an order form is open, and press Order. The shop says that the price has changed and takes nothing.
- **Close the window** between ordering and paying, and open the shop again.

You did not write code for any of these.

## Where to go from here

| You want | Read |
| --- | --- |
| A page for every product, with pictures and search | [Products](../storefront/products.md) |
| Discount codes and gift cards | [Cart](../storefront/cart.md#totals-coupons-shipping-and-gift-cards) |
| Customer accounts and "my orders" | [Customer accounts](../storefront/customers.md) |
| The same in React or Next.js, with less code | [React](../integrations/react.md), [Next.js](../integrations/nextjs.md) |
| To understand the words used here | [Concepts](concepts.md) |
| To put it on the internet | [Going live](../operate/going-live.md) |
