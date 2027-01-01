// Overview, orders, returns and customers.
import {
  api,
  ask,
  button,
  can,
  chart,
  columns,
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
  printable,
  reload,
  row,
  saveAs,
  section,
  state,
  table,
  text,
  when,
  words,
} from "./ui.js";

const address = (a) =>
  a?.name ? [a.name, a.line1, a.line2, a.city, a.region, a.postalCode, a.country, a.phone].filter(Boolean).join(", ") : null;

/** What is waiting for a person, as far as this member of staff may see it. */
async function todo() {
  const jobs = [
    ["payments:read", "/transfers?direction=in&status=pending&limit=100", "transfers", "bank transfers to check"],
    [
      "orders:read",
      "/orders?payment=pending&fulfillment=delivered&limit=100",
      "orders?payment=pending&fulfillment=delivered",
      "delivered orders whose cash has to come in",
    ],
    ["payments:read", "/refunds?status=pending&limit=100", "refunds?status=pending", "refunds to pay out by hand", (r) => r.needsPayout],
    ["payments:read", "/reconciliation-issues?status=open&limit=100", "reconciliation", "differences with a payment provider"],
    ["payments:read", "/payment-events?status=failed&limit=100", "payments?view=events", "messages from a payment provider that failed"],
    ["orders:read", "/returns?status=requested&limit=100", "returns?status=requested", "returns to decide"],
    ["orders:read", "/returns?status=received&limit=100", "returns?status=received", "returns to refund"],
    ["reviews:write", "/reviews?status=pending&limit=100", "reviews?status=pending", "reviews to read"],
  ].filter(([permission]) => can(permission));
  const found = await Promise.all(
    jobs.map(async ([, path, hash, label, matches = () => true]) => {
      const count = (await api(path)).filter(matches).length;
      return count && el("li", {}, link(hash, `${count === 100 ? "100 or more" : count} ${label}`));
    }),
  );
  const items = found.filter(Boolean);
  return panel(items.length ? el("ul", { className: "todo" }, items) : "Nothing is waiting for you.");
}

const overview = {
  title: "Overview",
  permission: "analytics:read",
  async render(_id, query) {
    const [a, waiting] = await Promise.all([api(`/analytics?${query}`), todo()]);
    const t = a.totals;
    const tile = (label, value, note) => el("div", {}, label, el("b", {}, value), note && el("small", {}, note));
    const c = a.conversion;
    return [
      section("Waiting for you", waiting),
      filters(
        "overview",
        [
          ["from", "From", { type: "date", value: a.range.from }],
          ["to", "To", { type: "date", value: a.range.to }],
        ],
        "Show period",
      ),
      el(
        "div",
        { className: "tiles" },
        tile("Gross revenue", money(t.gross)),
        tile("Refunded", money(t.refunded)),
        tile("Net revenue", money(t.net)),
        (t.due > 0 || t.uncollected > 0) &&
          tile("Cash still to collect", money(t.due), t.uncollected ? `${money(t.uncollected)} never came` : "part of net revenue"),
        tile("Orders", t.orders, t.cancelledOrders ? `${t.cancelledOrders} cancelled` : ""),
        tile("Average order", money(t.averageOrderValue)),
        tile("New customers", t.newCustomers),
        tile("Checkouts that became orders", c.percent === null ? "none yet" : `${c.percent}%`, `${c.completed} of ${c.started}`),
        tile(
          "Returning buyers",
          a.buyers.returningPercent === null ? "none yet" : `${a.buyers.returningPercent}%`,
          `${a.buyers.returning} of ${a.buyers.total}`,
        ),
      ),
      el("h2", {}, `Net revenue per day (${a.range.timezone})`),
      panel(
        chart(a.series),
        details(
          "Show as table",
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
      columns(
        section(
          "Best sellers",
          table(
            "Best sellers",
            ["Product", num("Units"), num("Revenue")],
            a.bestSellers.map((p) => [link(`products/${p.productId}`, p.title), num(p.units), num(money(p.revenue))]),
            "No sales in this period.",
          ),
        ),
        section(
          "Categories",
          table(
            "Categories",
            ["Category", num("Units"), num("Revenue")],
            a.categories.map((p) => [p.name || "none", num(p.units), num(money(p.revenue))]),
            "No sales in this period.",
          ),
        ),
        section(
          "How customers paid",
          table(
            "Payment methods",
            ["Method", num("Payments"), num("Amount")],
            a.paymentMethods.map((p) => [words(p.method), num(p.payments), num(money(p.amount))]),
            "No payments in this period.",
          ),
        ),
        section(
          "Order status",
          table(
            "Order status",
            ["Order", "Payment", "Fulfilment", num("Orders")],
            a.orderStatus.map((s) => [state(s.status), state(s.paymentStatus), state(s.fulfillmentStatus), num(s.count)]),
            "No orders in this period.",
          ),
        ),
        section(
          "Discounts used",
          table(
            "Discounts used",
            ["Discount", num("Orders"), num("Given")],
            a.coupons.map((d) => [d.label, num(d.orders), num(money(d.discount))]),
            "No discounts used in this period.",
          ),
        ),
        section(
          "Shipping, returns and refunds",
          panel(
            facts([
              ["Shipped", a.shipments.shipped],
              ["Delivered", a.shipments.delivered],
              ["Order to parcel", a.shipments.hoursToShip === null ? "not measured yet" : `${a.shipments.hoursToShip} hours on average`],
              [
                "Parcel to customer",
                a.shipments.hoursToDeliver === null ? "not measured yet" : `${a.shipments.hoursToDeliver} hours on average`,
              ],
              ["Returns", `${a.returns.requested} asked for, ${a.returns.refunded} refunded (${money(a.returns.amount)})`],
              ["Refunds", `${a.refunds.count} done, ${a.refunds.pending} pending, ${a.refunds.failed} failed`],
            ]),
          ),
        ),
        section(
          `Low stock (${a.lowStockThreshold} or fewer)`,
          table(
            "Low stock",
            ["Product", "SKU", num("Available")],
            a.lowStock.map((v) => [`${v.title}, ${v.variantTitle}`, v.sku, num(v.available)]),
            "Everything is well stocked.",
          ),
        ),
      ),
    ];
  },
};

const orders = {
  title: "Orders",
  permission: "orders:read",
  async render(id, query) {
    if (id) return orderPage(id);
    const list = await api(`/orders?${listQuery(query)}`);
    return [
      filters("orders", [
        ["search", "Number or email", { value: query.get("search") ?? "" }],
        [
          "status",
          "Status",
          { options: [["", "any"], "confirmed", "processing", "cancelling", "cancelled"], value: query.get("status") ?? "" },
        ],
        [
          "payment",
          "Payment",
          {
            options: [["", "any"], ["pending", "cash still due"], "paid", "partially_refunded", "refunded", ["cancelled", "never paid"]],
            value: query.get("payment") ?? "",
          },
        ],
        [
          "fulfillment",
          "Fulfilment",
          { options: [["", "any"], "unfulfilled", "shipped", "delivered"], value: query.get("fulfillment") ?? "" },
        ],
      ]),
      table(
        "Orders",
        ["Order", "Placed", "Email", num("Total"), "Payment", "Status", "Fulfilment"],
        list.map((o) => [
          link(`orders/${o.id}`, `#${o.number}`),
          when(o.createdAt),
          o.email,
          num(money(o.total)),
          payment(o),
          state(o.status),
          state(o.fulfillmentStatus),
        ]),
        query.size ? "No order matches." : undefined,
      ),
      pager("orders", query, list.length),
    ];
  },
};

/** "pending" and "cancelled" alone would leave open what is meant. */
const payment = (o) =>
  o.amountDue
    ? el("span", { className: "state wait" }, "cash due")
    : o.paymentStatus === "cancelled"
      ? el("span", { className: "state bad" }, "never paid")
      : state(o.paymentStatus);

const NEXT = {
  shipped: ["in_transit", "delivered", "returned"],
  in_transit: ["delivered", "returned"],
  delivered: ["returned"],
  returned: [],
};
const shown = (data) =>
  data.body ??
  Object.entries(data)
    .filter(([, v]) => v !== null && v !== undefined && v !== "" && typeof v !== "object")
    .map(([k, v]) => `${k} ${k === "amount" ? money(v) : v}`)
    .join(", ");

async function orderPage(id) {
  const [o, timeline, returns] = await Promise.all([api(`/orders/${id}`), api(`/orders/${id}/timeline`), api(`/returns?orderId=${id}`)]);
  const open = o.status !== "cancelled" && o.status !== "cancelling";
  const paid = o.payments.filter((p) => p.status === "succeeded");
  const left = paid.reduce((n, p) => n + p.amount, 0) - o.refunded - o.refundPending;
  const refused = o.amountDue > 0 && o.shipment?.status === "returned";
  const patch = (body) => async () => {
    await api(`/orders/${id}`, "PATCH", body);
    await reload();
  };
  const refundKey = once();
  const physical = o.items.filter((i) => i.requiresShipping);
  const extra = Object.entries(o.metadata);
  return [
    el("p", {}, link("orders", "All orders")),
    el("h2", {}, `Order #${o.number}`),
    columns(
      panel(
        facts([
          ["Placed", when(o.createdAt)],
          ["Email", o.customerId && can("customers:read") ? link(`customers/${o.customerId}`, o.email) : o.email],
          ["Status", state(o.status)],
          ["Payment", payment(o)],
          ["Fulfilment", state(o.fulfillmentStatus)],
          ["Ship to", o.requiresShipping ? (address(o.shippingAddress) ?? "removed with the account") : "nothing to ship"],
          ["Bill to", address(o.billingAddress) === address(o.shippingAddress) ? null : address(o.billingAddress)],
          ["Customer's note", o.note],
          ...extra,
        ]),
      ),
      panel(
        facts([
          ["Subtotal", money(o.subtotal)],
          ...o.discounts.map((d) => [d.label, d.freeShipping ? "free shipping" : money(-d.amount)]),
          [`Shipping${o.shippingLabel ? ` (${o.shippingLabel})` : ""}`, money(o.shipping)],
          ...(o.taxLines.length ? o.taxLines.map((l) => [l.name || "Tax", money(l.amount)]) : [["Tax", money(o.tax)]]),
          ["Total", el("strong", {}, money(o.total))],
          ["Cash to collect", o.amountDue ? el("strong", {}, money(o.amountDue)) : null],
          ["Refunded", o.refunded ? money(o.refunded) : null],
          ["Refund on its way", o.refundPending ? money(o.refundPending) : null],
        ]),
      ),
    ),
    table(
      "Items",
      ["Item", "SKU", num("Price"), num("Quantity"), num("Discount"), num("Tax")],
      o.items.map((i) => [
        [i.title, ...Object.entries(i.metadata).flatMap(([k, v]) => [el("br"), el("small", {}, `${k}: ${v}`)])],
        i.sku,
        num(money(i.unitPrice)),
        num(i.quantity),
        num(i.discount ? money(i.discount) : ""),
        num(i.tax ? money(i.tax) : ""),
      ]),
    ),
    table(
      "Payments",
      ["Paid with", num("Amount"), "Status", "Dispute", ""],
      o.payments.map((p) => [
        p.giftCardHint ? `Gift card ending in ${p.giftCardHint}` : words(p.provider),
        num(money(p.amount)),
        state(p.status),
        state(p.disputeStatus),
        can("payments:read") && link(`payments/${p.id}`, "Details"),
      ]),
      "This order cost nothing.",
    ),
    o.status === "cancelling" &&
      panel("The refund for this cancellation is still running. The order is cancelled and the stock returned once it is confirmed."),
    row(
      can("orders:fulfil") &&
        o.status === "confirmed" &&
        o.fulfillmentStatus === "unfulfilled" &&
        button("Start processing", patch({ status: "processing" })),
      button("Invoice", async () => printable(await text(`/orders/${id}/invoice`), `Invoice for order ${o.number}`)),
      can("orders:cancel") &&
        o.status !== "cancelled" &&
        (o.fulfillmentStatus === "unfulfilled" || refused) &&
        button(
          o.status === "cancelling" ? "Continue cancelling" : left > 0 ? "Cancel and refund" : "Cancel order",
          ask(`${left > 0 ? `Refund ${money(left)} and put` : "Put"} the items back in stock?`, patch({ status: "cancelled" })),
          "danger",
        ),
    ),
    o.amountDue > 0 &&
      open &&
      can("payments:write") && [
        el("h2", {}, "Cash on delivery"),
        refused
          ? panel("The parcel came back, so there is no cash to expect. Cancel the order to put the items back in stock.")
          : form(
              [
                ["amount", `Amount received (${money(o.amountDue)} is due)`, { type: "money" }],
                ["reference", "Courier's receipt or payout number", { required: false }],
              ],
              "Cash received",
              async (f) => {
                await api(`/orders/${id}/cash`, "POST", { amount: f.amount, ...(f.reference && { reference: f.reference }) });
                await reload();
              },
              "The order is paid",
            ),
      ],
    physical.length > 0 && el("h2", {}, "Shipment"),
    physical.length > 0 &&
      (o.shipment
        ? panel(
            el("p", {}, [words(o.shipment.status), o.shipment.carrier, o.shipment.trackingNumber].filter(Boolean).join(", ")),
            can("orders:fulfil") &&
              row(
                NEXT[o.shipment.status].map((status) =>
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
          : el("p", {}, "Nothing to ship.")),
    can("refunds:write") &&
      open &&
      left > 0 && [
        el("h2", {}, "Refund"),
        form(
          [
            ["amount", `Amount (up to ${money(left)})`, { type: "money" }],
            [
              "paymentId",
              "Back to",
              {
                options: [
                  ["", "the payment first, then gift cards"],
                  ...paid.map((p) => [p.id, p.giftCardHint ? `gift card ending in ${p.giftCardHint}` : words(p.provider)]),
                ],
              },
            ],
            ["reason", "Reason", { required: false }],
          ],
          "Refund",
          async (f) => {
            await api(
              `/orders/${id}/refunds`,
              "POST",
              { amount: f.amount, ...(f.paymentId && { paymentId: f.paymentId }), ...(f.reason && { reason: f.reason }) },
              refundKey,
            );
            await reload();
          },
          "Refund started. It counts as done when the payment provider confirms it.",
        ),
      ],
    (returns.length > 0 || (can("returns:write") && o.fulfillmentStatus !== "unfulfilled" && open)) && el("h2", {}, "Returns"),
    returns.length > 0 && returnTable(returns),
    can("returns:write") &&
      o.fulfillmentStatus !== "unfulfilled" &&
      open &&
      !o.amountDue &&
      details(
        "Register a return for the customer",
        form(
          [
            ...physical.map((i) => [i.id, `${i.title} (bought ${i.quantity})`, { type: "number", value: 0 }]),
            ["reason", "Reason", { wide: true }],
          ],
          "Register return",
          async (f) => {
            const items = physical.filter((i) => f[i.id] > 0).map((i) => ({ orderItemId: i.id, quantity: f[i.id] }));
            if (!items.length) throw new Error("Enter how many pieces come back");
            await api(`/orders/${id}/returns`, "POST", { items, reason: f.reason });
            await reload();
          },
          "Return registered",
        ),
      ),
    el("h2", {}, "History"),
    form([["body", "Note for your team", { wide: true }]], "Add note", async (f) => {
      await api(`/orders/${id}/notes`, "POST", f);
      await reload();
    }),
    table(
      "History",
      ["When", "Who", "What", "Details"],
      timeline.toReversed().map((e) => [when(e.at), e.actor, words(e.kind.replaceAll(".", " ")), shown(e.data)]),
    ),
  ];
}

const returnTable = (list) =>
  table(
    "Returns",
    ["Return", "Order", "Asked on", "Items", "Reason", "Status", num("Refund")],
    list.map((r) => [
      link(`returns/${r.id}`, `R${r.number}`),
      link(`orders/${r.orderId}`, `#${r.orderNumber}`),
      when(r.createdAt),
      r.items.map((i) => `${i.quantity} x ${i.title}`).join(", "),
      r.reason,
      state(r.status),
      num(r.refundAmount === null ? "" : money(r.refundAmount)),
    ]),
    "No returns.",
  );
const returns = {
  title: "Returns",
  permission: "orders:read",
  async render(id, query) {
    if (!id) {
      const list = await api(`/returns?${listQuery(query)}`);
      return [
        filters("returns", [
          [
            "status",
            "Status",
            {
              options: [["", "any"], "requested", "approved", "received", "refunded", "rejected", "cancelled"],
              value: query.get("status") ?? "",
            },
          ],
        ]),
        returnTable(list),
        pager("returns", query, list.length),
      ];
    }
    const r = await api(`/returns/${id}`);
    const send = (path) => async (body) => {
      await api(`/returns/${id}/${path}`, "POST", body);
      await reload();
    };
    return [
      el("p", {}, link("returns", "All returns")),
      el("h2", {}, `Return R${r.number}`),
      panel(
        facts([
          ["Order", link(`orders/${r.orderId}`, `#${r.orderNumber}`)],
          ["Customer", r.email],
          ["Asked on", when(r.createdAt)],
          ["Status", state(r.status)],
          ["Reason", r.reason],
          ["Your note", r.staffNote],
          ["Refund", r.refundAmount === null ? null : money(r.refundAmount)],
        ]),
      ),
      table(
        "Returned items",
        ["Item", "SKU", num("Pieces"), num("Price"), "Back in stock"],
        r.items.map((i) => [i.title, i.sku, num(i.quantity), num(money(i.unitPrice)), i.restocked ? "yes" : "no"]),
      ),
      can("returns:write") &&
        r.status === "requested" &&
        form(
          [
            [
              "decision",
              "Decision",
              {
                options: [
                  ["approved", "accept the return"],
                  ["rejected", "do not accept it"],
                ],
              },
            ],
            ["note", "Message to the customer", { required: false, wide: true }],
          ],
          "Save and tell the customer",
          ({ decision, note }) => send("decision")({ decision, ...(note && { note }) }),
          "Decision saved",
        ),
      can("returns:write") &&
        r.status === "approved" &&
        form(
          [
            [
              "restock",
              "Can be sold again",
              { type: "checks", options: r.items.map((i) => [i.orderItemId, `${i.quantity} x ${i.title}`]) },
            ],
            ["note", "Note", { required: false, wide: true }],
          ],
          "Mark as received",
          ({ restock, note }) => send("receive")({ restock, ...(note && { note }) }),
          "Received",
        ),
      can("refunds:write") &&
        r.status === "received" &&
        form(
          [
            [
              "amount",
              "Refund",
              {
                type: "money",
                value: r.suggestedRefund,
                hint: "What the items cost after discounts, with tax and without shipping. 0 closes the return without paying, for example when the money went back already",
              },
            ],
          ],
          "Refund",
          send("refund"),
          "Saved. The return closes as soon as the payment provider has confirmed the refund.",
        ),
    ];
  },
};

const customers = {
  title: "Customers",
  permission: "customers:read",
  async render(id, query) {
    if (id) return customerPage(id);
    const [list, carts] = await Promise.all([api(`/customers?${listQuery(query)}`), query.size ? [] : api("/carts/abandoned")]);
    return [
      filters("customers", [["search", "Name or email", { value: query.get("search") ?? "" }]], "Search"),
      table(
        "Customers",
        ["Name", "Email", "Email confirmed", "Joined", num("Orders"), "Access"],
        list.map((c) => [
          link(`customers/${c.id}`, c.name || c.email),
          c.email,
          c.emailVerified ? "yes" : "no",
          when(c.createdAt),
          num(c.orders),
          c.disabled ? state("disabled") : "",
        ]),
        query.size ? "No customer matches." : undefined,
      ),
      pager("customers", query, list.length),
      !query.size &&
        section(
          "Carts left for more than a day",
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
        ),
    ];
  },
};
async function customerPage(id) {
  const c = await api(`/customers/${id}`);
  const change = (body) => async () => {
    await api(`/customers/${id}`, "PATCH", body);
    await reload();
  };
  return [
    el("p", {}, link("customers", "All customers")),
    el("h2", {}, c.name || c.email),
    columns(
      panel(
        facts([
          ["Email", `${c.email}${c.emailVerified ? "" : " (not confirmed)"}`],
          ["Joined", when(c.createdAt)],
          ["Orders", c.orders],
          ["Spent, after refunds", money(c.totalSpent)],
          ["Pays tax", c.taxExempt ? "no, exempt" : "yes"],
          ["Access", c.disabled ? state("disabled") : state("active")],
          ...Object.entries(c.metadata),
        ]),
      ),
      panel(
        c.addresses.length
          ? el(
              "ul",
              {},
              c.addresses.map((a) => el("li", {}, address(a.address), a.isDefault && " (default)")),
            )
          : "No saved addresses.",
      ),
    ),
    table(
      "Latest orders",
      ["Order", "Placed", num("Total"), "Payment", "Status"],
      c.recentOrders.map((o) => [
        link(`orders/${o.id}`, `#${o.number}`),
        when(o.createdAt),
        num(money(o.total)),
        state(o.paymentStatus),
        state(o.status),
      ]),
      "No orders yet.",
    ),
    can("customers:write") &&
      row(
        button(
          c.disabled ? "Allow signing in again" : "Block and sign out",
          change({ disabled: !c.disabled }),
          c.disabled ? "quiet" : "danger",
        ),
        button(c.taxExempt ? "Charge tax again" : "Make tax exempt", change({ taxExempt: !c.taxExempt })),
        button("Export all data", async () => saveAs(await file(`/customers/${id}/export`), `customer-${id}.json`)),
        button(
          "Delete account",
          ask(`Delete the account of ${c.email} and remove personal data from past orders? This cannot be undone.`, async () => {
            await api(`/customers/${id}`, "DELETE");
            location.hash = "customers";
          }),
          "danger",
          "Account deleted",
        ),
      ),
  ];
}

export const sales = { overview, orders, returns, customers };
export const home = () => (me.permissions.includes("analytics:read") ? "overview" : "orders");
