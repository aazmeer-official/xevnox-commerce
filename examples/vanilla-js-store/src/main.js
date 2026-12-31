// The whole storefront uses only @xevnox/commerce and the DOM. No framework.
import "@fontsource-variable/besley/wght.css";
import "@fontsource-variable/public-sans/wght.css";
import "./style.css";
import { createCommerce, formatMoney } from "@xevnox/commerce";

const commerce = createCommerce({ apiUrl: import.meta.env.VITE_COMMERCE_API_URL, publicKey: import.meta.env.VITE_COMMERCE_PUBLIC_KEY });
const view = document.querySelector("#view");
const notice = document.querySelector("#notice");
let currency = "pkr";
const money = (v) => formatMoney(v, currency);

/** Builds elements with text, never HTML strings, so product data cannot inject markup. */
function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}
const field = (label, name, props = {}) => h("label", {}, label, h("input", { name, required: true, ...props }));
const button = (text, onclick, className = "") => h("button", { type: "button", onclick: guard(onclick), className }, text);
/** Shows SDK errors to the customer and stops double clicks. */
function guard(run) {
  return async (event) => {
    event?.preventDefault();
    const control = event?.submitter ?? event?.currentTarget;
    if (control) control.disabled = true;
    notice.textContent = "";
    try {
      await run(event);
    } catch (error) {
      notice.textContent = error.message;
    }
    if (control) control.disabled = false;
  };
}
const formData = (event) => Object.fromEntries(new FormData(event.target));
function showCount(cart) {
  const n = cart.items.reduce((sum, i) => sum + i.quantity, 0);
  document.querySelector("#count").textContent = n ? `(${n})` : "";
  return cart;
}

// ---- Shelves: search and filters live in the address, so a filtered view can be shared ----
async function shelves(params) {
  const categories = await commerce.categories.list();
  const list = h("ul", { className: "shelf" });
  const status = h("p", { role: "status" });
  let request;
  async function load(filters) {
    request?.abort(); // Typing quickly must not show the results of an older search.
    request = new AbortController();
    const { signal } = request;
    const { items } = await commerce.products
      .list(
        {
          search: filters.search || undefined,
          category: filters.category || undefined,
          tag: filters.tag || undefined,
          inStock: filters.stock ? true : undefined,
          sort: filters.sort || "title",
          limit: 100,
        },
        signal,
      )
      .catch((e) => {
        if (e.code === "ABORTED") return {};
        throw e;
      });
    if (!items) return;
    status.textContent = items.length
      ? `${items.length} ${items.length === 1 ? "thing" : "things"} on the shelf`
      : "Nothing matches. Try fewer words or another shelf.";
    list.replaceChildren(
      ...items.map((p) => {
        const v = p.variants[0];
        return h(
          "li",
          {},
          h(
            "a",
            { href: `#/item/${p.slug}` },
            h("img", { src: p.images[0], alt: "", width: 800, height: 800, loading: "lazy" }),
            h("span", { className: "name" }, p.title),
            h("span", { className: "tag" }, v.available ? money(v.price) : "Back soon"),
          ),
        );
      }),
    );
  }
  const option = (value, text) => h("option", { value }, text);
  const filters = h(
    "form",
    { className: "filters", role: "search", oninput: guard(change), onsubmit: guard(change) },
    h("label", { className: "grow" }, "Find", h("input", { name: "search", type: "search", placeholder: "soap, twine, gift" })),
    h(
      "label",
      {},
      "Shelf",
      h(
        "select",
        { name: "category" },
        option("", "All shelves"),
        categories.map((c) => option(c.name, `${c.name} (${c.products})`)),
      ),
    ),
    h(
      "label",
      {},
      "Kind",
      h("select", { name: "tag" }, option("", "Any"), option("gift", "good as a gift"), option("handmade", "handmade")),
    ),
    h(
      "label",
      {},
      "Order",
      h(
        "select",
        { name: "sort" },
        option("title", "by name"),
        option("price_asc", "cheapest first"),
        option("price_desc", "dearest first"),
      ),
    ),
    h("label", { className: "check" }, h("input", { name: "stock", type: "checkbox" }), "In stock"),
  );
  for (const [k, v] of params) {
    const input = filters.elements[k];
    if (input?.type === "checkbox") input.checked = true;
    else if (input) input.value = v;
  }
  async function change() {
    const values = Object.fromEntries([...new FormData(filters)].filter(([k, v]) => v && !(k === "sort" && v === "title")));
    history.replaceState(null, "", `#/?${new URLSearchParams(values)}`);
    await load(values);
  }
  await load(Object.fromEntries(params));
  return [h("h1", {}, "Useful things, kept in stock"), filters, status, list];
}

async function item(_params, slug) {
  const p = await commerce.products.get(slug);
  const v = p.variants[0];
  return [
    h(
      "article",
      { className: "item" },
      h("img", { src: p.images[0], alt: p.title, width: 800, height: 800 }),
      h(
        "div",
        {},
        h("h1", {}, p.title),
        h("p", { className: "big" }, money(v.price)),
        h("p", {}, p.description),
        v.available
          ? h(
              "form",
              {
                onsubmit: guard(async (e) => {
                  showCount(await commerce.cart.add(v.id, Number(formData(e).quantity)));
                  notice.textContent = `${p.title} is in your basket.`;
                }),
              },
              field("How many", "quantity", { type: "number", min: 1, max: v.available, value: 1 }),
              h("button", {}, "Put in basket"),
            )
          : h("p", {}, "Sold out. The next delivery is on its way."),
        v.available > 0 && v.available < 5 && h("p", {}, `${v.available} left`),
        h("p", {}, h("a", { href: `#/?category=${encodeURIComponent(p.category ?? "")}` }, `More from the ${p.category} shelf`)),
      ),
    ),
  ];
}

async function basket() {
  const cart = showCount(await commerce.cart.get());
  if (!cart.items.length) return [h("h1", {}, "Your basket is empty"), h("p", {}, h("a", { href: "#/" }, "Look along the shelves"))];
  const change = (run) => async () => {
    showCount(await run());
    await render();
  };
  return [
    h("h1", {}, "Basket"),
    h(
      "ul",
      { className: "receipt" },
      cart.items.map((i) =>
        h(
          "li",
          {},
          h("span", {}, h("a", { href: `#/item/${i.slug}` }, i.title), !i.purchasable && ` (only ${i.available} left)`),
          h(
            "span",
            { className: "steps" },
            h(
              "button",
              {
                type: "button",
                "aria-label": `One less ${i.title}`,
                onclick: guard(
                  change(() => (i.quantity > 1 ? commerce.cart.update(i.id, { quantity: i.quantity - 1 }) : commerce.cart.remove(i.id))),
                ),
              },
              "-",
            ),
            h("output", {}, String(i.quantity)),
            h(
              "button",
              {
                type: "button",
                "aria-label": `One more ${i.title}`,
                onclick: guard(change(() => commerce.cart.update(i.id, { quantity: i.quantity + 1 }))),
              },
              "+",
            ),
          ),
          h("span", { className: "amount" }, money(i.unitPrice * i.quantity)),
        ),
      ),
      h("li", { className: "sum" }, h("span", {}, "Together"), h("span", { className: "amount" }, money(cart.subtotal))),
    ),
    h(
      "p",
      {},
      h("a", { className: "action", href: "#/pay" }, "Go to the counter"),
      " ",
      button(
        "Empty the basket",
        change(() => commerce.cart.clear()),
        "link",
      ),
    ),
  ];
}

async function counter() {
  const cart = await commerce.cart.get();
  if (!cart.items.length) {
    location.hash = "#/basket";
    return [];
  }
  const me = commerce.auth.isSignedIn() ? await commerce.customers.me().catch(() => null) : null;
  const country = h(
    "select",
    { name: "country" },
    h("option", { value: "PK" }, "Pakistan"),
    h("option", { value: "GB" }, "United Kingdom"),
    h("option", { value: "US" }, "United States"),
  );
  const delivery = h("select", { name: "shippingMethodId" });
  const totals = h("ul", { className: "receipt" });
  const pay = h("button", {}, "Pay");
  let quote;
  async function price() {
    const couponCode = form.elements.couponCode.value.trim() || undefined;
    quote = await commerce.cart.quote({ country: country.value, shippingMethodId: delivery.value, couponCode });
    const line = (text, value, className = "") =>
      h("li", { className }, h("span", {}, text), h("span", { className: "amount" }, money(value)));
    totals.replaceChildren(
      line("Goods", quote.subtotal),
      ...(quote.discount ? [line(quote.discountLabel, -quote.discount)] : []),
      line("Delivery", quote.shipping),
      line("To pay", quote.total, "sum"),
    );
    pay.textContent = `Pay ${money(quote.total)}`;
  }
  async function options() {
    const found = await commerce.cart.shippingOptions({ country: country.value });
    delivery.replaceChildren(...found.map((o) => h("option", { value: o.id }, `${o.name}, ${money(o.price)}`)));
    await price();
  }
  const form = h(
    "form",
    {
      className: "counter",
      onsubmit: guard(async (e) => {
        const { email, couponCode, shippingMethodId, ...shippingAddress } = formData(e);
        const checkout = await commerce.checkout.create({
          email,
          shippingAddress,
          shippingMethodId,
          couponCode: couponCode.trim() || undefined,
          expectedTotal: quote.total,
        });
        await commerce.payments.create({ checkoutId: checkout.id, provider: "mock" });
        await commerce.payments.mockComplete(checkout.id); // Demo only. A real provider shows its form here.
        const done = await commerce.payments.verify(checkout.id);
        if (!done.order) throw new Error("The payment was not confirmed. Nothing was charged.");
        showCount({ items: [] });
        location.hash = "#/thanks";
      }),
    },
    h(
      "div",
      {},
      field("Email", "email", { type: "email", autocomplete: "email", value: me?.email ?? "" }),
      field("Name", "name", { autocomplete: "name", value: me?.name ?? "" }),
      field("Street and house", "line1", { autocomplete: "address-line1" }),
      field("City", "city", { autocomplete: "address-level2" }),
      field("Postal code", "postalCode", { autocomplete: "postal-code" }),
      h("label", {}, "Country", country),
      h("label", {}, "Delivery", delivery),
    ),
    h(
      "div",
      {},
      h("div", { className: "code" }, field("Discount code", "couponCode", { required: false }), button("Apply", price)),
      totals,
      h("p", {}, "Demo payment: no card and no charge."),
      pay,
    ),
  );
  country.onchange = guard(options);
  delivery.onchange = guard(price);
  await options();
  return [h("h1", {}, "At the counter"), form];
}

async function thanks() {
  const c = await commerce.checkout.current();
  if (!c?.order) return [h("h1", {}, "No order here"), h("p", {}, h("a", { href: "#/" }, "Look along the shelves"))];
  return [
    h("h1", {}, `Thank you. Order #${c.order.number} is in.`),
    h(
      "ul",
      { className: "receipt" },
      c.lines.map((l) =>
        h("li", {}, h("span", {}, `${l.quantity} x ${l.title}`), h("span", { className: "amount" }, money(l.unitPrice * l.quantity))),
      ),
      h("li", { className: "sum" }, h("span", {}, "Paid"), h("span", { className: "amount" }, money(c.total))),
    ),
    h("p", {}, `The receipt goes to ${c.email}.`),
    !commerce.auth.isSignedIn() &&
      h("p", {}, h("a", { href: "#/orders" }, "Open an account"), " before you order next time, and your orders are kept in one list."),
  ];
}

async function orders() {
  if (!commerce.auth.isSignedIn()) return signIn();
  const list = await commerce.orders.getMyOrders().catch((e) => {
    if (e.code === "UNAUTHORIZED") return null;
    throw e;
  });
  if (!list) return signIn();
  const state = (o) =>
    o.status === "cancelled"
      ? "cancelled"
      : { unfulfilled: "being packed", shipped: "on its way", delivered: "delivered" }[o.fulfillmentStatus];
  return [
    h("h1", {}, "Your orders"),
    list.length
      ? h(
          "ul",
          { className: "receipt" },
          list.map((o) =>
            h(
              "li",
              {},
              h(
                "span",
                {},
                h("strong", {}, `#${o.number}`),
                ` ${o.items.map((i) => `${i.quantity} x ${i.title}`).join(", ")}, ${state(o)}`,
              ),
              h("span", { className: "amount" }, money(o.total)),
            ),
          ),
        )
      : h("p", {}, "Nothing yet. ", h("a", { href: "#/" }, "Look along the shelves")),
    h(
      "p",
      {},
      button(
        "Sign out",
        async () => {
          await commerce.auth.logout();
          showCount({ items: [] });
          await render();
        },
        "link",
      ),
    ),
  ];
}
function signIn() {
  const after = async () => {
    showCount(await commerce.cart.get());
    await render();
  };
  return [
    h("h1", {}, "Your orders"),
    h(
      "div",
      { className: "two" },
      h(
        "form",
        {
          onsubmit: guard(async (e) => {
            await commerce.auth.login(formData(e));
            await after();
          }),
        },
        h("h2", {}, "Sign in"),
        field("Email", "email", { type: "email", autocomplete: "email" }),
        field("Password", "password", { type: "password", autocomplete: "current-password" }),
        h("button", {}, "Sign in"),
      ),
      h(
        "form",
        {
          onsubmit: guard(async (e) => {
            await commerce.auth.register(formData(e));
            await after();
          }),
        },
        h("h2", {}, "Open an account"),
        field("Name", "name", { autocomplete: "name" }),
        field("Email", "email", { type: "email", autocomplete: "email" }),
        field("Password (10 characters or more)", "password", { type: "password", minLength: 10, autocomplete: "new-password" }),
        h("button", {}, "Open account"),
      ),
    ),
  ];
}

// ---- Router ----
const routes = { "": shelves, item, basket, pay: counter, thanks, orders };
let latest = 0;
async function render() {
  const turn = ++latest;
  const [path, query = ""] = location.hash.replace(/^#\/?/, "").split("?");
  const [name, id] = path.split("/");
  let content;
  try {
    content = await (routes[name] ?? shelves)(new URLSearchParams(query), id && decodeURIComponent(id));
  } catch (error) {
    content = [
      h("h1", {}, error.code === "PRODUCT_NOT_FOUND" ? "We do not stock that" : "The shop is not answering"),
      h("p", {}, error.code === "PRODUCT_NOT_FOUND" ? "" : error.message, " ", h("a", { href: "#/" }, "Back to the shelves")),
    ];
  }
  if (turn !== latest) return; // The visitor has already moved on.
  view.replaceChildren(...content.filter(Boolean));
}
addEventListener("hashchange", () => {
  notice.textContent = "";
  scrollTo(0, 0);
  void render().then(() => view.focus({ preventScroll: true }));
});
commerce.store
  .get()
  .then(
    (s) => {
      currency = s.currency;
    },
    () => {},
  )
  .finally(render);
commerce.cart.get().then(showCount, () => {});
