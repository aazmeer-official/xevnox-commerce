// Payments, refunds, bank transfers, reconciliation, gift cards and reports.
import {
  api,
  ask,
  button,
  can,
  columns,
  daysAgo,
  details,
  el,
  facts,
  file,
  filters,
  form,
  link,
  listQuery,
  me,
  money,
  num,
  once,
  pager,
  panel,
  reload,
  row,
  saveAs,
  secretPanel,
  section,
  state,
  table,
  today,
  view,
  when,
  words,
} from "./ui.js";

const orderLink = (x) => (x.orderId ? link(`orders/${x.orderId}`, `#${x.orderNumber ?? "order"}`) : "");
const any = ["", "any"];

// ---- Payments ----
const payments = {
  title: "Payments",
  permission: "payments:read",
  async render(id, query) {
    if (id) return paymentPage(id);
    if (query.get("view") === "events") return eventList(query);
    const list = await api(`/payments?${listQuery(query)}`);
    return [
      el("p", {}, link("payments?view=events", "Messages received from payment providers")),
      filters("payments", [
        ["search", "Order number, email or reference", { value: query.get("search") ?? "" }],
        [
          "status",
          "Status",
          { options: [any, "pending", "authorized", "succeeded", "failed", "cancelled"], value: query.get("status") ?? "" },
        ],
        [
          "provider",
          "Paid with",
          {
            options: [any, ...new Set(["gift_card", ...me.paymentProviders])].map((p) => (Array.isArray(p) ? p : [p, words(p)])),
            value: query.get("provider") ?? "",
          },
        ],
      ]),
      table(
        "Payments",
        ["Payment", "Order", "Email", "Paid with", num("Amount"), num("Refunded"), "Status", "Dispute"],
        list.map((p) => [
          link(`payments/${p.id}`, when(p.createdAt)),
          orderLink(p),
          p.email,
          p.giftCardHint ? `gift card ${p.giftCardHint}` : words(p.provider),
          num(money(p.amount)),
          num(p.refunded ? money(p.refunded) : ""),
          state(p.status),
          state(p.disputeStatus),
        ]),
        query.size ? "No payment matches." : undefined,
      ),
      pager("payments", query, list.length),
    ];
  },
};
const eventTable = (events) =>
  table(
    "Messages from payment providers",
    ["Received", "Type", "Status", num("Tries"), num("Repeated"), "Last error"],
    events.map((e) => [
      when(e.receivedAt),
      e.paymentId ? link(`payments/${e.paymentId}`, words(e.type.replaceAll(".", " "))) : words(e.type.replaceAll(".", " ")),
      state(e.status),
      num(e.attempts),
      num(e.duplicates),
      e.lastError ?? "",
    ]),
    "No messages.",
  );
async function eventList(query) {
  const q = new URLSearchParams(query);
  q.delete("view");
  const events = await api(`/payment-events?${listQuery(q)}`);
  return [
    el("p", {}, link("payments", "All payments")),
    el("h2", {}, "Messages received from payment providers"),
    el("p", {}, "Every message is stored before it is handled, and each is handled once, however often the provider repeats it."),
    eventTable(events),
    pager("payments", query, events.length),
  ];
}
const refundTable = (list) =>
  table(
    "Refunds",
    ["Started", "Order", "Paid with", num("Amount"), "Status", "By", "Reason", "Problem", ""],
    list.map((r) => [
      when(r.createdAt),
      orderLink(r),
      link(`payments/${r.paymentId}`, words(r.provider)),
      num(money(r.amount)),
      [state(r.status), r.kind === "chargeback" && " (chargeback)"],
      r.actor,
      r.reason ?? "",
      r.failure ?? "",
      r.needsPayout && can("refunds:write") && link(`refunds/${r.id}`, "Pay out"),
    ]),
    "No refunds.",
  );
async function paymentPage(id) {
  const p = await api(`/payments/${id}`);
  const left = p.amount - p.refunds.filter((r) => r.status !== "failed").reduce((n, r) => n + r.amount, 0);
  const key = once();
  return [
    el("p", {}, link("payments", "All payments")),
    el("h2", {}, `${money(p.amount)} with ${words(p.provider)}`),
    panel(
      facts([
        ["Status", state(p.status)],
        ["Order", p.orderId ? link(`orders/${p.orderId}`, "Open the order") : "none"],
        ["Provider's reference", p.providerRef],
        ["Problem", p.failure],
        ["Dispute", state(p.disputeStatus)],
        ["Started", when(p.createdAt)],
        ["Last change", when(p.updatedAt)],
      ]),
      can("payments:write") &&
        p.provider !== "gift_card" &&
        row(
          button(
            "Ask the provider again",
            async () => {
              await api(`/payments/${id}/sync`, "POST");
              await reload();
            },
            "quiet",
            "This is the state at the provider right now",
          ),
        ),
    ),
    section("Refunds", refundTable(p.refunds.map((r) => ({ ...r, orderId: null })))),
    can("refunds:write") &&
      p.status === "succeeded" &&
      left > 0 &&
      form(
        [
          ["amount", `Refund (up to ${money(left)})`, { type: "money" }],
          ["reason", "Reason", { required: false }],
        ],
        "Refund",
        async (f) => {
          await api(`/payments/${id}/refunds`, "POST", { amount: f.amount, ...(f.reason && { reason: f.reason }) }, key);
          await reload();
        },
        "Refund started. It counts as done when the payment provider confirms it.",
      ),
    section("Messages from the provider", eventTable(p.events)),
    section(
      "History",
      table(
        "History",
        ["When", "Who", "What", "Details"],
        p.history.map((h) => [
          when(h.createdAt),
          h.actor,
          words(h.action.replaceAll(".", " ")),
          Object.keys(h.data).length ? JSON.stringify(h.data) : "",
        ]),
      ),
    ),
  ];
}

// ---- Refunds ----
const refunds = {
  title: "Refunds",
  permission: "payments:read",
  async render(id, query) {
    if (id) return payoutPage(id);
    const list = await api(`/refunds?${listQuery(query)}`);
    return [
      filters("refunds", [["status", "Status", { options: [any, "pending", "succeeded", "failed"], value: query.get("status") ?? "" }]]),
      refundTable(list),
      pager("refunds", query, list.length),
    ];
  },
};
async function payoutPage(id) {
  const r = (await api("/refunds?status=pending&limit=100")).find((x) => x.id === id);
  if (!r?.needsPayout) return [el("p", {}, link("refunds", "All refunds")), panel("This refund does not wait for a payout any more.")];
  return [
    el("p", {}, link("refunds", "All refunds")),
    el("h2", {}, `Pay out ${money(r.amount)}`),
    panel(
      `${words(r.provider)} cannot send money back by itself. Send ${money(r.amount)} to the customer from your bank or the provider's portal first, and then confirm it here. Nothing is sent from this page.`,
      facts([
        ["Order", orderLink(r)],
        ["Reason", r.reason],
        ["Asked for by", r.actor],
      ]),
    ),
    form(
      [
        ["bankReference", "Reference of your transfer", { hint: "Each reference works once" }],
        ["note", "Note", { required: false, wide: true }],
      ],
      "I have sent the money",
      async (f) => {
        await api(`/refunds/${id}/payout`, "POST", {
          status: "succeeded",
          bankReference: f.bankReference,
          ...(f.note && { note: f.note }),
        });
        location.hash = "refunds";
      },
    ),
    details(
      "The money could not be sent",
      form([["note", "Why", { wide: true }]], "Mark the refund as failed", async (f) => {
        await api(`/refunds/${id}/payout`, "POST", { status: "failed", note: f.note });
        location.hash = "refunds";
      }),
    ),
  ];
}

// ---- Bank transfers ----
const transfers = {
  title: "Bank transfers",
  permission: "payments:read",
  async render(id, query) {
    if (id) return transferPage(decodeURIComponent(id));
    const list = await api(`/transfers?${listQuery(query, { direction: "in" })}`);
    return [
      el("p", {}, "Compare this list with your bank account. An order is created only after you confirm that its money has arrived."),
      filters("transfers", [
        ["search", "Reference or email", { value: query.get("search") ?? "" }],
        ["status", "Status", { options: [any, "pending", "succeeded", "failed", "cancelled"], value: query.get("status") ?? "" }],
      ]),
      table(
        "Bank transfers",
        ["Reference", "Started", "Email", num("Amount"), "Status", "Reserved until", "Bank reference", "Order"],
        list.map((t) => [
          t.status !== "succeeded" && can("payments:write") ? link(`transfers/${encodeURIComponent(t.ref)}`, t.ref) : t.ref,
          when(t.createdAt),
          t.email ?? "",
          num(money(t.amount)),
          state(t.status),
          t.status === "pending" ? when(t.reservedUntil) : "",
          t.bankReference ?? "",
          orderLink(t),
        ]),
        query.size ? "No transfer matches." : "No bank transfers yet. Owners can set up the account in Settings.",
      ),
      pager("transfers", query, list.length),
    ];
  },
};
async function transferPage(ref) {
  const t = (await api(`/transfers?${new URLSearchParams({ direction: "in", search: ref })}`)).find((x) => x.ref === ref);
  const back = el("p", {}, link("transfers", "All bank transfers"));
  if (!t) return [back, panel("There is no transfer with this reference.")];
  if (t.status === "succeeded") return [back, panel("This transfer was confirmed.", " ", orderLink(t))];
  const waits = t.status === "pending";
  const path = `/transfers/${encodeURIComponent(ref)}`;
  return [
    back,
    el("h2", {}, `Transfer ${ref}`),
    panel(
      facts([
        ["Expected", money(t.amount)],
        ["From", t.email],
        ["Started", when(t.createdAt)],
        waits ? ["Goods reserved until", when(t.reservedUntil)] : ["Status", state(t.status)],
      ]),
      !waits &&
        el(
          "p",
          {},
          "The goods are not reserved any more. If the money has arrived after all, confirm it here. The order is created if everything is still in stock. Otherwise a refund appears under Refunds, for you to send.",
        ),
    ),
    form(
      [
        ["amount", "Amount on your bank statement", { type: "money", hint: "Must be exactly the expected amount" }],
        ["bankReference", "Bank's transaction number", { hint: "Each number works once" }],
        ["note", "Note", { required: false, wide: true }],
      ],
      "The money has arrived",
      async (f) => {
        await api(`${path}/confirm`, "POST", { amount: f.amount, bankReference: f.bankReference, ...(f.note && { note: f.note }) });
        location.hash = "transfers";
      },
    ),
    waits &&
      details(
        "The money did not arrive",
        form([["note", "Reason, shown to the customer", { wide: true }]], "Reject the transfer", async (f) => {
          await api(`${path}/reject`, "POST", f);
          location.hash = "transfers";
        }),
      ),
  ];
}

// ---- Reconciliation ----
const issueTable = (issues) =>
  table(
    "Differences",
    ["Found", "What", "Payment", "Ours", "Theirs", "Status", ""],
    issues.map((i) => [
      when(i.createdAt),
      i.message,
      i.paymentId ? link(`payments/${i.paymentId}`, i.providerRef ?? "open") : (i.providerRef ?? ""),
      i.ours ? JSON.stringify(i.ours) : "",
      i.theirs ? JSON.stringify(i.theirs) : "",
      [state(i.status), i.note && el("small", {}, ` ${i.note}`)],
      i.status === "open" &&
        can("payments:write") &&
        details(
          "Close",
          form([["note", "How it was solved", { wide: true }]], "Close the difference", async (f) => {
            await api(`/reconciliation-issues/${i.id}/resolve`, "POST", f);
            await reload();
          }),
        ),
    ]),
    "No differences.",
  );
const reconciliation = {
  title: "Reconciliation",
  permission: "payments:read",
  async render(id, query) {
    if (id) {
      const run = await api(`/reconciliations/${id}`);
      return [
        el("p", {}, link("reconciliation", "All comparisons")),
        el("h2", {}, `${words(run.provider)}, ${when(run.from)} to ${when(run.to)}`),
        panel(
          facts([
            ["Status", state(run.status)],
            ["Payments compared", run.paymentsChecked],
            ["Refunds compared", run.refundsChecked],
            ["Repaired by itself", run.recovered],
            ["Needs a decision", run.open],
            ["Problem", run.error],
            ["Started by", run.startedBy],
          ]),
        ),
        issueTable(run.issues),
      ];
    }
    const [runs, open] = await Promise.all([
      api(`/reconciliations?${listQuery(query)}`),
      api("/reconciliation-issues?status=open&limit=100"),
    ]);
    return [
      el("p", {}, "Compares every payment and refund with the provider's own books. This also runs by itself once a day."),
      section("Needs a decision", issueTable(open)),
      can("payments:write") &&
        form(
          [
            ["provider", "Provider", { options: me.paymentProviders.map((p) => [p, words(p)]) }],
            ["from", "From", { type: "date", value: daysAgo(7) }],
            ["to", "Until the end of", { type: "date", value: today() }],
          ],
          "Compare now",
          async (f) => {
            const run = await api("/reconciliations", "POST", {
              provider: f.provider,
              from: new Date(`${f.from}T00:00:00`).toISOString(),
              to: new Date(Math.min(Date.now(), new Date(`${f.to}T23:59:59.999`).getTime())).toISOString(),
            });
            location.hash = `reconciliation/${run.id}`;
          },
        ),
      section(
        "Earlier comparisons",
        table(
          "Comparisons",
          ["Started", "Provider", "Period", num("Payments"), num("Refunds"), num("Repaired"), num("Open"), "Status"],
          runs.map((r) => [
            link(`reconciliation/${r.id}`, when(r.startedAt)),
            words(r.provider),
            `${when(r.from)} to ${when(r.to)}`,
            num(r.paymentsChecked),
            num(r.refundsChecked),
            num(r.recovered),
            num(r.open),
            state(r.status),
          ]),
        ),
      ),
      pager("reconciliation", query, runs.length),
    ];
  },
};

// ---- Gift cards ----
const giftCards = {
  title: "Gift cards",
  permission: "gift_cards:read",
  async render(id, query) {
    if (id) return giftCardPage(id);
    const list = await api(`/gift-cards?${listQuery(query)}`);
    return [
      can("gift_cards:write") &&
        details(
          "New gift cards",
          form(
            [
              ["amount", "Value of each card", { type: "money" }],
              ["quantity", "How many", { type: "number", min: 1, value: 1 }],
              ["active", "Can be used at once", { type: "checkbox", value: true }],
              ["expiresAt", "Expires", { type: "datetime-local", required: false, hint: "Empty: the store's default" }],
              ["recipientEmail", "Send the code to", { type: "email", required: false }],
              ["recipientName", "Recipient's name", { required: false }],
              ["message", "Message", { required: false, wide: true }],
              ["note", "Internal note", { required: false, wide: true }],
            ],
            "Create gift cards",
            async (f) => {
              const body = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== "" && v !== null));
              const cards = await api("/gift-cards", "POST", body);
              await reload();
              view.prepend(
                secretPanel(
                  "Copy the codes now. They are shown only once, and nobody can look them up later:",
                  ...cards.map((c) => c.code),
                ),
              );
            },
          ),
        ),
      filters("gift-cards", [
        ["search", "Last 4 characters or email", { value: query.get("search") ?? "" }],
        ["status", "Status", { options: [any, "active", "inactive", "disabled", "cancelled"], value: query.get("status") ?? "" }],
      ]),
      table(
        "Gift cards",
        ["Ends in", "Created", num("Value"), num("Balance"), "Status", "Expires", "For", "From"],
        list.map((g) => [
          link(`gift-cards/${g.id}`, g.hint),
          when(g.createdAt),
          num(money(g.initialAmount)),
          num(money(g.balance)),
          state(g.status === "active" && g.expired ? "expired" : g.status),
          g.expiresAt ? when(g.expiresAt) : "never",
          g.recipientEmail ?? g.customerEmail ?? "",
          g.source === "order" && g.orderId ? link(`orders/${g.orderId}`, "an order") : g.source,
        ]),
        query.size ? "No gift card matches." : undefined,
      ),
      pager("gift-cards", query, list.length),
    ];
  },
};
async function giftCardPage(id) {
  const g = await api(`/gift-cards/${id}`);
  const key = once();
  const set = (body) => async () => {
    await api(`/gift-cards/${id}`, "PATCH", body);
    await reload();
  };
  const usable = g.status !== "cancelled";
  return [
    el("p", {}, link("gift-cards", "All gift cards")),
    el("h2", {}, `Gift card ending in ${g.hint}`),
    columns(
      panel(
        facts([
          ["Balance", el("strong", {}, money(g.balance))],
          ["First value", money(g.initialAmount)],
          ["Status", state(g.status === "active" && g.expired ? "expired" : g.status)],
          ["Expires", g.expiresAt ? when(g.expiresAt) : "never"],
        ]),
      ),
      panel(
        facts([
          ["For", [g.recipientName, g.recipientEmail].filter(Boolean).join(", ")],
          ["Saved by", g.customerEmail && link(`customers/${g.customerId}`, g.customerEmail)],
          ["Message", g.message],
          ["Created by", g.createdBy],
          ["Created", when(g.createdAt)],
          ["From order", g.orderId && link(`orders/${g.orderId}`, "Open the order")],
          ["Note", g.note],
        ]),
      ),
    ),
    can("gift_cards:write") &&
      usable &&
      row(
        g.status === "active"
          ? button("Turn off for now", set({ status: "disabled" }))
          : button(g.status === "inactive" ? "Activate" : "Turn on again", set({ status: "active" })),
        button(
          "Replace the code",
          ask("The old code stops working at once. Create a new one?", async () => {
            const { code } = await api(`/gift-cards/${id}/replace-code`, "POST");
            await reload();
            view.prepend(secretPanel("New code, shown only once:", code));
          }),
        ),
        button(
          "Cancel for good",
          ask(`The balance of ${money(g.balance)} is lost and this cannot be undone. Cancel the card?`, set({ status: "cancelled" })),
          "danger",
        ),
      ),
    section(
      "Every movement",
      table(
        "Movements",
        ["When", "What", num("Amount"), num("Balance after"), "Order", "By", "Note"],
        g.entries.map((e) => [
          when(e.createdAt),
          words(e.kind),
          num(money(e.amount)),
          num(money(e.balanceAfter)),
          orderLink(e),
          e.actor,
          e.note ?? "",
        ]),
      ),
    ),
    can("gift_cards:write") &&
      usable &&
      columns(
        section(
          "Correct the balance",
          form(
            [
              ["delta", "Add, or take away with a minus", { type: "money", min: "-10000000" }],
              ["note", "Reason", { wide: true }],
            ],
            "Correct balance",
            async (f) => {
              await api(`/gift-cards/${id}/adjust`, "POST", f, key);
              await reload();
            },
            "Balance corrected",
          ),
        ),
        section(
          "Change the expiry date",
          form(
            [["expiresAt", "Expires", { type: "datetime-local", required: false, value: g.expiresAt, hint: "Empty: never" }]],
            "Save date",
            async (f) => {
              await api(`/gift-cards/${id}`, "PATCH", { expiresAt: f.expiresAt });
              await reload();
            },
            "Date saved",
          ),
        ),
      ),
  ];
}

// ---- Reports ----
const SHOWN = 200;
const reports = {
  title: "Reports",
  permission: "analytics:read",
  async render(_id, query) {
    const list = await api("/reports");
    const name = query.get("report") ?? "sales";
    const range = { from: query.get("from") ?? daysAgo(29), to: query.get("to") ?? today() };
    const { dated, filtered } = list.find((r) => r.name === name) ?? {};
    const chosen = filtered ? [...query].filter(([k, v]) => (k === "product" || k === "category") && v) : [];
    const q = new URLSearchParams([...Object.entries(dated ? range : {}), ...chosen]);
    const data = await api(`/reports/${encodeURIComponent(name)}?${q}`);
    const cell = (c, v) => (c.kind && typeof v === "number" ? num(money(v)) : typeof v === "number" ? num(v) : v);
    return [
      filters("reports", [
        ["report", "Report", { options: list.map((r) => [r.name, r.title]), value: name }],
        ["from", "From", { type: "date", value: range.from }],
        ["to", "To", { type: "date", value: range.to }],
        ...(filtered
          ? [
              ["category", "Category", { value: query.get("category") }],
              ["product", "Product", { value: query.get("product"), hint: "The last part of its address, such as classic-tee" }],
            ]
          : []),
      ]),
      el("h2", {}, data.title),
      data.complete === false && panel("This report was cut off at 50,000 rows. Choose a shorter period."),
      row(
        button("Download as CSV", async () => {
          q.set("format", "csv");
          saveAs(await file(`/reports/${encodeURIComponent(name)}?${q}`), `${name}${dated ? `-${range.from}-${range.to}` : ""}.csv`);
        }),
      ),
      table(
        data.title,
        data.columns.map((c) => (data.rows.some((r) => typeof r[c.key] === "number") ? num(c.label) : c.label)),
        data.rows.slice(0, SHOWN).map((r) => data.columns.map((c) => cell(c, r[c.key]))),
        dated ? "Nothing in this period." : undefined,
      ),
      data.rows.length > SHOWN && el("p", {}, `The first ${SHOWN} of ${data.rows.length} rows. The CSV file has all of them.`),
    ];
  },
};

export const moneyPages = { payments, refunds, transfers, reconciliation, "gift-cards": giftCards, reports };
