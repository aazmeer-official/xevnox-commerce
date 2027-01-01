// The counter: address, delivery, codes, vouchers and every way to pay.
import { card } from "./card.js";
import {
  addressFields,
  button,
  COUNTRIES,
  choice,
  commerce,
  day,
  field,
  form,
  guard,
  h,
  line,
  money,
  router,
  say,
  showCount,
  store,
} from "./shop.js";

const NAMES = {
  mock: "Demo payment: no card and no charge",
  stripe: "Card",
  jazzcash: "JazzCash wallet",
  "jazzcash-page": "Card, on JazzCash's page",
  easypaisa: "Easypaisa account",
  "easypaisa-shop": "Cash at an Easypaisa shop",
  bank_transfer: "Bank transfer",
  cash_on_delivery: "Cash on delivery",
  gift_card: "Voucher",
};
export const paymentName = (provider) => NAMES[provider] ?? provider;

/** Radio buttons for the methods of this store, and below them the fields the chosen one asks for. */
function paymentMethods() {
  const extra = h("div", { className: "fields" });
  const show = (m) =>
    extra.replaceChildren(
      ...(m?.fields ?? []).map((f) =>
        field(f.label, `pay.${f.name}`, { pattern: f.pattern ?? ".*", inputMode: "numeric", autocomplete: "off" }),
      ),
    );
  const box = h(
    "fieldset",
    {},
    h("legend", {}, "Pay with"),
    store.paymentMethods.map((m, i) =>
      h(
        "label",
        { className: "check" },
        h("input", { type: "radio", name: "provider", value: m.name, checked: i === 0, onchange: () => show(m) }),
        paymentName(m.name),
      ),
    ),
    !store.paymentMethods.length && h("p", {}, "We cannot take payments at the moment."),
    extra,
  );
  show(store.paymentMethods[0]);
  return box;
}
async function pay(checkoutId, { provider, ...values }) {
  const details = Object.fromEntries(
    Object.entries(values)
      .filter(([k]) => k.startsWith("pay."))
      .map(([k, v]) => [k.slice(4), v]),
  );
  const payment = await commerce.payments.create({ checkoutId, provider: provider ?? store.paymentMethods[0]?.name ?? "", details });
  if (commerce.payments.follow(payment.action)) return;
  // Demo only. A real provider asks the customer in its own app or form.
  if (payment.provider === "mock" && payment.status === "pending") await commerce.payments.mockComplete(checkoutId);
  await commerce.payments.verify(checkoutId);
  if (location.hash === "#/thanks") await router.render();
  else location.hash = "#/thanks";
}

/** An input with its own button. Enter presses that button, and not the one that places the order. */
function withButton(input, control) {
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    control.click();
  });
  return h("div", { className: "code" }, input, control);
}

export async function counter() {
  const cart = await commerce.cart.get();
  if (!cart.items.length) {
    location.hash = "#/basket";
    return [];
  }
  const me = commerce.auth.isSignedIn() ? await commerce.customers.me().catch(() => null) : null;
  const [saved, cards] = me ? await Promise.all([commerce.customers.addresses.list(), commerce.customers.giftCards.list()]) : [[], []];
  // Files are taxed where the customer lives. Vouchers are not taxed at all.
  const taxed = cart.requiresShipping || cart.items.some((i) => i.kind === "digital");
  let typed = []; // Voucher codes are money, so they stay in this variable and are never written to the browser's storage.
  const used = h("div");
  const delivery = h("select", { name: "shippingMethodId" });
  const totals = h("ul", { className: "receipt" });
  const go = h("button", {}, "Pay");
  const methods = paymentMethods();
  const code = field("Discount code", "couponCode", { required: false });
  const voucher = field("Voucher code", "giftCard", { required: false, autocomplete: "off" });
  const picked = () => cards.filter((c) => counterForm.elements[`card.${c.id}`]?.checked).map((c) => c.id);
  let quote;
  /** One function decides what goes into the price, for the preview and for the order. */
  const extras = () => ({
    couponCode: counterForm.elements.couponCode.value.trim() || undefined,
    giftCards: typed.length ? typed.map((t) => t.code) : undefined,
    giftCardIds: picked().length ? picked() : undefined,
  });
  async function price() {
    quote = await commerce.cart.quote({
      ...(taxed && { country: counterForm.elements.country.value }),
      ...(cart.requiresShipping && { shippingMethodId: delivery.value }),
      ...extras(),
    });
    totals.replaceChildren(
      line("Goods", quote.subtotal),
      ...quote.discounts.filter((d) => d.amount).map((d) => line(d.label, -d.amount)),
      ...(cart.requiresShipping ? [line("Delivery", quote.shipping)] : []),
      ...quote.taxLines.map((t) => line(t.name, t.amount)),
      ...quote.giftCards.map((c) => line(`Voucher ${c.hint}`, -c.amount)),
      line("To pay", quote.amountDue, "sum"),
    );
    methods.hidden = quote.amountDue === 0;
    for (const input of methods.querySelectorAll("input")) input.disabled = methods.hidden;
    go.textContent = quote.amountDue ? `Pay ${money(quote.amountDue)}` : "Place the order";
  }
  async function vouchers() {
    used.replaceChildren(
      ...typed.map((t) =>
        h(
          "p",
          {},
          `Voucher ending in ${t.hint} is used. `,
          button(
            "Leave it out",
            async () => {
              typed = typed.filter((x) => x !== t);
              await vouchers();
            },
            "link",
          ),
        ),
      ),
    );
    await price();
  }
  async function options() {
    if (cart.requiresShipping) {
      const found = await commerce.cart.shippingOptions({ country: counterForm.elements.country.value });
      delivery.replaceChildren(...found.map((o) => h("option", { value: o.id }, `${o.name}, ${money(o.price)}`)));
      if (!found.length) say("We do not deliver to this country.");
    }
    await price();
  }
  const counterForm = form(
    async ({ email, name, line1, city, postalCode, phone, country, shippingMethodId, ...values }) => {
      const checkout = await commerce.checkout.create({
        email,
        ...extras(),
        ...(cart.requiresShipping && {
          shippingMethodId,
          shippingAddress: { name, line1, city, postalCode, country, ...(phone && { phone }) },
        }),
        expectedTotal: quote.total,
      });
      await pay(checkout.id, values);
    },
    { className: "counter" },
    h(
      "div",
      {},
      field("Email", "email", { type: "email", autocomplete: "email", value: me?.email ?? "" }),
      cart.requiresShipping
        ? [addressFields(saved[0]?.address ?? { name: me?.name }), h("label", {}, "Delivery", delivery)]
        : [
            h("p", {}, "Nothing to deliver. Everything in your basket comes by email."),
            taxed && choice("Country, for the tax", "country", COUNTRIES, "PK"),
          ],
    ),
    h(
      "div",
      {},
      withButton(code, button("Apply", price)),
      cards
        .filter((c) => c.status === "active" && c.balance + c.held > 0)
        .map((c) =>
          h(
            "label",
            { className: "check" },
            h("input", { type: "checkbox", name: `card.${c.id}`, onchange: guard(price) }),
            `My voucher ending in ${c.hint}, ${money(c.balance + c.held)}`,
          ),
        ),
      withButton(
        voucher,
        button("Use voucher", async () => {
          const value = counterForm.elements.giftCard.value.trim();
          const card = await commerce.giftCards.check(value);
          if (!typed.some((t) => t.hint === card.hint)) typed.push({ code: value, hint: card.hint });
          counterForm.elements.giftCard.value = "";
          await vouchers();
        }),
      ),
      used,
      totals,
      methods,
      go,
    ),
  );
  counterForm.elements.country?.addEventListener("change", guard(options));
  delivery.onchange = guard(price);
  await options();
  return [h("h1", {}, "At the counter"), counterForm];
}

let watch;
/** Payment providers send the customer back here. The page shows only what the server confirms. */
export async function thanks() {
  clearTimeout(watch);
  let c = await commerce.checkout.current();
  if (c?.status === "awaiting_payment") c = await commerce.payments.verify(c.id);
  if (!c)
    return [
      h("h1", {}, "No order here"),
      h("p", {}, "The link in your order email opens your order. ", h("a", { href: "#/" }, "Look along the shelves")),
    ];
  if (c.status === "awaiting_payment") return waiting(c);
  if (!c.order)
    return [
      h("h1", {}, `This order is ${c.status}`),
      ...(c.payment?.status === "succeeded"
        ? [h("p", {}, "Your money came after that, so it goes back to you. We email you when it is on its way.")]
        : [
            h("p", {}, "No payment has reached us. ", h("a", { href: "#/basket" }, "Back to your basket")),
            c.payment &&
              h("p", {}, "Paid already? We email you when the money is here: your order if we still have everything, or a refund."),
          ]),
    ];
  showCount({ items: [] });
  return [
    h("h1", {}, `Thank you. Order #${c.order.number} is in.`),
    h(
      "ul",
      { className: "receipt" },
      c.lines.map((l) => line(`${l.quantity} x ${l.title}`, l.unitPrice * l.quantity)),
      c.giftCards.map((g) => line(`Of this with voucher ${g.hint}`, g.amount)),
      c.order.amountDue ? line("To pay in cash at your door", c.order.amountDue, "sum") : line("Paid", c.total, "sum"),
    ),
    h("p", {}, `${c.order.amountDue ? "An email" : "The receipt"} goes to ${c.email}. The link in it opens this order at any time.`),
    !commerce.auth.isSignedIn() &&
      h("p", {}, h("a", { href: "#/orders" }, "Open an account"), " before you order next time, and your orders are kept in one list."),
  ];
}
async function waiting(c) {
  const open = c.payment?.status === "pending" && c.payment;
  if (!open)
    return [
      h("h1", {}, "Let us try that again"),
      c.payment?.failure && h("p", {}, `${c.payment.failure}. Your things are still set aside.`),
      form((values) => pay(c.id, values), { className: "tall" }, paymentMethods(), h("button", {}, `Pay ${money(c.amountDue)}`)),
    ];
  // The same payment again: this starts nothing new and brings back the instructions.
  const { action, clientSecret } = await commerce.payments.create({ checkoutId: c.id, provider: open.provider });
  if (open.provider === "stripe") return card(c, clientSecret);
  watch = setTimeout(() => location.hash === "#/thanks" && router.render(), 5_000);
  if (action?.type === "instructions")
    return [
      h("h1", {}, `Send ${money(action.amount)}`),
      h("p", {}, "Your things are set aside. We confirm the order by email when the money is here."),
      h(
        "ul",
        { className: "receipt" },
        line("Write this as the reference", action.reference, "sum"),
        action.details.map((d) => line(d.label, d.value)),
        action.expiresAt && line("Until", day(action.expiresAt)),
      ),
    ];
  return [
    h("h1", {}, "Waiting for your payment"),
    h("p", {}, `Confirm ${money(c.amountDue)} in the ${paymentName(open.provider)} app. This page notices by itself.`),
  ];
}
