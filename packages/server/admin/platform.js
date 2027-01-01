// For whoever runs the server: accounts, stores, plans and invoices. Separate from the dashboard of a store, with a token instead of a login.
import {
  $,
  ask,
  button,
  details,
  el,
  facts,
  filters,
  form,
  link,
  listQuery,
  num,
  pager,
  panel,
  router,
  row,
  say,
  secretPanel,
  section,
  state,
  table,
  view,
} from "/admin/ui.js";

const KEY = "xevnox-platform";
let token = sessionStorage.getItem(KEY);
async function api(path, method = "GET", body) {
  const res = await fetch(`/v1/platform${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body && { "content-type": "application/json" }) },
    body: body && JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  if (res.ok) return json;
  if (res.status === 401) {
    sessionStorage.removeItem(KEY);
    token = null;
  }
  const more = Array.isArray(json?.error?.details) ? `: ${json.error.details.map((d) => `${d.path} ${d.message}`).join(", ")}` : "";
  throw new Error((json?.error?.message ?? "Request failed") + more);
}
const reload = () => router.route();
const amount = (v, currency) => {
  const f = new Intl.NumberFormat("en-US", { style: "currency", currency });
  return f.format(v / 10 ** f.resolvedOptions().maximumFractionDigits);
};
const minor = (v, currency) =>
  Math.round(Number(v) * 10 ** new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions().maximumFractionDigits);
const day = (v) => (v ? new Date(v).toLocaleDateString("en-GB", { dateStyle: "medium" }) : "");
const megabytes = (v) => `${(v / 1e6).toLocaleString("en-US", { maximumFractionDigits: 1 })} MB`;
const LIMITS = [
  ["stores", "Stores"],
  ["products", "Products"],
  ["staff", "Staff logins"],
  ["requests", "Requests per month"],
  ["uploadBytes", "Uploads"],
];
const shown = (key, v) => (v === undefined ? "no limit" : key === "uploadBytes" ? megabytes(v) : v.toLocaleString("en-US"));

const storeTable = (stores, empty) =>
  table(
    "Stores",
    ["Store", "Id", "Status", "Since", ""],
    stores.map((s) => [
      s.name,
      s.id,
      [
        state(s.status),
        s.suspendedFor ? ` (${{ operator: "by you", payment: "not paid", ended: "subscription ended" }[s.suspendedFor]})` : "",
      ],
      day(s.createdAt),
      s.status === "active"
        ? button(
            "Suspend",
            ask(`Suspend ${s.name}? Its shop stops at once.`, async () => {
              await api(`/stores/${s.id}`, "PATCH", { status: "suspended" });
              await reload();
            }),
            "danger",
          )
        : button("Activate", async () => {
            await api(`/stores/${s.id}`, "PATCH", { status: "active" });
            await reload();
          }),
    ]),
    empty,
  );
const invoiceTable = (invoices) =>
  table(
    "Invoices",
    [num("No."), "Account", "Plan", "Month from", num("Amount"), "Due", "Status", ""],
    invoices.map((i) => [
      num(i.number),
      link(`accounts/${i.accountId}`, i.accountName ?? "this account"),
      i.planName,
      day(i.periodStart),
      num(amount(i.amount, i.currency)),
      day(i.dueAt),
      i.overdue ? state("overdue") : [state(i.status), i.reference ? ` ${i.reference}` : ""],
      i.status === "open" &&
        row(
          button("Paid", async () => {
            const reference = prompt("Reference of the payment, for example the number of the bank transfer");
            if (!reference) return false;
            await api(`/invoices/${i.id}/settle`, "POST", { status: "paid", reference });
            await reload();
          }),
          button(
            "Not owed",
            async () => {
              const reference = prompt("Why is this invoice not owed any more?");
              if (!reference) return false;
              await api(`/invoices/${i.id}/settle`, "POST", { status: "void", reference });
              await reload();
            },
            "danger",
          ),
        ),
    ]),
    "No invoices.",
  );

const pages = {
  overview: {
    title: "Overview",
    async render() {
      const o = await api("/overview");
      const { health } = o;
      return [
        facts([
          ["Accounts", o.accounts],
          ["Stores", `${o.stores}${o.suspendedStores ? `, ${o.suspendedStores} suspended` : ""}`],
          ["Subscriptions", o.subscriptions.map((s) => `${s.count} ${s.status.replace("_", " ")}`).join(", ") || "none"],
          ["Per month", o.monthly.map((m) => amount(m.amount, m.currency)).join(" and ") || "nothing yet"],
          [
            "Open invoices",
            o.openInvoices.map((i) => `${i.count} for ${amount(i.amount, i.currency)}, ${i.overdue} overdue`).join("; ") || "none",
          ],
          ["Orders in 30 days", o.orders30Days],
          ["Requests in 30 days", o.requests30Days.toLocaleString("en-US")],
        ]),
        section(
          "Server",
          facts([
            ["Database", megabytes(o.databaseBytes)],
            ["Migrations", health.missingMigrations.length ? `missing: ${health.missingMigrations.join(", ")}` : "complete"],
            [
              "Newest backup",
              health.backupAgeHours === null ? "none made with deploy/backup.sh" : `${Math.floor(health.backupAgeHours)} hours old`,
            ],
          ]),
          table(
            "Background jobs of this server",
            ["Job", "Last finished"],
            Object.entries(health.jobs).map(([name, at]) => [name, new Date(at).toLocaleString("en-GB")]),
            "No job has finished on this server yet.",
          ),
        ),
      ];
    },
  },
  accounts: {
    title: "Accounts",
    async render(id, query) {
      const plans = await api("/plans");
      const choices = plans.filter((p) => p.active).map((p) => [p.id, `${p.name}, ${amount(p.price, p.currency)}`]);
      if (id) return account(await api(`/accounts/${id}`), choices);
      const list = await api(`/accounts?${listQuery(query)}`);
      return [
        filters("accounts", [["search", "Name or email", { value: query.get("search") ?? "" }]]),
        choices.length
          ? details(
              "New account",
              form(
                [
                  ["name", "Name"],
                  ["email", "Email", { type: "email" }],
                  ["planId", "Plan", { options: choices }],
                ],
                "Create account",
                async (f) => {
                  location.hash = `accounts/${(await api("/accounts", "POST", f)).id}`;
                },
              ),
            )
          : panel(el("p", {}, "Create a ", link("plans", "plan"), " first. Every account has one.")),
        table(
          "Accounts",
          ["Account", "Email", "Plan", "Subscription", num("Stores"), num("Open invoices")],
          list.map((a) => [
            link(`accounts/${a.id}`, a.name),
            a.email,
            a.planId ?? "none",
            state(a.subscriptionStatus ?? "ended"),
            num(a.stores),
            num(a.openInvoices),
          ]),
        ),
        pager("accounts", query, list.length),
      ];
    },
  },
  stores: {
    title: "Stores",
    async render(_id, query) {
      const list = await api(`/stores?${listQuery(query)}`);
      return [
        filters("stores", [["search", "Name or id", { value: query.get("search") ?? "" }]]),
        storeTable(list),
        pager("stores", query, list.length),
      ];
    },
  },
  plans: {
    title: "Plans",
    async render() {
      const plans = await api("/plans");
      return [
        table(
          "Plans",
          ["Plan", num("Per month"), num("Trial days"), ...LIMITS.map(([, label]) => num(label)), ""],
          plans.map((p) => [
            `${p.name} (${p.id})`,
            num(amount(p.price, p.currency)),
            num(p.trialDays),
            ...LIMITS.map(([key]) => num(shown(key, p.limits[key]))),
            button(p.active ? "Offer no longer" : "Offer again", async () => {
              await api(`/plans/${p.id}`, "PATCH", { active: !p.active });
              await reload();
            }),
          ]),
          "No plans yet.",
        ),
        details(
          "New plan",
          form(
            [
              ["id", "Short name, like starter"],
              ["name", "Name"],
              ["price", "Price per month", { type: "number", step: "any" }],
              ["currency", "Currency", { value: "pkr" }],
              ["trialDays", "Trial days", { type: "number", value: 0 }],
              ...LIMITS.map(([key, label]) => [
                key,
                key === "uploadBytes" ? "Uploads in MB" : label,
                { type: "number", required: false, hint: "Empty: no limit" },
              ]),
            ],
            "Create plan",
            async ({ id, name, price, currency, trialDays, ...f }) => {
              const limits = Object.fromEntries(
                Object.entries(f)
                  .filter(([, v]) => v !== null)
                  .map(([k, v]) => [k, k === "uploadBytes" ? v * 1e6 : v]),
              );
              const code = currency.toLowerCase();
              await api("/plans", "POST", { id, name, price: minor(price, code), currency: code, trialDays, limits });
              await reload();
            },
          ),
        ),
      ];
    },
  },
  invoices: {
    title: "Invoices",
    async render(_id, query) {
      const list = await api(`/invoices?${listQuery(query)}`);
      return [
        el("p", {}, "The server writes invoices and never collects money. Mark one as paid when the money has arrived."),
        filters("invoices", [["status", "Status", { options: [["", "any"], "open", "paid", "void"], value: query.get("status") ?? "" }]]),
        invoiceTable(list),
        pager("invoices", query, list.length),
      ];
    },
  },
  log: {
    title: "Log",
    async render(_id, query) {
      const list = await api(`/log?${listQuery(query)}`);
      return [
        table(
          "Log",
          ["When", "What", "On", "Details"],
          list.map((l) => [
            new Date(l.createdAt).toLocaleString("en-GB"),
            l.action,
            l.target,
            Object.keys(l.data).length ? JSON.stringify(l.data) : "",
          ]),
        ),
        pager("log", query, list.length),
      ];
    },
  },
};
function account(a, choices) {
  const sub = a.subscription;
  const running = sub && sub.status !== "cancelled";
  const change = (path, method, body) => async () => {
    await api(`/accounts/${a.id}${path}`, method, body);
    await reload();
  };
  return [
    el("p", {}, link("accounts", "All accounts")),
    el("h2", {}, a.name),
    facts([
      ["Email", a.email],
      ["Plan", a.plan?.name],
      ["Subscription", sub && state(sub.status)],
      [running && sub.cancelAtPeriodEnd ? "Ends" : "Next month from", running && day(sub.periodEnd)],
    ]),
    table(
      "Use of the plan",
      ["", num("Used"), num("Allowed"), ""],
      LIMITS.map(([key, label]) => [
        label,
        num(shown(key, a.usage[key])),
        num(shown(key, a.plan?.limits[key])),
        a.over.includes(key) ? state("exceeded") : "",
      ]),
    ),
    form(
      [["planId", "Plan", { options: choices, value: sub?.planId }]],
      running ? "Change plan" : "Start again",
      (f) => change("/plan", "PUT", f)(),
      "Plan changed",
    ),
    running &&
      row(
        sub.cancelAtPeriodEnd
          ? button("Do not end it", change("/resume", "POST"))
          : button(
              "End subscription",
              ask("End it at the end of this month? The stores of this account then stop.", change("/cancel", "POST")),
              "danger",
            ),
      ),
    section("Stores", storeTable(a.stores, "No store yet.")),
    running &&
      details(
        "New store",
        form(
          [
            ["name", "Name"],
            ["currency", "Currency", { value: "pkr" }],
            ["timezone", "Time zone", { value: Intl.DateTimeFormat().resolvedOptions().timeZone }],
            ["email", "Email of the owner", { type: "email" }],
            ["password", "First password of the owner", { type: "password", hint: "At least 12 characters" }],
          ],
          "Create store",
          async ({ email, password, currency, ...f }) => {
            const keys = await api("/stores", "POST", {
              ...f,
              currency: currency.toLowerCase(),
              accountId: a.id,
              owner: { email, password },
            });
            await reload();
            view.prepend(secretPanel("The keys of the new store, shown only once: public, then secret.", keys.publicKey, keys.secretKey));
          },
        ),
      ),
    section("Invoices", invoiceTable(a.invoices)),
  ];
}

let visit = 0;
router.route = async () => {
  const mine = ++visit;
  if (!token) return signIn();
  const [path, query = ""] = location.hash.slice(1).split("?");
  const [name, id] = path.split("/");
  if (!pages[name]) {
    location.hash = "overview";
    return;
  }
  $("bar").hidden = false;
  document.body.classList.add("signed-in");
  $("nav").replaceChildren(
    el(
      "section",
      {},
      el(
        "ul",
        {},
        Object.entries(pages).map(([key, p]) =>
          el("li", {}, el("a", { href: `#${key}`, "aria-current": key === name && "page" }, p.title)),
        ),
      ),
      button("Sign out", () => {
        sessionStorage.removeItem(KEY);
        token = null;
        return reload();
      }),
    ),
  );
  let content;
  try {
    content = await pages[name].render(id, new URLSearchParams(query));
  } catch (e) {
    say(e.message);
    if (!token) return signIn();
    content = [button("Try again", reload)];
  }
  if (mine !== visit) return;
  document.title = `${pages[name].title}, Platform`;
  view.replaceChildren(el("h1", {}, pages[name].title), ...content.flat(9).filter(Boolean));
};
function signIn() {
  $("bar").hidden = true;
  document.body.classList.remove("signed-in");
  document.title = "Platform";
  view.replaceChildren(
    el("h1", {}, "Platform"),
    form(
      [["token", "Platform token", { type: "password", autocomplete: "off", hint: "PLATFORM_TOKEN of this server" }]],
      "Continue",
      async (f) => {
        token = f.token;
        await api("/overview");
        sessionStorage.setItem(KEY, token);
        await reload();
      },
    ),
  );
}
addEventListener("hashchange", () => {
  say("");
  scrollTo(0, 0);
  void reload();
});
void reload();
