// All values are inserted with textContent, never innerHTML, so store data cannot inject markup.
const view = document.querySelector("#view"), nav = document.querySelector("#nav"), message = document.querySelector("#message");
let token = sessionStorage.getItem("xevnox-admin");

function el(tag, attrs = {}, ...children) {
  const node = Object.assign(document.createElement(tag), attrs);
  node.append(...children);
  return node;
}
async function api(path, method = "GET", body, headers = {}) {
  const res = await fetch(path, { method, body: body && JSON.stringify(body),
    headers: { ...(body && { "content-type": "application/json" }), ...(token && { "x-admin-token": token }), ...headers } });
  const data = await res.json().catch(() => null);
  if (res.status === 401 && token) signOut();
  if (!res.ok) throw new Error(data?.error?.message ?? "Request failed");
  return data;
}
const act = (fn) => async (event) => {
  event?.preventDefault();
  message.textContent = "";
  try { await fn(event); } catch (e) { message.textContent = e.message; }
};
const money = (v) => (v / 100).toFixed(2);
const minor = (v) => Math.round(Number(v) * 100);
const button = (text, fn) => el("button", { type: "button", textContent: text, onclick: act(fn) });
const table = (heads, rows) => el("div", { className: "table" }, rows.length
  ? el("table", {}, el("tr", {}, ...heads.map((h) => el("th", { textContent: h }))), ...rows.map((r) => el("tr", {}, ...r.map((c) => el("td", {}, c instanceof Node || Array.isArray(c) ? el("span", {}, ...[c].flat()) : String(c))))))
  : "Nothing here yet.");
function form(fields, submit, onSubmit) {
  const inputs = fields.map(([name, label, type = "text", options]) => {
    const input = options ? el("select", { name }, ...options.map((o) => el("option", { value: o, textContent: o })))
      : el("input", { name, type, required: true, ...(type === "number" && { step: "0.01", min: "0" }) });
    return el("label", {}, label, input);
  });
  return el("form", { onsubmit: act(async (e) => { await onSubmit(Object.fromEntries(new FormData(e.target))); }) }, ...inputs, el("button", { textContent: submit }));
}

const pages = {
  async Overview() {
    const s = await api("/v1/admin/stats");
    const card = (label, value) => el("div", { className: "card" }, label, el("b", { textContent: value }));
    return [el("div", { className: "cards" }, card("Net revenue", `${money(s.netRevenue)} ${s.currency.toUpperCase()}`), card("Orders", s.orders),
      card("Active products", s.products), card("Customers", s.customers)),
      el("h3", { textContent: "Low stock (5 or fewer)" }), table(["SKU", "Available"], s.lowStock.map((v) => [v.sku, v.available]))];
  },
  async Products() {
    const { items } = await api("/v1/admin/products?limit=100");
    return [
      el("h3", { textContent: "New product" }),
      form([["title", "Title"], ["sku", "SKU"], ["price", "Price", "number"], ["stock", "Stock", "number"]], "Create product", async (f) => {
        const slug = f.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `product-${Date.now()}`;
        await api("/v1/admin/products", "POST", { title: f.title, slug, status: "active",
          variants: [{ sku: f.sku, title: "Default", price: minor(f.price), stock: Math.trunc(Number(f.stock)) }] });
        await show("Products");
      }),
      table(["Product", "SKU", "Price", "Available", "Status", "Actions"], items.flatMap((p) => p.variants.map((v) => [p.title, v.sku, money(v.price), v.available, p.status, [
        button("Add 1", async () => { await api(`/v1/admin/inventory/${v.id}`, "POST", { delta: 1, reason: "dashboard" }); await show("Products"); }),
        button(p.status === "archived" ? "Activate" : "Archive", async () => {
          await api(`/v1/admin/products/${p.id}`, "PATCH", { status: p.status === "archived" ? "active" : "archived" }); await show("Products"); }),
      ]]))),
    ];
  },
  async Orders() {
    const orders = await api("/v1/admin/orders?limit=100");
    const update = (o, body) => async () => { await api(`/v1/admin/orders/${o.id}`, "PATCH", body); await show("Orders"); };
    return [table(["#", "Email", "Total", "Payment", "Status", "Fulfilment", "Actions"], orders.map((o) => [o.number, o.email, money(o.total), o.paymentStatus, o.status, o.fulfillmentStatus, [
      ...(o.status !== "cancelled" && o.fulfillmentStatus === "unfulfilled" ? [button("Ship", update(o, { fulfillmentStatus: "shipped" })), button("Cancel", update(o, { status: "cancelled" }))] : []),
      ...(o.fulfillmentStatus === "shipped" ? [button("Delivered", update(o, { fulfillmentStatus: "delivered" }))] : []),
      ...(o.paymentStatus !== "refunded" ? [button("Refund", async () => {
        const amount = prompt("Refund amount");
        if (!amount) return;
        await api(`/v1/admin/payments/${o.paymentId}/refunds`, "POST", { amount: minor(amount) }, { "idempotency-key": crypto.randomUUID() });
        await show("Orders");
      })] : []),
    ]]))];
  },
  async Discounts() {
    const coupons = await api("/v1/admin/coupons");
    return [
      form([["code", "Code"], ["type", "Type", "text", ["percent", "fixed"]], ["value", "Percent or amount", "number"]], "Create coupon", async (f) => {
        await api("/v1/admin/coupons", "POST", { code: f.code, type: f.type, value: f.type === "fixed" ? minor(f.value) : Math.trunc(Number(f.value)) });
        await show("Discounts");
      }),
      table(["Code", "Type", "Value", "Active"], coupons.map((c) => [c.code, c.type, c.type === "fixed" ? money(c.value) : c.value, c.active ? "yes" : "no"])),
    ];
  },
};
async function show(name) {
  const content = await pages[name]();
  view.replaceChildren(el("h2", { textContent: name }), ...content);
}
function signOut() { token = null; sessionStorage.removeItem("xevnox-admin"); start(); }
function start() {
  nav.hidden = !token;
  if (!token) {
    view.replaceChildren(el("h2", { textContent: "Sign in" }), form([["email", "Email", "email"], ["password", "Password", "password"]], "Sign in", async (f) => {
      token = (await api("/v1/admin/login", "POST", f)).token;
      sessionStorage.setItem("xevnox-admin", token);
      start();
    }));
    return;
  }
  nav.replaceChildren(...Object.keys(pages).map((n) => button(n, () => show(n))), button("Sign out", async () => { await api("/v1/admin/logout", "POST").catch(() => {}); signOut(); }));
  act(() => show("Overview"))();
}
start();
