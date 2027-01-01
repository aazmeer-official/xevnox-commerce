// Orders, one order, the account and the pages behind the links in emails.
import { paymentName } from "./counter.js";
import { addressFields, button, commerce, day, field, form, h, line, money, router, say, showCount } from "./shop.js";

const orderState = (o) =>
  o.status === "cancelled"
    ? "cancelled"
    : o.status === "cancelling"
      ? "being cancelled"
      : !o.requiresShipping
        ? "sent by email"
        : { unfulfilled: "being packed", shipped: "on its way", delivered: "delivered" }[o.fulfillmentStatus];
const save = (blob, name) => {
  const a = h("a", { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
};

export async function orders() {
  if (!commerce.auth.isSignedIn()) return signIn();
  const me = await commerce.customers.me().catch((e) => {
    if (e.code === "UNAUTHORIZED") return null;
    throw e;
  });
  if (!me) return signIn();
  const [list, cards, addresses] = await Promise.all([
    commerce.orders.getMyOrders({ limit: 50 }),
    commerce.customers.giftCards.list(),
    commerce.customers.addresses.list(),
  ]);
  const again = (run, text) => async (values) => {
    await run(values);
    await router.render();
    if (text) say(text);
  };
  const leave = (run) => async () => {
    await run();
    showCount({ items: [] });
    await router.render();
  };
  return [
    h("h1", {}, "Your orders"),
    !me.emailVerified &&
      h(
        "p",
        {},
        `We still need to know that ${me.email} is yours. `,
        button(
          "Send the link again",
          async () => {
            await commerce.auth.resendVerification();
            say("The link is on its way.");
          },
          "link",
        ),
      ),
    list.length
      ? h(
          "ul",
          { className: "receipt orders" },
          list.map((o) =>
            h(
              "li",
              {},
              h(
                "span",
                {},
                h("a", { href: `#/order/${o.id}` }, `#${o.number}`),
                ` ${o.items.map((i) => `${i.quantity} x ${i.title}`).join(", ")}, ${orderState(o)}`,
              ),
              h("span", { className: "amount" }, money(o.total)),
            ),
          ),
        )
      : h("p", {}, "Nothing yet. ", h("a", { href: "#/" }, "Look along the shelves")),
    h("h2", {}, "Vouchers"),
    cards.length > 0 &&
      h(
        "ul",
        { className: "receipt" },
        cards.map((c) =>
          line(`Ending in ${c.hint}${c.expiresAt ? `, good until ${day(c.expiresAt)}` : ""}`, c.status === "active" ? c.balance : c.status),
        ),
      ),
    form(
      again(({ code }) => commerce.customers.giftCards.add(code), "It is in your account now."),
      { className: "code" },
      field("Add a voucher by its code", "code", { autocomplete: "off" }),
      h("button", {}, "Add"),
    ),
    h("h2", {}, "Where we bring it"),
    h(
      "ul",
      { className: "receipt" },
      addresses.map((a) =>
        h(
          "li",
          {},
          h("span", {}, [a.address.name, a.address.line1, a.address.city].join(", ")),
          button(
            "Remove",
            again(() => commerce.customers.addresses.remove(a.id)),
            "link",
          ),
        ),
      ),
    ),
    h(
      "details",
      {},
      h("summary", {}, "Add an address"),
      form(
        again((address) => commerce.customers.addresses.create({ address }), "Address saved."),
        { className: "tall" },
        addressFields({ name: me.name }),
        h("button", {}, "Save address"),
      ),
    ),
    h("h2", {}, "You"),
    form(
      again(
        ({ name, currentPassword, newPassword }) =>
          commerce.customers.update({ name, ...(newPassword && { currentPassword, newPassword }) }),
        "Saved.",
      ),
      { className: "tall" },
      field("Name", "name", { value: me.name, autocomplete: "name" }),
      field("Current password", "currentPassword", { type: "password", required: false, autocomplete: "current-password" }),
      field("New password", "newPassword", { type: "password", required: false, minLength: 10, autocomplete: "new-password" }),
      h("button", {}, "Save"),
    ),
    h(
      "p",
      { className: "links" },
      button(
        "Sign out",
        leave(() => commerce.auth.logout()),
        "link",
      ),
      button(
        "Sign out everywhere",
        leave(() => commerce.auth.logoutEverywhere()),
        "link",
      ),
      button(
        "Download my data",
        async () =>
          save(new Blob([JSON.stringify(await commerce.customers.exportData(), null, 2)], { type: "application/json" }), "my-data.json"),
        "link",
      ),
    ),
    h(
      "details",
      {},
      h("summary", {}, "Close my account"),
      form(
        ({ password }) => leave(() => commerce.customers.deleteAccount(password))(),
        { className: "code" },
        field("Your password", "password", { type: "password", autocomplete: "current-password" }),
        h("button", {}, "Close it for good"),
      ),
    ),
  ];
}
function signIn() {
  const after = async () => {
    showCount(await commerce.cart.get());
    await router.render();
  };
  return [
    h("h1", {}, "Your orders"),
    h(
      "div",
      { className: "two" },
      form(
        async (values) => {
          await commerce.auth.login(values);
          await after();
        },
        {},
        h("h2", {}, "Sign in"),
        field("Email", "email", { type: "email", autocomplete: "email" }),
        field("Password", "password", { type: "password", autocomplete: "current-password" }),
        h("button", {}, "Sign in"),
      ),
      form(
        async (values) => {
          await commerce.auth.register(values);
          await after();
        },
        {},
        h("h2", {}, "Open an account"),
        field("Name", "name", { autocomplete: "name" }),
        field("Email", "email", { type: "email", autocomplete: "email" }),
        field("Password (10 characters or more)", "password", { type: "password", minLength: 10, autocomplete: "new-password" }),
        h("button", {}, "Open account"),
      ),
    ),
    h(
      "details",
      {},
      h("summary", {}, "I forgot my password"),
      form(
        async ({ email }) => {
          await commerce.auth.requestPasswordReset(email);
          say("If that address has an account, a link is on its way.");
        },
        { className: "code" },
        field("Email of your account", "email", { type: "email", autocomplete: "email" }),
        h("button", {}, "Send a link"),
      ),
    ),
    h("p", {}, "Bought without an account? The link in your order email opens the order."),
  ];
}

// ---- One order, from the account or through the link in an email ----
export const order = async (_params, id) =>
  orderPage(await commerce.orders.get(id), {
    requestReturn: (input) => commerce.orders.requestReturn(id, input),
    download: (file) => commerce.orders.download(id, file),
    invoice: () => commerce.orders.invoice(id),
  });
export const track = async (params) => {
  const token = params.get("token");
  if (!token) return [h("h1", {}, "Find your order"), h("p", {}, "Open the link in your order email. It leads straight to the order.")];
  return orderPage(await commerce.guestOrders.get(token), {
    requestReturn: (input) => commerce.guestOrders.requestReturn(token, input),
    download: (file) => commerce.guestOrders.download(token, file),
    invoice: () => commerce.guestOrders.invoice(token),
  });
};
const RETURNS = {
  requested: "we are looking at it",
  approved: "please bring or send it back",
  rejected: "not accepted",
  cancelled: "withdrawn",
  received: "we have it, the refund follows",
  refunded: "refunded",
};
function orderPage(o, calls) {
  const back = new Map();
  for (const r of o.returns)
    if (r.status !== "rejected" && r.status !== "cancelled")
      for (const i of r.items) back.set(i.orderItemId, (back.get(i.orderItemId) ?? 0) + i.quantity);
  const returnable = o.items.filter((i) => i.requiresShipping && i.quantity > (back.get(i.id) ?? 0));
  const paper = h("div");
  return [
    h("h1", {}, `Order #${o.number}`),
    h("p", {}, `${day(o.createdAt)}, ${orderState(o)}. `, [o.shipment?.carrier, o.shipment?.trackingNumber].filter(Boolean).join(" ")),
    h(
      "ul",
      { className: "receipt" },
      o.items.map((i) => line(`${i.quantity} x ${i.title}`, i.unitPrice * i.quantity)),
      o.discounts.filter((d) => d.amount).map((d) => line(d.label, -d.amount)),
      o.requiresShipping && line(o.shippingLabel ?? "Delivery", o.shipping),
      o.taxLines.map((t) => line(t.name, t.amount)),
      line("Together", o.total, "sum"),
      o.payments
        .filter((p) => p.status === "succeeded")
        .map((p) => line(p.giftCardHint ? `Voucher ${p.giftCardHint}` : paymentName(p.provider).split(":")[0], p.amount)),
      o.amountDue > 0 && line("To pay in cash at your door", o.amountDue),
      o.refunded > 0 && line("Given back", o.refunded),
      o.refundPending > 0 && line("On its way back to you", o.refundPending),
    ),
    o.downloads.map((d) =>
      h(
        "p",
        {},
        `${d.filename}, ${d.remaining} downloads left `,
        button("Download", async () => {
          save(await calls.download(d.id), d.filename);
          await router.render();
        }),
      ),
    ),
    o.returns.map((r) =>
      h(
        "p",
        {},
        `Return ${r.number}: ${r.items.map((i) => `${i.quantity} x ${i.title}`).join(", ")}, ${RETURNS[r.status]}${r.staffNote ? `. ${r.staffNote}` : ""}.`,
      ),
    ),
    returnable.length > 0 &&
      o.fulfillmentStatus !== "unfulfilled" &&
      o.status !== "cancelled" &&
      h(
        "details",
        {},
        h("summary", {}, "Bring something back"),
        form(
          async ({ reason, ...counts }) => {
            const items = returnable.map((i) => ({ orderItemId: i.id, quantity: Number(counts[i.id] ?? 0) })).filter((i) => i.quantity);
            await calls.requestReturn({ items, reason });
            await router.render();
            say("We have your request and answer by email.");
          },
          { className: "tall" },
          returnable.map((i) =>
            field(`How many: ${i.title}`, i.id, {
              type: "number",
              min: 0,
              max: i.quantity - (back.get(i.id) ?? 0),
              value: returnable.length === 1 ? 1 : 0,
            }),
          ),
          h("label", {}, "What is wrong with it", h("textarea", { name: "reason", required: true, rows: 3, maxLength: 1000 })),
          h("button", {}, "Ask for a return"),
        ),
      ),
    h(
      "p",
      {},
      button("Invoice", async () => {
        // The invoice is a whole HTML page. Without allow-scripts nothing in it can run.
        const frame = h("iframe", {
          title: `Invoice ${o.number}`,
          sandbox: "allow-same-origin allow-modals",
          srcdoc: await calls.invoice(),
        });
        paper.replaceChildren(
          button("Print it", async () => frame.contentWindow.print()),
          frame,
        );
      }),
    ),
    paper,
  ];
}

// ---- Links in emails. Nothing happens before a click: mail scanners open links too. ----
export const verifyEmail = async (params) => [
  h("h1", {}, "Is this your email?"),
  button("Yes, confirm it", async () => {
    await commerce.auth.verifyEmail(params.get("token") ?? "");
    location.hash = "#/orders";
    say("Thank you. Your email is confirmed.");
  }),
];
export const resetPassword = async (params) => [
  h("h1", {}, "Choose a new password"),
  form(
    async ({ password }) => {
      await commerce.auth.resetPassword({ token: params.get("token") ?? "", password });
      location.hash = "#/orders";
      say("Your password is changed. Sign in with the new one.");
    },
    { className: "tall" },
    field("New password (10 characters or more)", "password", { type: "password", minLength: 10, autocomplete: "new-password" }),
    h("button", {}, "Change password"),
  ),
];
