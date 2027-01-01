// Shelves, one thing, the basket and the vouchers page.
import { button, choice, commerce, day, field, form, guard, h, line, money, picture, router, say, showCount } from "./shop.js";

const lowest = (p) => Math.min(...p.variants.map((v) => v.price));
const tile = (p) =>
  h(
    "li",
    {},
    h(
      "a",
      { href: `#/item/${p.slug}` },
      picture(p.images[0], "", money(lowest(p))),
      h("span", { className: "name" }, p.title),
      h("span", { className: "tag" }, p.variants.some((v) => v.available) ? money(lowest(p)) : "Back soon"),
    ),
  );

/** Search and filters live in the address, so a filtered view can be shared. */
export async function shelves(params) {
  const [categories, collections] = await Promise.all([commerce.categories.list(), commerce.collections.list()]);
  const list = h("ul", { className: "shelf" });
  const status = h("p", { role: "status" });
  let request;
  async function load(filters) {
    request?.abort(); // Typing quickly must not show the results of an older search.
    request = new AbortController();
    const [key, value] = filters.shelf?.split(/:(.*)/s) ?? [];
    const { items } = await commerce.products
      .list(
        {
          search: filters.search || undefined,
          ...(value && { [key]: value }),
          tag: filters.tag || undefined,
          inStock: filters.stock ? true : undefined,
          sort: filters.sort || "title",
          limit: 100,
        },
        request.signal,
      )
      .catch((e) => {
        if (e.code === "ABORTED") return {};
        throw e;
      });
    if (!items) return;
    status.textContent = items.length
      ? `${items.length} ${items.length === 1 ? "thing" : "things"} on the shelf`
      : "Nothing matches. Try fewer words or another shelf.";
    list.replaceChildren(...items.map(tile));
  }
  const filters = h(
    "form",
    { className: "filters", role: "search", oninput: guard(change), onsubmit: guard(change) },
    h("label", { className: "grow" }, "Find", h("input", { name: "search", type: "search", placeholder: "soap, twine, gift" })),
    choice("Shelf", "shelf", [
      ["", "All shelves"],
      ...categories.map((c) => [`category:${c.name}`, `${c.name} (${c.products})`]),
      ...collections.map((c) => [`collection:${c.slug}`, c.title]),
    ]),
    choice("Kind", "tag", [
      ["", "Any"],
      ["gift", "good as a gift"],
      ["handmade", "handmade"],
    ]),
    choice("Order", "sort", [
      ["title", "by name"],
      ["price_asc", "cheapest first"],
      ["price_desc", "dearest first"],
      ["rating", "best liked"],
    ]),
    h("label", { className: "check" }, h("input", { name: "stock", type: "checkbox" }), "In stock"),
  );
  for (const [k, v] of params) {
    const input = filters.elements.namedItem(k); // Not elements[k]: the address of the page could name something that is no field.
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

export async function item(_params, slug) {
  const p = await commerce.products.get(slug);
  const [reviews, related] = await Promise.all([commerce.products.reviews(slug, { limit: 20 }), commerce.products.related(slug, 4)]);
  const voucher = p.kind === "gift_card";
  const available = Math.max(...p.variants.map((v) => v.available));
  const price = h("p", { className: "big" }, money(p.variants[0].price));
  const buy = form(
    async ({ variant = p.variants[0].id, quantity, ...recipient }) => {
      showCount(await commerce.cart.add(variant, Number(quantity), voucher ? recipient : undefined));
      say(`${p.title} is in your basket.`);
    },
    { className: voucher ? "tall" : "" },
    p.variants.length > 1 &&
      choice(
        Object.keys(p.variants[0].options)[0],
        "variant",
        p.variants.map((v) => [v.id, v.title]),
      ),
    voucher && [
      field("Send the code to this email (empty: to me)", "recipientEmail", { type: "email", required: false, autocomplete: "off" }),
      field("Their name", "recipientName", { required: false, maxLength: 200, autocomplete: "off" }),
      field("A few words", "message", { required: false, maxLength: 500 }),
    ],
    field("How many", "quantity", { type: "number", min: 1, max: Math.min(99, available), value: 1 }),
    h("button", {}, "Put in basket"),
  );
  buy.elements.variant?.addEventListener("change", (e) => {
    price.textContent = money(p.variants.find((v) => v.id === e.target.value).price);
  });
  return [
    h(
      "article",
      { className: "item" },
      picture(p.images[0], p.title, "Voucher"),
      h(
        "div",
        {},
        h("h1", {}, p.title),
        price,
        h("p", {}, p.description),
        available ? buy : h("p", {}, "Sold out. The next delivery is on its way."),
        available > 0 && available < 5 && h("p", {}, `${available} left`),
        h("p", {}, h("a", { href: `#/?shelf=${encodeURIComponent(`category:${p.category ?? ""}`)}` }, `More from the ${p.category} shelf`)),
      ),
    ),
    !voucher && reviewList(p, reviews),
    related.length > 0 && h("section", {}, h("h2", {}, "People also carry home"), h("ul", { className: "shelf small" }, related.map(tile))),
  ];
}
function reviewList(p, reviews) {
  const write = form(
    async ({ rating, title, body }) => {
      const r = await commerce.products.review(p.slug, { rating: Number(rating), title, body });
      await router.render();
      say(r.status === "approved" ? "Your words are on the wall." : "We read them first, then they go on the wall.");
    },
    { className: "tall" },
    choice(
      "Stars",
      "rating",
      ["5", "4", "3", "2", "1"].map((n) => [n, `${n} of 5`]),
    ),
    field("In short", "title", { required: false, maxLength: 120 }),
    h("label", {}, "How it does its job", h("textarea", { name: "body", rows: 3, maxLength: 4000 })),
    h("button", {}, "Pin it to the wall"),
  );
  return h(
    "section",
    { "aria-label": "Reviews" },
    h(
      "h2",
      {},
      reviews.total
        ? `${reviews.average} of 5, say ${reviews.total} ${reviews.total === 1 ? "customer" : "customers"}`
        : "Nobody has written about it yet",
    ),
    h(
      "ul",
      { className: "notes" },
      reviews.items.map((r) =>
        h(
          "li",
          {},
          h("strong", {}, `${r.rating} of 5${r.title ? `. ${r.title}` : ""}`),
          r.body && h("p", {}, r.body),
          h("p", { className: "small" }, `${r.author}, ${day(r.createdAt)}`),
          r.reply && h("p", {}, `We say: ${r.reply}`),
        ),
      ),
    ),
    commerce.auth.isSignedIn()
      ? h("details", {}, h("summary", {}, "Write about it"), write)
      : h("p", {}, h("a", { href: "#/orders" }, "Sign in"), " to write about something you bought here."),
  );
}

export async function basket() {
  const cart = showCount(await commerce.cart.get());
  if (!cart.items.length) return [h("h1", {}, "Your basket is empty"), h("p", {}, h("a", { href: "#/" }, "Look along the shelves"))];
  const change = (run) => async () => {
    showCount(await run());
    await router.render();
  };
  const step = (label, text, run) => h("button", { type: "button", "aria-label": label, onclick: guard(change(run)) }, text);
  return [
    h("h1", {}, "Basket"),
    h(
      "ul",
      { className: "receipt" },
      cart.items.map((i) =>
        h(
          "li",
          {},
          h(
            "span",
            {},
            h("a", { href: `#/item/${i.slug}` }, i.title),
            i.variantTitle !== "Default" && ` ${i.variantTitle}`,
            i.metadata.recipientEmail && ` for ${i.metadata.recipientEmail}`,
            !i.purchasable && ` (only ${i.available} left)`,
          ),
          h(
            "span",
            { className: "steps" },
            step(`One less ${i.title}`, "-", () =>
              i.quantity > 1 ? commerce.cart.update(i.id, { quantity: i.quantity - 1 }) : commerce.cart.remove(i.id),
            ),
            h("output", {}, String(i.quantity)),
            step(`One more ${i.title}`, "+", () => commerce.cart.update(i.id, { quantity: i.quantity + 1 })),
          ),
          h("span", { className: "amount" }, money(i.unitPrice * i.quantity)),
        ),
      ),
      line("Together", cart.subtotal, "sum"),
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

export async function vouchers() {
  const answer = h("div", { role: "status" });
  return [
    h("h1", {}, "Vouchers"),
    h("p", {}, "Good for anything on the shelf, delivery included. What is left stays on the voucher."),
    h("p", {}, h("a", { className: "action", href: "#/item/gift-voucher" }, "Buy a voucher")),
    h("h2", {}, "How much is left on mine"),
    form(
      async ({ code }) => {
        const card = await commerce.giftCards.balance(code);
        answer.replaceChildren(
          h(
            "ul",
            { className: "receipt" },
            line(
              `Voucher ending in ${card.hint}${card.expiresAt ? `, good until ${day(card.expiresAt)}` : ""}`,
              card.status === "active"
                ? card.balance
                : { expired: "expired", disabled: "switched off", inactive: "not active yet" }[card.status],
              "sum",
            ),
          ),
          commerce.auth.isSignedIn() && card.status === "active"
            ? button("Keep it in my account", async () => {
                await commerce.customers.giftCards.add(code);
                say("It is in your account now.");
              })
            : "",
        );
      },
      { className: "code" },
      field("Code", "code", { autocomplete: "off" }),
      h("button", {}, "Look"),
    ),
    answer,
  ];
}
