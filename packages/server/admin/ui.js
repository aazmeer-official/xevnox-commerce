// What all pages share. Every value is inserted as text, never as HTML, so store data cannot inject markup.
export const $ = (id) => document.getElementById(id);
export const view = $("view");

// ---- Session ----
const KEY = "xevnox-admin";
let token = sessionStorage.getItem(KEY);
/** The signed-in person, the store and the permissions. */
export let me = null;
export const session = { expired: async () => {} };
export function setToken(value) {
  token = value;
  if (value) sessionStorage.setItem(KEY, value);
  else sessionStorage.removeItem(KEY);
}
export async function loadMe() {
  me = token ? await api("/me").catch(() => null) : null;
  return me;
}
export const can = (permission) => me.permissions.includes(permission);

// ---- Requests ----
/** Asks for the password again, and for the code when there is one. Answers false when the person closes the dialog. */
let asking = null;
const confirmIdentity = () => {
  asking ??= new Promise((resolve) => {
    const dialog = el("dialog", { "aria-label": "Confirm that it is you" });
    const problem = el("p", { role: "alert" });
    dialog.append(
      el("h2", {}, "Confirm that it is you"),
      el("p", {}, "This change needs your password again, because you signed in a while ago."),
      form(
        [
          ["password", "Password", { type: "password", autocomplete: "current-password" }],
          ...(me?.mfa.enabled ? [["code", "Code from your app, or a recovery code", { autocomplete: "one-time-code" }]] : []),
        ],
        "Confirm",
        async (f) => {
          try {
            await send("/me/confirm", "POST", f);
          } catch (e) {
            problem.textContent = e.message;
            return;
          }
          dialog.returnValue = "yes";
          dialog.close("yes");
        },
      ),
      problem,
      el("button", { type: "button", className: "quiet", onclick: () => dialog.close() }, "Cancel"),
    );
    dialog.addEventListener("close", () => {
      dialog.remove();
      asking = null;
      resolve(dialog.returnValue === "yes");
    });
    document.body.append(dialog);
    dialog.showModal();
  });
  return asking;
};
async function request(path, method, body, headers) {
  try {
    return await send(path, method, body, headers);
  } catch (e) {
    if (e.code !== "REAUTH_REQUIRED" || !(await confirmIdentity())) throw e;
    return send(path, method, body, headers);
  }
}
async function send(path, method, body, headers) {
  const raw = body instanceof Blob;
  const res = await fetch(`/v1/admin${path}`, {
    method,
    body: raw ? body : body && JSON.stringify(body),
    headers: {
      ...(body && { "content-type": raw ? body.type || "application/octet-stream" : "application/json" }),
      ...(token && { "x-admin-token": token }),
      ...headers,
    },
  });
  if (res.ok) return res;
  const problem = (await res.json().catch(() => null))?.error;
  // Inside a session these two are about what was typed, and the session itself is fine.
  if (res.status === 401 && token && path !== "/me/confirm") {
    setToken(null);
    await session.expired();
  }
  const details = Array.isArray(problem?.details) ? `: ${problem.details.map((d) => `${d.path} ${d.message}`).join(", ")}` : "";
  throw Object.assign(new Error((problem?.message ?? "Request failed") + details), { code: problem?.code });
}
export const api = async (path, method = "GET", body, headers = {}) => (await request(path, method, body, headers)).json();
export const text = async (path) => (await request(path, "GET")).text();
export const file = async (path) => (await request(path, "GET")).blob();
/** One per form: sending the same form twice then has no second effect. */
export const once = () => ({
  "idempotency-key": Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join(""),
});

// ---- Elements ----
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k in node && k !== "list") node[k] = v;
    else if (v !== undefined && v !== false) node.setAttribute(k, v);
  }
  node.append(...children.flat(9).filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}
export function say(message, ok = false) {
  $("message").textContent = message;
  $("message").className = ok ? "ok" : "";
}
/** Runs an action with its button disabled, so a double click cannot send it twice. */
export const act = (fn, done) => async (event) => {
  event?.preventDefault();
  const target = event?.submitter ?? event?.currentTarget;
  if (target) target.disabled = true;
  say("");
  try {
    if ((await fn(event)) !== false && done) say(done, true);
  } catch (e) {
    say(e.message);
    $("message").scrollIntoView({ block: "nearest" });
  }
  if (target) target.disabled = false;
};
export const button = (label, fn, kind = "quiet", done) => el("button", { type: "button", className: kind, onclick: act(fn, done) }, label);
/** Asks first. Returns false when the answer is no, so no success message appears. */
export const ask = (question, fn) => async () => (confirm(question) ? fn() : false);
export const link = (hash, label) => el("a", { href: `#${hash}` }, label);
export const row = (...children) => el("div", { className: "row" }, children);
export const panel = (...children) => el("div", { className: "panel" }, children);
export const details = (title, ...children) => el("details", {}, el("summary", {}, title), children);
export const section = (title, ...children) => el("section", {}, el("h2", {}, title), children);
export const columns = (...children) => el("div", { className: "columns" }, children);
/** rows: [term, description]. Empty descriptions are left out. */
export const facts = (rows) =>
  el(
    "dl",
    {},
    rows.filter((r) => r && r[1] !== null && r[1] !== undefined && r[1] !== "").map(([k, v]) => [el("dt", {}, k), el("dd", {}, v)]),
  );
export const secretPanel = (label, ...secrets) =>
  el(
    "div",
    { className: "panel", role: "alert" },
    el("p", {}, label),
    secrets.map((s) => el("p", { className: "secret" }, s)),
  );
export function saveAs(blob, name) {
  const a = el("a", { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
/** Shows a printable page. Without allow-scripts nothing inside it can run. */
export function printable(html, title) {
  const frame = el("iframe", { title, sandbox: "allow-same-origin allow-modals", srcdoc: html });
  const box = panel(
    row(
      button("Print or save as PDF", () => frame.contentWindow.print()),
      button("Close", () => box.remove()),
    ),
    frame,
  );
  view.prepend(box);
}

// ---- Values ----
const NO_DECIMALS = ["bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga", "pyg", "rwf", "vnd", "vuv", "xaf", "xof", "xpf"];
/** The same list as on the server. Browsers have another opinion on some currencies: for PKR they show no paisa, but the server counts them. */
export const decimals = (currency) => (NO_DECIMALS.includes(currency) ? 0 : 2);
const digits = () => decimals(me.store.currency);
export const cur = () => me.store.currency;
export const money = (v) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: cur(),
    minimumFractionDigits: digits(),
    maximumFractionDigits: digits(),
  }).format(v / 10 ** digits());
export const minor = (v) => Math.round(Number(v) * 10 ** digits());
export const major = (v) => (v === null || v === undefined ? "" : (v / 10 ** digits()).toFixed(digits()));
export const when = (v) =>
  v ? new Date(v).toLocaleString("en-GB", { timeZone: me.store.timezone, dateStyle: "medium", timeStyle: "short" }) : "";
/** For date inputs, in this browser's own time. */
export const localInput = (v) => {
  if (!v) return "";
  const d = new Date(v);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: me.store.timezone }).format(new Date());
export const daysAgo = (n) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: me.store.timezone }).format(new Date(Date.now() - n * 86_400_000));
export const words = (v) => String(v ?? "").replaceAll("_", " ");
export const num = (value) => ({ num: true, value });
const GOOD = [
  "succeeded",
  "delivered",
  "active",
  "approved",
  "completed",
  "paid",
  "processed",
  "recovered",
  "resolved",
  "refunded",
  "won",
  "confirmed",
];
const BAD = ["failed", "rejected", "lost", "cancelled", "suspended", "disabled", "returned", "expired"];
/** A status with a mark in front. The word itself always says what it means, the colour only helps to find it. */
export const state = (value) =>
  value ? el("span", { className: `state ${GOOD.includes(value) ? "good" : BAD.includes(value) ? "bad" : "wait"}` }, words(value)) : "";

export function table(caption, heads, rows, empty = "Nothing here yet.") {
  if (!rows.length) return el("div", { className: "table" }, el("p", { className: "empty" }, empty));
  const cell = (tag) => (c) => {
    const isNum = c?.num === true;
    const value = isNum ? c.value : c;
    return el(
      tag,
      { className: isNum ? "num" : "", ...(tag === "th" && { scope: "col" }) },
      [value === false ? "" : (value ?? "")].flat().map((x) => (x instanceof Node ? x : String(x))),
    );
  };
  return el(
    "div",
    { className: "table", tabIndex: 0, role: "region", "aria-label": caption },
    el(
      "table",
      {},
      el("thead", {}, el("tr", {}, heads.map(cell("th")))),
      el(
        "tbody",
        {},
        rows.map((r) => el("tr", {}, r.map(cell("td")))),
      ),
    ),
  );
}

// ---- Forms ----
let hints = 0;
/**
 * fields: [name, label, { type, value, options, required, wide, hint, min, step, accept }]
 * The submitted values have the right type already: money in minor units, numbers, booleans, ISO dates, arrays for "checks".
 * An empty optional number, amount or date is null.
 */
export function form(fields, submit, onSubmit, done) {
  const readers = {};
  const controls = fields.filter(Boolean).map(([name, label, o = {}]) => {
    // A list with an empty choice ("any", "no zone") is complete as it is. Marking it required would block the form without a word.
    const required = (o.required ?? true) && !o.options?.some((x) => [x].flat()[0] === "");
    const number = o.type === "number" || o.type === "money";
    if (o.type === "checks") {
      readers[name] = (data) => data.getAll(name);
      return el(
        "fieldset",
        {},
        el("legend", {}, label),
        o.options.map((x) => {
          const [value, title] = Array.isArray(x) ? x : [x, x];
          return el("label", {}, el("input", { type: "checkbox", name, value, checked: (o.value ?? []).includes(value) }), title);
        }),
      );
    }
    if (o.type === "checkbox") {
      readers[name] = (data) => data.has(name);
      return el("label", { className: "check" }, el("input", { type: "checkbox", name, checked: !!o.value }), label);
    }
    readers[name] = (data) => {
      const v = data.get(name);
      if (!number && o.type !== "datetime-local") return typeof v === "string" ? v.trim() : v;
      if (v === "") return null;
      return o.type === "money" ? minor(v) : number ? Number(v) : new Date(v).toISOString();
    };
    const input = o.options
      ? el(
          "select",
          { name, required },
          o.options.map((x) => {
            const [value, title] = Array.isArray(x) ? x : [x, words(x)];
            return el("option", { value, selected: value === o.value }, title);
          }),
        )
      : o.type === "textarea"
        ? el("textarea", { name, required })
        : el("input", {
            name,
            type: o.type === "money" ? "number" : (o.type ?? "text"),
            required,
            ...(number && { step: o.step ?? (o.type === "money" ? "any" : "1"), min: o.min ?? "0" }),
            ...(o.accept && { accept: o.accept }),
            ...(o.type === "password" && { autocomplete: o.autocomplete ?? "new-password" }),
            ...(o.type !== "password" && o.autocomplete && { autocomplete: o.autocomplete }),
            ...(o.placeholder && { placeholder: o.placeholder }),
          });
    if (o.value !== undefined && o.value !== null && !o.options && o.type !== "file")
      input.value = o.type === "money" ? major(o.value) : o.type === "datetime-local" ? localInput(o.value) : o.value;
    const wide = o.wide ? "wide" : "";
    if (!o.hint) return el("label", { className: wide }, label, input);
    // The hint describes the field and is not part of its name, so screen readers say it after the label.
    const hintId = `hint-${++hints}`;
    input.setAttribute("aria-describedby", hintId);
    return el("div", { className: `field ${wide}` }, el("label", {}, label, input), el("small", { id: hintId }, o.hint));
  });
  return el(
    "form",
    {
      className: "panel",
      onsubmit: act((e) => {
        const data = new FormData(e.target);
        return onSubmit(Object.fromEntries(Object.entries(readers).map(([name, read]) => [name, read(data)])), e.target);
      }, done),
    },
    controls,
    el("button", {}, submit),
  );
}
/** Filters live in the address, so they survive a reload and can be shared. */
export function filters(page, fields, submit = "Show") {
  return form(
    fields.map(([name, label, o]) => [name, label, { required: false, ...o }]),
    submit,
    async (values) => {
      const query = new URLSearchParams(Object.entries(values).filter(([, v]) => v !== "" && v !== null && v !== false));
      const next = `#${page}${query.size ? `?${query}` : ""}`;
      if (next === location.hash) await reload();
      else location.hash = next;
    },
  );
}
export const PAGE = 50;
/** Adds limit and offset to the filters of the address. */
export const listQuery = (query, extra = {}) =>
  new URLSearchParams([...Object.entries({ limit: PAGE, ...extra }), ...[...query].filter(([, v]) => v !== "")]).toString();
export function pager(page, query, count) {
  const offset = Number(query.get("offset") ?? 0);
  const to = (n) => {
    const q = new URLSearchParams(query);
    if (n > 0) q.set("offset", n);
    else q.delete("offset");
    return `${page}?${q}`;
  };
  if (!offset && count < PAGE) return null;
  return el("p", { className: "row" }, offset > 0 && link(to(offset - PAGE), "Newer"), count === PAGE && link(to(offset + PAGE), "Older"));
}
export const router = { route: async () => {} };
export const reload = () => router.route();

// ---- Revenue chart: one series, so no legend. Hover or focus shows the day; the table below it holds the same numbers. ----
export function chart(series) {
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
  const label = (caption, css) => {
    const n = el("span", {}, caption);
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
