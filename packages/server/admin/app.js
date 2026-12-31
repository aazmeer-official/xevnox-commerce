// All values are inserted as text, never innerHTML, so store data cannot inject markup.
const $ = (id) => document.getElementById(id);
const view = $("view");
const header = document.querySelector("header");
let token = sessionStorage.getItem("xevnox-admin");
let me = null;

// ---- Small helpers ----
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k in node && k !== "list") node[k] = v;
    else if (v !== undefined && v !== false) node.setAttribute(k, v);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}
function say(text, ok = false) {
  $("message").textContent = text;
  $("message").className = ok ? "ok" : "";
}
async function api(path, method = "GET", body, headers = {}) {
  const raw = body instanceof Blob;
  const res = await fetch(`/v1/admin${path}`, {
    method,
    body: raw ? body : body && JSON.stringify(body),
    headers: {
      ...(body && { "content-type": raw ? body.type : "application/json" }),
      ...(token && { "x-admin-token": token }),
      ...headers,
    },
  });
  const data = await res.json().catch(() => null);
  if (res.status === 401 && token) {
    token = null;
    sessionStorage.removeItem("xevnox-admin");
    await start();
  }
  if (!res.ok) {
    const details = Array.isArray(data?.error?.details) ? `: ${data.error.details.map((d) => `${d.path} ${d.message}`).join(", ")}` : "";
    throw new Error((data?.error?.message ?? "Request failed") + details);
  }
  return data;
}
/** Runs an action with its button disabled, so a double click cannot send it twice. */
const act = (fn, done) => async (event) => {
  event?.preventDefault();
  const target = event?.submitter ?? event?.currentTarget;
  if (target) target.disabled = true;
  say("");
  try {
    await fn(event);
    if (done) say(done, true);
  } catch (e) {
    say(e.message);
  }
  if (target) target.disabled = false;
};
const button = (text, fn, kind = "quiet", done) => el("button", { type: "button", className: kind, onclick: act(fn, done) }, text);
const ask = (question, fn) => () => {
  if (confirm(question)) return fn();
};
const digits = (currency) =>
  ["bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga", "pyg", "rwf", "vnd", "vuv", "xaf", "xof", "xpf"].includes(currency) ? 0 : 2;
const cur = () => me.store.currency;
const money = (v) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: cur(),
    minimumFractionDigits: digits(cur()),
    maximumFractionDigits: digits(cur()),
  }).format(v / 10 ** digits(cur()));
const minor = (v) => Math.round(Number(v) * 10 ** digits(cur()));
const major = (v) => (v === null || v === undefined ? "" : (v / 10 ** digits(cur())).toFixed(digits(cur())));
const when = (v) =>
  v ? new Date(v).toLocaleString("en-GB", { timeZone: me.store.timezone, dateStyle: "medium", timeStyle: "short" }) : "";
const words = (v) => v.replaceAll("_", " ");
const can = (p) => me.permissions.includes(p);
const link = (hash, text) => el("a", { href: `#${hash}` }, text);
const num = (value) => ({ num: true, value });
function table(caption, heads, rows, empty = "Nothing here yet.") {
  if (!rows.length) return el("div", { className: "table" }, el("p", { className: "empty" }, empty));
  const cell = (tag) => (c) => {
    const isNum = c?.num === true;
    const value = isNum ? c.value : c;
    return el(
      tag,
      { className: isNum ? "num" : "", ...(tag === "th" && { scope: "col" }) },
      ...[value ?? ""].flat().map((x) => (x instanceof Node ? x : String(x))),
    );
  };
  return el(
    "div",
    { className: "table" },
    el(
      "table",
      { "aria-label": caption },
      el("thead", {}, el("tr", {}, heads.map(cell("th")))),
      el(
        "tbody",
        {},
        rows.map((r) => el("tr", {}, r.map(cell("td")))),
      ),
    ),
  );
}
/** fields: [name, label, { type, value, options, required, wide }] */
function form(fields, submit, onSubmit, done) {
  const inputs = fields.map(([name, label, o = {}]) => {
    const required = o.required ?? true;
    const input = o.options
      ? el(
          "select",
          { name },
          o.options.map((x) => {
            const [value, text] = Array.isArray(x) ? x : [x, words(x)];
            return el("option", { value, selected: value === o.value }, text);
          }),
        )
      : o.type === "textarea"
        ? el("textarea", { name, required })
        : el("input", {
            name,
            type: o.type ?? "text",
            required,
            ...(o.type === "number" && { step: o.step ?? "1", min: o.min ?? "0" }),
            ...(o.type === "file" && { accept: "image/png,image/jpeg,image/webp,image/gif" }),
          });
    if (o.value !== undefined && !o.options && o.type !== "file") input.value = o.value;
    return el("label", { className: o.wide ? "wide" : "" }, label, input);
  });
  return el(
    "form",
    {
      className: "panel",
      onsubmit: act(async (e) => {
        await onSubmit(Object.fromEntries(new FormData(e.target)), e.target);
      }, done),
    },
    inputs,
    el("button", {}, submit),
  );
}
const reload = () => route();

// ---- Revenue chart: one series, so no legend. Hover or focus shows the day; the table below holds the same numbers. ----
function chart(series) {
  const NS = "http://www.w3.org/2000/svg";
  const s = (tag, attrs, ...kids) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    n.append(...kids);
    return n;
  };
  const [W, H, left, bottom] = [1000, 220, 80, 24];
  const [top, low] = [Math.max(1, ...series.map((d) => d.net)), Math.min(0, ...series.map((d) => d.net))];
  const step = 10 ** Math.floor(Math.log10(top));
  const max = Math.ceil(top / step) * step;
  const y = (v) => 8 + ((max - v) / (max - low)) * (H - bottom - 8);
  const slot = (W - left) / series.length;
  const width = Math.max(1, Math.min(28, slot - 2));
  const wrap = el("div", { className: "chart" });
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", role: "img", "aria-label": "Net revenue per day" });
  for (const v of [max, max / 2]) svg.append(s("line", { x1: left, x2: W, y1: y(v), y2: y(v) }));
  const tip = el("div", { className: "tip", hidden: true });
  series.forEach((d, i) => {
    const x = left + i * slot;
    const h = Math.max(d.net ? 1 : 0, Math.abs(y(d.net) - y(0)));
    svg.append(
      s("rect", { class: "bar", x: x + (slot - width) / 2, y: d.net >= 0 ? y(0) - h : y(0), width, height: h, rx: Math.min(3, width / 3) }),
    );
    const hit = s("rect", {
      class: "hit",
      x,
      y: 0,
      width: slot,
      height: H - bottom,
      tabindex: 0,
      "aria-label": `${d.date}: net ${money(d.net)}, ${d.orders} orders`,
    });
    const show = () => {
      tip.hidden = false;
      tip.style.left = `${Math.min(88, Math.max(12, ((x + slot / 2) / W) * 100))}%`;
      tip.replaceChildren(
        el("strong", {}, d.date),
        el("br"),
        `Net ${money(d.net)}`,
        el("br"),
        `Gross ${money(d.gross)}, refunded ${money(d.refunded)}`,
        el("br"),
        `${d.orders} ${d.orders === 1 ? "order" : "orders"}`,
      );
    };
    for (const e of ["pointerenter", "focus"]) hit.addEventListener(e, show);
    for (const e of ["pointerleave", "blur"])
      hit.addEventListener(e, () => {
        tip.hidden = true;
      });
    svg.append(hit);
  });
  svg.append(s("line", { class: "zero", x1: left, x2: W, y1: y(0), y2: y(0) }));
  // Labels are HTML so they keep their shape when the SVG stretches.
  const label = (text, css) => {
    const n = el("span", {}, text);
    n.style.cssText = `position:absolute;font-size:12px;color:var(--muted);${css}`;
    return n;
  };
  wrap.append(
    svg,
    ...[max, max / 2, 0].map((v) => label(money(v).replace(/\.00$/, ""), `left:0;top:${y(v) - 9}px`)),
    label(series[0].date, `left:${(left / W) * 100}%;bottom:0`),
    label(series.at(-1).date, "right:0;bottom:0"),
    tip,
  );
  return wrap;
}

// ---- Pages ----
const pages = {
  overview: {
    title: "Overview",
    permission: "analytics:read",
    async render(_id, query) {
      const range = new URLSearchParams(query);
      const a = await api(`/analytics?${range}`);
      const t = a.totals;
      const tile = (label, value) => el("div", {}, label, el("b", {}, value));
      return [
        form(
          [
            ["from", "From", { type: "date", value: a.range.from }],
            ["to", "To", { type: "date", value: a.range.to }],
          ],
          "Show period",
          (f) => {
            location.hash = `overview?${new URLSearchParams(f)}`;
          },
        ),
        el(
          "div",
          { className: "tiles" },
          tile("Gross revenue", money(t.gross)),
          tile("Refunded", money(t.refunded)),
          tile("Net revenue", money(t.net)),
          tile("Orders", t.orders),
          tile("Average order", money(t.averageOrderValue)),
          tile("New customers", t.newCustomers),
        ),
        el("h2", {}, `Net revenue per day (${a.range.timezone})`),
        el(
          "div",
          { className: "panel" },
          chart(a.series),
          el(
            "details",
            {},
            el("summary", {}, "Show as table"),
            table(
              "Revenue per day",
              ["Day", num("Orders"), num("Gross"), num("Refunded"), num("Net")],
              a.series
                .filter((d) => d.orders || d.refunded)
                .map((d) => [d.date, num(d.orders), num(money(d.gross)), num(money(d.refunded)), num(money(d.net))]),
              "No sales in this period.",
            ),
          ),
        ),
        el(
          "div",
          { className: "columns" },
          el(
            "section",
            {},
            el("h2", {}, "Best sellers"),
            table(
              "Best sellers",
              ["Product", num("Units"), num("Revenue")],
              a.bestSellers.map((p) => [link(`products/${p.productId}`, p.title), num(p.units), num(money(p.revenue))]),
              "No sales in this period.",
            ),
          ),
          el(
            "section",
            {},
            el("h2", {}, "Order status"),
            table(
              "Order status",
              ["Order", "Payment", "Fulfilment", num("Orders")],
              a.orderStatus.map((s) => [words(s.status), words(s.paymentStatus), words(s.fulfillmentStatus), num(s.count)]),
              "No orders in this period.",
            ),
          ),
          el(
            "section",
            {},
            el("h2", {}, `Low stock (${a.lowStockThreshold} or fewer)`),
            table(
              "Low stock",
              ["Product", "SKU", num("Available")],
              a.lowStock.map((v) => [`${v.title}, ${v.variantTitle}`, v.sku, num(v.available)]),
              "Everything is well stocked.",
            ),
          ),
          el(
            "section",
            {},
            el("h2", {}, "Discounts used"),
            table(
              "Discounts used",
              ["Discount", num("Orders"), num("Given")],
              a.coupons.map((c) => [c.label, num(c.orders), num(money(c.discount))]),
              "No discounts used in this period.",
            ),
            el("p", {}, `Refunds: ${a.refunds.count} done, ${a.refunds.pending} pending, ${a.refunds.failed} failed.`),
          ),
        ),
      ];
    },
  },

  orders: {
    title: "Orders",
    permission: "orders:read",
    async render(id) {
      if (id) return orderPage(id);
      const orders = await api("/orders?limit=100");
      return [
        table(
          "Orders",
          ["Order", "Placed", "Email", num("Total"), "Payment", "Status", "Fulfilment"],
          orders.map((o) => [
            link(`orders/${o.id}`, `#${o.number}`),
            when(o.createdAt),
            o.email,
            num(money(o.total)),
            words(o.paymentStatus),
            words(o.status),
            words(o.fulfillmentStatus),
          ]),
        ),
      ];
    },
  },

  products: {
    title: "Products",
    permission: "catalog:read",
    async render(id) {
      if (id) return productPage(id);
      const { items } = await api("/products?limit=100");
      return [
        can("catalog:write") &&
          el(
            "details",
            {},
            el("summary", {}, "New product"),
            form(
              [
                ["title", "Title"],
                ["category", "Category", { required: false }],
                ["sku", "SKU"],
                ["price", `Price (${cur().toUpperCase()})`, { type: "number", step: "any" }],
                ["stock", "Stock", { type: "number" }],
              ],
              "Create product",
              async (f) => {
                const slug =
                  f.title
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, "-")
                    .replace(/^-|-$/g, "") || `product-${Date.now()}`;
                const p = await api("/products", "POST", {
                  title: f.title,
                  slug,
                  category: f.category || null,
                  status: "draft",
                  variants: [{ sku: f.sku, title: "Default", price: minor(f.price), stock: Number(f.stock) }],
                });
                location.hash = `products/${p.id}`;
              },
            ),
          ),
        table(
          "Products",
          ["Product", "Category", "Status", num("Variants"), num("From"), num("Available")],
          items.map((p) => {
            const v = p.variants.filter((x) => x.active);
            return [
              link(`products/${p.id}`, p.title),
              p.category ?? "",
              p.status,
              num(v.length),
              num(v.length ? money(Math.min(...v.map((x) => x.price))) : ""),
              num(v.reduce((n, x) => n + x.available, 0)),
            ];
          }),
        ),
      ];
    },
  },

  customers: {
    title: "Customers",
    permission: "customers:read",
    async render(_id, query) {
      const search = new URLSearchParams(query).get("search") ?? "";
      const [customers, carts] = await Promise.all([
        api(`/customers?limit=100${search ? `&search=${encodeURIComponent(search)}` : ""}`),
        api("/carts/abandoned"),
      ]);
      return [
        form([["search", "Name or email", { value: search, required: false }]], "Search", (f) => {
          location.hash = `customers?${new URLSearchParams(f)}`;
        }),
        table(
          "Customers",
          ["Name", "Email", "Verified", "Joined", num("Orders")],
          customers.map((c) => [c.name, c.email, c.emailVerified ? "yes" : "no", when(c.createdAt), num(c.orders)]),
          search ? "No customer matches this search." : undefined,
        ),
        el("h2", {}, "Carts left for more than a day"),
        table(
          "Abandoned carts",
          ["Customer", "Items", "Last change", num("Value")],
          carts.map((c) => [
            c.email,
            c.items.map((i) => `${i.quantity} x ${i.title}`).join(", "),
            when(c.updatedAt),
            num(money(c.subtotal)),
          ]),
          "No abandoned carts from signed-in customers.",
        ),
      ];
    },
  },

  discounts: {
    title: "Discounts",
    permission: "catalog:read",
    async render() {
      const coupons = await api("/coupons");
      const value = (c) => (c.type === "percent" ? `${c.value}%` : c.type === "fixed" ? money(c.value) : "free shipping");
      const rules = (c) =>
        [
          c.minSubtotal && `from ${money(c.minSubtotal)}`,
          c.category && `category ${c.category}`,
          c.tag && `tag ${c.tag}`,
          c.usageLimit && `max ${c.usageLimit} uses`,
          c.perCustomerLimit && `${c.perCustomerLimit} per customer`,
          c.expiresAt && `until ${when(c.expiresAt)}`,
        ]
          .filter(Boolean)
          .join(", ");
      return [
        can("discounts:write") &&
          form(
            [
              [
                "kind",
                "Applied",
                {
                  options: [
                    ["code", "with a code"],
                    ["automatic", "automatically"],
                  ],
                },
              ],
              ["name", "Code or title"],
              ["type", "Type", { options: ["percent", "fixed", "free_shipping"] }],
              ["value", "Percent or amount", { type: "number", step: "any", value: 0 }],
              ["minSubtotal", "Minimum spend", { type: "number", step: "any", required: false }],
              ["usageLimit", "Total uses", { type: "number", min: 1, required: false }],
              ["perCustomerLimit", "Uses per customer", { type: "number", min: 1, required: false }],
              ["category", "Only category", { required: false }],
              ["tag", "Only tag", { required: false }],
              ["expiresAt", "Expires", { type: "datetime-local", required: false }],
            ],
            "Create discount",
            async (f) => {
              await api("/coupons", "POST", {
                ...(f.kind === "code" ? { code: f.name } : { automatic: true, title: f.name }),
                type: f.type,
                value: f.type === "fixed" ? minor(f.value) : Number(f.value),
                ...(f.minSubtotal && { minSubtotal: minor(f.minSubtotal) }),
                ...(f.usageLimit && { usageLimit: Number(f.usageLimit) }),
                ...(f.perCustomerLimit && { perCustomerLimit: Number(f.perCustomerLimit) }),
                ...(f.category && { category: f.category }),
                ...(f.tag && { tag: f.tag }),
                ...(f.expiresAt && { expiresAt: new Date(f.expiresAt).toISOString() }),
              });
              await reload();
            },
            "Discount created",
          ),
        table(
          "Discounts",
          ["Discount", "Value", "Rules", num("Used"), "Active", ""],
          coupons.map((c) => [
            c.code ?? `${c.title} (automatic)`,
            value(c),
            rules(c),
            num(c.used),
            c.active ? "yes" : "no",
            can("discounts:write") &&
              button(c.active ? "Turn off" : "Turn on", async () => {
                await api(`/coupons/${c.id}`, "PATCH", { active: !c.active });
                await reload();
              }),
          ]),
        ),
      ];
    },
  },

  webhooks: {
    title: "Webhooks",
    permission: "webhooks:write",
    async render() {
      const [{ endpoints, eventTypes }, deliveries] = await Promise.all([api("/webhooks"), api("/webhook-deliveries?limit=50")]);
      const result = el("div");
      return [
        el(
          "form",
          {
            className: "panel",
            onsubmit: act(async (e) => {
              const data = new FormData(e.target);
              const hook = await api("/webhooks", "POST", { url: data.get("url"), events: data.getAll("events") });
              await reload();
              view.prepend(secretPanel("Signing secret. It is shown only once:", hook.secret));
            }),
          },
          el(
            "label",
            { className: "wide" },
            "Address that receives the events",
            el("input", { name: "url", type: "url", required: true, placeholder: "https://example.com/webhooks" }),
          ),
          el(
            "fieldset",
            {},
            eventTypes.map((t) => el("label", {}, el("input", { type: "checkbox", name: "events", value: t }), t)),
          ),
          el("button", {}, "Add webhook"),
        ),
        result,
        table(
          "Webhook endpoints",
          ["Address", "Events", "Active", ""],
          endpoints.map((w) => [
            w.url,
            w.events.join(", "),
            w.active ? "yes" : "no",
            el(
              "div",
              { className: "row" },
              button(w.active ? "Turn off" : "Turn on", async () => {
                await api(`/webhooks/${w.id}`, "PATCH", { active: !w.active });
                await reload();
              }),
              button(
                "Delete",
                ask("Delete this webhook and its delivery history?", async () => {
                  await api(`/webhooks/${w.id}`, "DELETE");
                  await reload();
                }),
                "danger",
              ),
            ),
          ]),
          "No webhooks yet.",
        ),
        el("h2", {}, "Recent deliveries"),
        table(
          "Webhook deliveries",
          ["Event", "Created", "Status", num("Attempts"), "Last result", ""],
          deliveries.map((d) => {
            const last = d.log.at(-1);
            return [
              d.type,
              when(d.createdAt),
              d.status,
              num(d.attempts),
              last ? (last.error ?? `HTTP ${last.status} in ${last.durationMs} ms`) : "waiting",
              d.status !== "pending" &&
                button(
                  "Send again",
                  async () => {
                    await api(`/webhook-deliveries/${d.id}/replay`, "POST");
                    await reload();
                  },
                  "quiet",
                  "Queued again",
                ),
            ];
          }),
          "Nothing sent yet.",
        ),
      ];
    },
  },

  staff: {
    title: "Staff",
    permission: "staff:write",
    async render() {
      const staff = await api("/staff");
      const roles = ["owner", "manager", "support"];
      return [
        form(
          [
            ["email", "Email", { type: "email" }],
            ["password", "First password (12+ characters)", { type: "password" }],
            ["role", "Role", { options: roles, value: "support" }],
          ],
          "Add person",
          async (f) => {
            await api("/staff", "POST", f);
            await reload();
          },
          "Person added",
        ),
        table(
          "Staff",
          ["Email", "Role", "Added", ""],
          staff.map((s) => [
            s.email,
            el(
              "select",
              {
                "aria-label": `Role of ${s.email}`,
                onchange: act(async (e) => {
                  await api(`/staff/${s.id}`, "PATCH", { role: e.target.value });
                  await reload();
                }, "Role changed. They have been signed out."),
              },
              roles.map((r) => el("option", { selected: r === s.role }, r)),
            ),
            when(s.createdAt),
            button(
              "Remove",
              ask(`Remove ${s.email}?`, async () => {
                await api(`/staff/${s.id}`, "DELETE");
                await reload();
              }),
              "danger",
            ),
          ]),
        ),
        el(
          "p",
          {},
          "Support can view orders and customers and ship orders. Managers also run the catalogue, discounts, refunds and analytics. Owners can do everything.",
        ),
      ];
    },
  },

  keys: {
    title: "API keys",
    permission: "keys:write",
    async render() {
      const keys = await api("/api-keys");
      return [
        form(
          [
            ["name", "Name"],
            [
              "kind",
              "Kind",
              {
                options: [
                  ["public", "public (storefront)"],
                  ["secret", "secret (server only)"],
                ],
              },
            ],
          ],
          "Create key",
          async (f) => {
            const k = await api("/api-keys", "POST", f);
            await reload();
            view.prepend(secretPanel(`${k.name}: copy this key now, it is shown only once:`, k.key));
          },
        ),
        table(
          "API keys",
          ["Name", "Kind", "Ends in", "Created", ""],
          keys.map((k) => [
            k.name,
            k.kind,
            k.hint || "unknown",
            when(k.createdAt),
            k.revokedAt
              ? `revoked ${when(k.revokedAt)}`
              : button(
                  "Revoke",
                  ask("Anything still using this key stops working at once. Revoke it?", async () => {
                    await api(`/api-keys/${k.id}/revoke`, "POST");
                    await reload();
                  }),
                  "danger",
                ),
          ]),
        ),
        el("p", {}, "To rotate a key: create a new one, switch your site to it, then revoke the old one."),
      ];
    },
  },

  settings: {
    title: "Settings",
    permission: "settings:write",
    async render() {
      const s = await api("/settings");
      return [
        form(
          [
            ["name", "Store name", { value: s.store.name }],
            ["storefrontUrl", "Storefront address (used in emails)", { type: "url", value: s.store.storefrontUrl ?? "", required: false }],
            ["timezone", "Timezone", { value: s.store.timezone }],
            ["lowStockThreshold", "Low stock at", { type: "number", value: s.store.lowStockThreshold }],
          ],
          "Save settings",
          async (f) => {
            await api("/settings", "PATCH", {
              name: f.name,
              timezone: f.timezone,
              lowStockThreshold: Number(f.lowStockThreshold),
              ...(f.storefrontUrl && { storefrontUrl: f.storefrontUrl }),
            });
            me = await api("/me");
            chrome();
          },
          "Settings saved",
        ),
        el("h2", {}, "Shipping methods"),
        table(
          "Shipping methods",
          ["Name", "Country", num("Price"), num("Per kg"), "Limit", num("Free from"), ""],
          s.shippingMethods.map((m) => [
            m.name,
            m.country === "*" ? "all" : m.country,
            num(money(m.price)),
            num(money(m.pricePerKg)),
            m.maxWeightGrams ? `${m.maxWeightGrams / 1000} kg` : "none",
            num(m.freeOver === null ? "" : money(m.freeOver)),
            button(m.active ? "Turn off" : "Turn on", async () => {
              await api(`/shipping-methods/${m.id}`, "PATCH", { active: !m.active });
              await reload();
            }),
          ]),
        ),
        form(
          [
            ["name", "Name"],
            ["country", "Country code, or *", { value: "*" }],
            ["price", "Price", { type: "number", step: "any" }],
            ["pricePerKg", "Extra per kg", { type: "number", step: "any", value: 0 }],
            ["maxWeightGrams", "Up to (grams)", { type: "number", min: 1, required: false }],
            ["freeOver", "Free from", { type: "number", step: "any", required: false }],
          ],
          "Add shipping method",
          async (f) => {
            await api("/shipping-methods", "POST", {
              name: f.name,
              country: f.country,
              price: minor(f.price),
              pricePerKg: minor(f.pricePerKg),
              ...(f.maxWeightGrams && { maxWeightGrams: Number(f.maxWeightGrams) }),
              ...(f.freeOver && { freeOver: minor(f.freeOver) }),
            });
            await reload();
          },
          "Shipping method added",
        ),
        el("h2", {}, "Tax rates"),
        table(
          "Tax rates",
          ["Country", num("Rate")],
          s.taxRates.map((t) => [t.country, num(`${t.rateBps / 100}%`)]),
          "No tax is charged.",
        ),
        form(
          [
            ["country", "Country code"],
            ["rate", "Percent", { type: "number", step: "0.01" }],
          ],
          "Save tax rate",
          async (f) => {
            await api("/tax-rates", "PUT", { country: f.country, rateBps: Math.round(Number(f.rate) * 100) });
            await reload();
          },
          "Tax rate saved",
        ),
        el("h2", {}, "Extensions"),
        el(
          "div",
          { className: "panel" },
          el(
            "dl",
            {},
            el("dt", {}, "Payment providers"),
            el("dd", {}, s.paymentProviders.join(", ") || "none"),
            el("dt", {}, "Plugins"),
            el("dd", {}, s.plugins.map((p) => `${p.name} ${p.version}`).join(", ") || "none"),
          ),
        ),
      ];
    },
  },

  audit: {
    title: "Activity",
    permission: "audit:read",
    async render() {
      const log = await api("/audit?limit=100");
      return [
        table(
          "Activity",
          ["When", "Who", "Action", "On", "Details"],
          log.map((l) => [when(l.createdAt), l.actor, l.action, l.target, Object.keys(l.data).length ? JSON.stringify(l.data) : ""]),
        ),
      ];
    },
  },

  account: {
    title: "My account",
    async render() {
      return [
        form(
          [
            ["currentPassword", "Current password", { type: "password" }],
            ["newPassword", "New password (12+ characters)", { type: "password" }],
          ],
          "Change password",
          async (f, node) => {
            await api("/me/password", "POST", f);
            node.reset();
          },
          "Password changed. Other devices have been signed out.",
        ),
        button("Sign out", async () => {
          await api("/logout", "POST").catch(() => {});
          token = null;
          sessionStorage.removeItem("xevnox-admin");
          await start();
        }),
      ];
    },
  },
};
const secretPanel = (text, secret) => el("div", { className: "panel" }, el("p", {}, text), el("p", { className: "secret" }, secret));

async function orderPage(id) {
  const o = await api(`/orders/${id}`);
  const open = o.status !== "cancelled" && o.status !== "cancelling";
  const patch = (body) => async () => {
    await api(`/orders/${id}`, "PATCH", body);
    await reload();
  };
  // One key per page view: sending the same form twice cannot refund twice.
  const refundKey = crypto.randomUUID();
  const a = o.shippingAddress;
  const next = {
    shipped: ["in_transit", "delivered", "returned"],
    in_transit: ["delivered", "returned"],
    delivered: ["returned"],
    returned: [],
  };
  return [
    el("p", {}, link("orders", "All orders")),
    el("h2", {}, `Order #${o.number}`),
    el(
      "div",
      { className: "columns" },
      el(
        "div",
        { className: "panel" },
        el(
          "dl",
          {},
          [
            ["Placed", when(o.createdAt)],
            ["Email", o.email],
            ["Status", words(o.status)],
            ["Payment", words(o.paymentStatus)],
            ["Fulfilment", words(o.fulfillmentStatus)],
            [
              "Ship to",
              a.name
                ? [a.name, a.line1, a.line2, a.city, a.region, a.postalCode, a.country].filter(Boolean).join(", ")
                : "removed with the account",
            ],
          ].flatMap(([k, v]) => [el("dt", {}, k), el("dd", {}, v)]),
        ),
      ),
      el(
        "div",
        { className: "panel" },
        el(
          "dl",
          {},
          [
            ["Subtotal", money(o.subtotal)],
            [`Discount${o.discountLabel ? ` (${o.discountLabel})` : ""}`, money(-o.discount)],
            [`Shipping${o.shippingLabel ? ` (${o.shippingLabel})` : ""}`, money(o.shipping)],
            ["Tax", money(o.tax)],
            ["Total", money(o.total)],
            ["Refunded", money(o.refunded)],
          ].flatMap(([k, v]) => [el("dt", {}, k), el("dd", {}, v)]),
        ),
      ),
    ),
    table(
      "Items",
      ["Item", "SKU", num("Price"), num("Quantity")],
      o.items.map((i) => [i.title, i.sku, num(money(i.unitPrice)), num(i.quantity)]),
    ),
    o.status === "cancelling" && el("p", {}, "The refund for this cancellation has not finished. Try again to complete it."),
    el(
      "div",
      { className: "row" },
      can("orders:fulfil") && o.status === "confirmed" && button("Start processing", patch({ status: "processing" })),
      can("orders:cancel") &&
        o.status !== "cancelled" &&
        o.fulfillmentStatus === "unfulfilled" &&
        button(
          o.status === "cancelling" ? "Finish cancelling" : "Cancel and refund",
          ask(`Refund ${money(o.total - o.refunded)} and put the items back in stock?`, patch({ status: "cancelled" })),
          "danger",
        ),
    ),
    el("h2", {}, "Shipment"),
    o.shipment
      ? el(
          "div",
          { className: "panel" },
          el("p", {}, [words(o.shipment.status), o.shipment.carrier, o.shipment.trackingNumber].filter(Boolean).join(", ")),
          can("orders:fulfil") &&
            el(
              "div",
              { className: "row" },
              next[o.shipment.status].map((status) =>
                button(`Mark ${words(status)}`, async () => {
                  await api(`/orders/${id}/shipment`, "PATCH", { status });
                  await reload();
                }),
              ),
            ),
        )
      : open && o.paymentStatus !== "refunded" && can("orders:fulfil")
        ? form(
            [
              ["carrier", "Carrier", { required: false }],
              ["trackingNumber", "Tracking number", { required: false }],
              ["trackingUrl", "Tracking link", { type: "url", required: false }],
            ],
            "Mark shipped",
            async (f) => {
              await api(`/orders/${id}/shipment`, "POST", Object.fromEntries(Object.entries(f).filter(([, v]) => v)));
              await reload();
            },
          )
        : el("p", {}, "Nothing to ship."),
    can("refunds:write") &&
      o.refunded < o.total &&
      open && [
        el("h2", {}, "Refund"),
        form(
          [["amount", `Amount (up to ${money(o.total - o.refunded)})`, { type: "number", step: "any" }]],
          "Refund",
          async (f) => {
            await api(`/payments/${o.paymentId}/refunds`, "POST", { amount: minor(f.amount) }, { "idempotency-key": refundKey });
            await reload();
          },
          "Refund sent",
        ),
      ],
  ].flat();
}

async function productPage(id) {
  const p = await api(`/products/${id}`);
  const write = can("catalog:write");
  const save = (body) => api(`/products/${id}`, "PATCH", body);
  const lines = (o) =>
    Object.entries(o)
      .map(([k, v]) => `${k}: ${v}`)
      .join("\n");
  const pairs = (text) =>
    Object.fromEntries(
      text
        .split("\n")
        .map((l) => l.split(/:(.*)/s).map((x) => x?.trim()))
        .filter(([k, v]) => k && v),
    );
  const setImages = async (images) => {
    await save({ images });
    await reload();
  };
  return [
    el("p", {}, link("products", "All products")),
    el("h2", {}, p.title),
    write &&
      form(
        [
          ["title", "Title", { value: p.title }],
          ["slug", "Address name", { value: p.slug }],
          ["category", "Category", { value: p.category ?? "", required: false }],
          ["tags", "Tags, separated by commas", { value: p.tags.join(", "), required: false }],
          ["status", "Status", { options: ["draft", "active", "archived"], value: p.status }],
          ["description", "Description", { type: "textarea", value: p.description, required: false, wide: true }],
          [
            "attributes",
            "Specifications, one per line as Name: value",
            { type: "textarea", value: lines(p.attributes), required: false, wide: true },
          ],
        ],
        "Save product",
        async (f) => {
          await save({
            title: f.title,
            slug: f.slug,
            category: f.category || null,
            status: f.status,
            description: f.description,
            tags: f.tags
              .split(",")
              .map((t) => t.trim())
              .filter(Boolean),
            attributes: pairs(f.attributes),
          });
          await reload();
        },
        "Product saved",
      ),
    el("h2", {}, "Images"),
    el(
      "div",
      { className: "panel" },
      el(
        "div",
        { className: "thumbs" },
        p.images.map((src, i) =>
          el(
            "figure",
            {},
            el("img", { src, alt: `Image ${i + 1} of ${p.title}` }),
            write &&
              el(
                "div",
                { className: "row" },
                i > 0 && button("First", () => setImages([src, ...p.images.filter((x) => x !== src)])),
                button("Remove", () => setImages(p.images.filter((x) => x !== src)), "danger"),
              ),
          ),
        ),
        !p.images.length && "No images yet.",
      ),
    ),
    write &&
      form(
        [["file", "PNG, JPEG, WebP or GIF, up to 5 MB", { type: "file" }]],
        "Upload image",
        async (f) => {
          const { url } = await api("/media", "POST", f.file);
          await setImages([...p.images, url]);
        },
        "Image added",
      ),
    el("h2", {}, "Variants"),
    ...p.variants.map((v) =>
      write
        ? form(
            [
              ["title", "Title", { value: v.title }],
              ["sku", "SKU", { value: v.sku }],
              ["price", "Price", { type: "number", step: "any", value: major(v.price) }],
              ["compareAtPrice", "Old price", { type: "number", step: "any", value: major(v.compareAtPrice), required: false }],
              ["weightGrams", "Weight (g)", { type: "number", value: v.weightGrams }],
              [
                "active",
                "On sale",
                {
                  options: [
                    ["true", "yes"],
                    ["false", "no"],
                  ],
                  value: String(v.active),
                },
              ],
              ["delta", `Change stock (now ${v.onHand}, ${v.reserved} reserved)`, { type: "number", min: -1000000, value: 0 }],
            ],
            "Save variant",
            async (f) => {
              await api(`/variants/${v.id}`, "PATCH", {
                title: f.title,
                sku: f.sku,
                price: minor(f.price),
                compareAtPrice: f.compareAtPrice ? minor(f.compareAtPrice) : null,
                weightGrams: Number(f.weightGrams),
                active: f.active === "true",
              });
              if (Number(f.delta)) await api(`/inventory/${v.id}`, "POST", { delta: Number(f.delta), reason: "dashboard" });
              await reload();
            },
            "Variant saved",
          )
        : el("p", { className: "panel" }, `${v.title}, ${v.sku}, ${money(v.price)}, ${v.available} available`),
    ),
    write &&
      el(
        "details",
        {},
        el("summary", {}, "Add a variant"),
        form(
          [
            ["title", "Title"],
            ["sku", "SKU"],
            ["options", "Options, for example Size: M, Color: Blue", { required: false }],
            ["price", "Price", { type: "number", step: "any" }],
            ["stock", "Stock", { type: "number", value: 0 }],
          ],
          "Add variant",
          async (f) => {
            await api(`/products/${id}/variants`, "POST", {
              title: f.title,
              sku: f.sku,
              price: minor(f.price),
              stock: Number(f.stock),
              options: pairs(f.options.replaceAll(",", "\n")),
            });
            await reload();
          },
          "Variant added",
        ),
      ),
  ];
}

// ---- Shell ----
function chrome() {
  header.hidden = !me;
  if (!me) return;
  $("store").textContent = me.store.name;
  $("who").textContent = `${me.email} (${me.role})`;
  const current = location.hash.slice(1).split(/[/?]/)[0];
  $("nav").replaceChildren(
    ...Object.entries(pages)
      .filter(([, p]) => !p.permission || can(p.permission))
      .map(([name, p]) => el("a", { href: `#${name}`, "aria-current": name === current && "page" }, p.title)),
  );
}
async function route() {
  if (!me) return;
  const [path, query = ""] = location.hash.slice(1).split("?");
  const [name, id] = path.split("/");
  const page = pages[name];
  if (!page || (page.permission && !can(page.permission))) {
    location.hash = can("analytics:read") ? "overview" : "orders";
    return;
  }
  chrome();
  try {
    const content = await page.render(id, query);
    view.replaceChildren(el("h1", {}, page.title), ...content.filter(Boolean));
  } catch (e) {
    say(e.message);
  }
}
async function start() {
  me = token ? await api("/me").catch(() => null) : null;
  chrome();
  if (me) return route();
  view.replaceChildren(
    el("h1", {}, "Sign in"),
    form(
      [
        ["email", "Email", { type: "email" }],
        ["password", "Password", { type: "password" }],
      ],
      "Sign in",
      async (f) => {
        token = (await api("/login", "POST", f)).token;
        sessionStorage.setItem("xevnox-admin", token);
        await start();
      },
    ),
  );
}
addEventListener("hashchange", () => {
  say("");
  void route();
});
start();
