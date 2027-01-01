import "./shop.css";
import { type Address, type Checkout, CommerceError, formatMoney, type TrackedOrder } from "@xevnox/commerce";
import { commerce } from "./commerce";
import { field, form, go, h, link, sums } from "./dom";

type Content = (Node | string | false | null | undefined)[];
const store = await commerce.store.get();
const money = (amount: number) => formatMoney(amount, store.currency);
const main = document.getElementById("main")!;

// ---- Products ----
async function home(query: URLSearchParams): Promise<Content> {
  const [category, search] = [query.get("category") ?? undefined, query.get("search") ?? undefined];
  // Show more than 50 products with limit and offset.
  const [products, categories] = await Promise.all([commerce.products.list({ category, search, limit: 50 }), commerce.categories.list()]);
  const box = h("input", { name: "search", type: "search", "aria-label": "Search products", placeholder: "Search", value: search });
  return [
    h("h1", {}, search ? `Results for ${search}` : (category ?? "All products")),
    h(
      "div",
      { class: "filters" },
      link("/", "All"),
      categories.map((c) => link(`/?category=${encodeURIComponent(c.name)}`, c.name)),
      form("Search", box, async (values) => go(`/?${new URLSearchParams(values)}`), { role: "search" }),
    ),
    products.items.length
      ? h(
          "ul",
          { class: "grid" },
          products.items.map((p) => {
            const prices = p.variants.map((v) => v.price);
            return h(
              "li",
              {},
              link(
                `/products/${p.slug}`,
                p.images[0] && h("img", { src: p.images[0], alt: "" }),
                h("strong", {}, p.title),
                h("span", { class: "soft" }, Math.min(...prices) < Math.max(...prices) && "from ", money(Math.min(...prices))),
              ),
            );
          }),
        )
      : h("p", {}, "Nothing matches. Try another word or category."),
  ];
}
async function product(slug: string): Promise<Content> {
  const p = await commerce.products.get(slug);
  const first = p.variants.find((v) => v.available > 0);
  const price = h("p", { class: "price" }, money((first ?? p.variants[0]!).price));
  const added = h("p", { role: "status" });
  const choices = h(
    "fieldset",
    {},
    p.variants.length > 1 && h("legend", {}, Object.keys(p.variants[0]!.options).join(", ") || "Kind"),
    p.variants.length > 1 &&
      p.variants.map((v) =>
        h(
          "label",
          {},
          h("input", {
            type: "radio",
            name: "variant",
            value: v.id,
            checked: v === first,
            disabled: v.available < 1,
            onchange: () => price.replaceChildren(money(v.price)),
          }),
          v.title,
          v.available < 1 && ", sold out",
        ),
      ),
  );
  const buy = async (values: Record<string, string>) => {
    await commerce.cart.add(values.variant ?? first!.id);
    await header();
    added.replaceChildren("Added. ", link("/cart", "Go to the cart"));
  };
  return [
    h(
      "div",
      { class: "columns" },
      h("div", {}, p.images[0] && h("img", { src: p.images[0], alt: p.title })),
      h(
        "div",
        {},
        h("h1", {}, p.title),
        price,
        h("p", {}, p.description),
        first ? form("Add to cart", choices, buy) : h("p", {}, "Sold out"),
        added,
      ),
    ),
  ];
}

// ---- Cart ----
async function cart(): Promise<Content> {
  const { items, subtotal } = await commerce.cart.get();
  if (!items.length) return [h("h1", {}, "Your cart is empty"), link("/", "See all products")];
  const change = (run: () => Promise<unknown>) => async () => {
    await run().catch((e: CommerceError) => alert(e.message));
    await show();
  };
  return [
    h("h1", {}, "Cart"),
    sums(
      items.map((i) => {
        const quantity = h("input", { type: "number", min: 1, value: i.quantity, "aria-label": `Quantity of ${i.title}` });
        quantity.addEventListener(
          "change",
          change(() => commerce.cart.update(i.id, { quantity: quantity.valueAsNumber })),
        );
        const remove = h("button", { type: "button", class: "quiet", "aria-label": `Remove ${i.title}` }, "Remove");
        remove.addEventListener(
          "click",
          change(() => commerce.cart.remove(i.id)),
        );
        const title = i.variantTitle === "Default" ? i.title : `${i.title}, ${i.variantTitle}`;
        const problem = !i.purchasable && h("p", { role: "alert" }, i.available > 0 ? `Only ${i.available} left` : "Sold out");
        return [
          [link(`/products/${i.slug}`, title), problem, h("div", { class: "inline" }, quantity, remove)],
          money(i.unitPrice * i.quantity),
        ];
      }),
      ["Goods", money(subtotal)],
    ),
    h("p", {}, "Shipping and tax are added at the checkout."),
    h("button", { type: "button", onclick: () => go("/checkout") }, "Check out"),
  ];
}

// ---- Checkout: where to, then shipping, total and payment. The server works out every amount. ----
const COUNTRIES = ["__COUNTRY__", "US", "GB", "DE", "PK", "AE", "IN", "CA", "AU"].filter((c, i, all) => all.indexOf(c) === i);
const countryName = (code: string) => new Intl.DisplayNames("en", { type: "region" }).of(code) ?? code;
const METHODS: Record<string, string> = {
  mock: "Simulated payment, for trying out",
  stripe: "Card",
  bank_transfer: "Bank transfer",
  cash_on_delivery: "Cash on delivery",
};
const methodFields = () =>
  h(
    "fieldset",
    {},
    h("legend", {}, "Payment"),
    store.paymentMethods.map((m, i) => [
      h("label", {}, h("input", { type: "radio", name: "provider", value: m.name, checked: i === 0 }), METHODS[m.name] ?? m.name),
      m.fields.map((f) => field(f.label, f.name, { pattern: f.pattern, required: store.paymentMethods.length === 1 })),
    ]),
  );
async function startPayment(checkoutId: string, { provider = "", ...details }: Record<string, string>) {
  const payment = await commerce.payments.create({ checkoutId, provider, details });
  if (!commerce.payments.follow(payment.action)) go("/order");
}
async function checkout(): Promise<Content> {
  const [current, me] = await Promise.all([
    commerce.cart.get(),
    commerce.auth.isSignedIn() ? commerce.customers.me().catch(() => null) : null,
  ]);
  if (!current.items.length) return [h("h1", {}, "Nothing to check out"), link("/", "See all products")];
  const fields = [
    field("Email", "email", { type: "email", autocomplete: "email", value: me?.email }),
    field("Name", "name", { autocomplete: "name", value: me?.name }),
    field("Street and number", "line1", { autocomplete: "address-line1" }),
    field("City", "city", { autocomplete: "address-level2" }),
    field("Postal code", "postalCode", { autocomplete: "postal-code", required: false }),
    h(
      "label",
      {},
      "Country",
      h(
        "select",
        { name: "country" },
        COUNTRIES.map((c) => h("option", { value: c }, countryName(c))),
      ),
    ),
  ];
  return [
    h("h1", {}, "Where should it go?"),
    form("Continue", fields, async ({ email = "", ...address }) => {
      const to = address as unknown as Address;
      const options = await commerce.cart.shippingOptions(to);
      if (!options.length) throw new CommerceError("SHIPPING_UNAVAILABLE", "We do not ship to this country.", 0);
      main.replaceChildren(h("h1", {}, "Check out"), await finish(email, to, options));
    }),
  ];
}
async function finish(email: string, address: Address, options: { id: string; name: string; price: number }[]) {
  const choice = { shippingMethodId: options[0]!.id, couponCode: undefined as string | undefined };
  const quoted = () => commerce.cart.quote({ ...address, ...choice });
  let quote = await quoted();
  const totals = h("div");
  const draw = () =>
    totals.replaceChildren(
      sums(
        [
          ["Goods", money(quote.subtotal)],
          ...quote.discounts.map((d): [string, string] => [d.label, money(-d.amount)]),
          ["Shipping", money(quote.shipping)],
          ...quote.taxLines.map((t): [string, string] => [t.name, money(t.amount)]),
        ],
        ["Total", money(quote.total)],
      ),
    );
  draw();
  const shipping = h(
    "fieldset",
    {},
    h("legend", {}, "Shipping"),
    options.map((o) => {
      const choose = async () => {
        choice.shippingMethodId = o.id;
        quote = await quoted();
        draw();
      };
      return h(
        "label",
        {},
        h("input", { type: "radio", name: "shipping", checked: o === options[0], onchange: choose }),
        `${o.name}, ${money(o.price)}`,
      );
    }),
  );
  return h(
    "div",
    { class: "columns" },
    h(
      "div",
      {},
      h("p", {}, `To ${address.name}, ${address.line1}, ${address.city}, ${countryName(address.country)}.`),
      form("Place order", [shipping, methodFields()], async ({ shipping: _chosen, ...payment }) => {
        // Reserves the goods. If a price has changed since it was shown, the server refuses instead of charging something else.
        const c = await commerce.checkout.create({ email, shippingAddress: address, ...choice, expectedTotal: quote.total });
        await startPayment(c.id, payment);
      }),
    ),
    h(
      "div",
      {},
      totals,
      form("Apply", field("Discount code", "code"), async ({ code }) => {
        quote = await commerce.cart.quote({ ...address, ...choice, couponCode: code });
        choice.couponCode = code;
        draw();
      }),
    ),
  );
}

/** From "pay" to "paid". Payment pages send the customer back here. Only what the server confirms counts, never that somebody arrived on this page. */
async function order(): Promise<Content> {
  let c = await commerce.checkout.current();
  if (c?.status === "awaiting_payment") c = await commerce.payments.verify(c.id);
  if (!c) return [h("h1", {}, "No order yet"), h("p", {}, "Ordered before? Open the link in your order email, or look into your account.")];
  await header();
  if (c.status === "awaiting_payment") return paying(c);
  if (!c.order)
    return [h("h1", {}, `This checkout is ${c.status}`), h("p", {}, "Nothing was ordered. ", link("/cart", "Back to the cart"))];
  return [
    h("h1", {}, `Order ${c.order.number} is confirmed`),
    h("p", {}, `We have sent ${c.order.amountDue ? "the details" : "a receipt"} to ${c.email}.`),
    sums(
      c.lines.map((l) => [`${l.quantity} x ${l.title}`, money(l.unitPrice * l.quantity)]),
      c.order.amountDue ? ["To pay in cash on delivery", money(c.order.amountDue)] : ["Paid with shipping and tax", money(c.total)],
    ),
  ];
}
async function paying(c: Checkout): Promise<Content> {
  const due = money(c.amountDue);
  if (c.payment?.status !== "pending")
    return [
      h("h1", {}, `Pay ${due}`),
      c.payment?.failure && h("p", { role: "alert" }, `${c.payment.failure}. Your goods are still reserved, so you can try again.`),
      form("Pay", methodFields(), async (values) => {
        await startPayment(c.id, values);
        await show();
      }),
    ];
  if (c.payment.provider === "mock") {
    const end = (outcome: "succeeded" | "failed") => async () => {
      await commerce.payments.mockComplete(c.id, outcome);
      await show();
    };
    return [
      h("h1", {}, `Simulated payment of ${due}`),
      h("p", {}, "This stands in for a payment provider while you develop. No money moves."),
      h("button", { type: "button", onclick: end("succeeded") }, "Approve payment"),
      h("button", { type: "button", class: "quiet", onclick: end("failed") }, "Decline payment"),
    ];
  }
  // Asking again continues the same payment and starts no second one.
  const { action } = await commerce.payments.create({ checkoutId: c.id, provider: c.payment.provider });
  const details = action?.type === "instructions" ? [{ label: "Reference", value: action.reference }, ...action.details] : [];
  setTimeout(() => location.pathname === "/order" && void show(), 5000);
  return [
    h("h1", {}, `Waiting for your payment of ${due}`),
    h(
      "dl",
      {},
      details.map((d) => h("div", {}, h("dt", { class: "soft" }, d.label), h("dd", {}, d.value))),
    ),
    h("p", { role: "status" }, "This page notices by itself when the money has arrived."),
  ];
}

// ---- Account ----
async function account(): Promise<Content> {
  if (!commerce.auth.isSignedIn()) {
    const email = () => field("Email", "email", { type: "email", autocomplete: "email" });
    const password = (attributes: object) => field("Password", "password", { type: "password", ...attributes });
    const sent = h("p", { role: "status" });
    return [
      h("h1", {}, "Your account"),
      h(
        "div",
        { class: "columns" },
        h(
          "div",
          {},
          h("h2", {}, "Sign in"),
          form("Sign in", [email(), password({ autocomplete: "current-password" })], async (v) => {
            await commerce.auth.login({ email: v.email ?? "", password: v.password ?? "" });
            await show();
          }),
        ),
        h(
          "div",
          {},
          h("h2", {}, "Create account"),
          form(
            "Create account",
            [field("Name", "name", { autocomplete: "name" }), email(), password({ autocomplete: "new-password", minlength: 10 })],
            async (v) => {
              await commerce.auth.register({ name: v.name ?? "", email: v.email ?? "", password: v.password ?? "" });
              await show();
            },
          ),
        ),
        h(
          "div",
          {},
          h("h2", {}, "Forgotten password"),
          form("Send link", email(), async (v) => {
            await commerce.auth.requestPasswordReset(v.email ?? "");
            sent.textContent = "If there is an account with this email, a link is on its way.";
          }),
          sent,
        ),
      ),
    ];
  }
  const [me, orders] = await Promise.all([commerce.customers.me(), commerce.orders.getMyOrders()]);
  const leave = async () => {
    await commerce.auth.logout();
    await show();
  };
  return [
    h("h1", {}, `Hello ${me.name}`),
    h("button", { type: "button", class: "quiet", onclick: leave }, "Sign out"),
    h("h2", {}, "Your orders"),
    orders.length
      ? sums(orders.map((o) => [link(`/account/orders/${o.id}`, `Order ${o.number}, ${state(o)}`), money(o.total)]))
      : h("p", {}, "Nothing ordered yet."),
  ];
}
const state = (o: Pick<TrackedOrder, "status" | "fulfillmentStatus">) => (o.status === "cancelled" ? "cancelled" : o.fulfillmentStatus);
const sheet = (o: TrackedOrder): Content => [
  h("h1", {}, `Order ${o.number}`),
  h("p", {}, `${new Date(o.createdAt).toLocaleDateString()}, ${state(o)}`),
  o.shipment &&
    h(
      "p",
      {},
      `${o.shipment.carrier ?? "Parcel"} ${o.shipment.trackingNumber ?? ""} `,
      o.shipment.trackingUrl && h("a", { href: o.shipment.trackingUrl, rel: "noreferrer" }, "Follow the parcel"),
    ),
  sums(
    o.items.map((i) => [`${i.quantity} x ${i.title}`, money(i.unitPrice * i.quantity)]),
    ["Total with shipping and tax", money(o.total)],
  ),
  o.amountDue > 0 && h("p", {}, `${money(o.amountDue)} to pay in cash on delivery.`),
];
/** Both are opened from an email. They wait for a click, because some mail programs open every link by themselves. */
const resetPassword = (token: string): Content => [
  h("h1", {}, "Choose a new password"),
  form("Save", field("New password", "password", { type: "password", minlength: 10, autocomplete: "new-password" }), async (v) => {
    await commerce.auth.resetPassword({ token, password: v.password ?? "" });
    go("/account");
  }),
];
const verifyEmail = (token: string): Content => [
  h("h1", {}, "Confirm your email"),
  form("Confirm", null, async () => {
    await commerce.auth.verifyEmail(token);
    main.replaceChildren(h("h1", {}, "Thank you, your email is confirmed"));
  }),
];

// ---- Which page ----
async function page(): Promise<Content> {
  const query = new URLSearchParams(location.search);
  const token = query.get("token") ?? "";
  const [, area, second, third] = location.pathname.split("/");
  if (!area) return home(query);
  if (area === "products" && second) return product(second);
  if (area === "account" && second === "orders" && third) return sheet(await commerce.orders.get(third));
  if (area === "track" && token) return sheet(await commerce.guestOrders.get(token));
  const pages: Record<string, () => Content | Promise<Content>> = {
    cart,
    checkout,
    order,
    account,
    "reset-password": () => resetPassword(token),
    "verify-email": () => verifyEmail(token),
  };
  return pages[area]?.() ?? [h("h1", {}, "This page does not exist"), link("/", "See all products")];
}
async function header() {
  const count = (await commerce.cart.get()).items.reduce((n, i) => n + i.quantity, 0);
  const name = link("/", "__TITLE__");
  name.className = "name";
  document.getElementById("header")!.replaceChildren(name, link("/account", "Account"), link("/cart", `Cart (${count})`));
}
let visit = 0;
async function show() {
  const mine = ++visit;
  const content = await page().catch(
    (e): Content => [h("h1", {}, "This did not work"), h("p", { role: "alert" }, e instanceof CommerceError ? e.message : String(e))],
  );
  if (mine !== visit) return; // Somebody has clicked on already.
  main.replaceChildren(...content.filter((c): c is Node | string => !!c));
  await header().catch(() => undefined);
}
addEventListener("popstate", () => void show());
void show();
