// Settings, staff and roles, plugins, webhooks, API keys, the activity log and the own account.
import {
  api,
  ask,
  button,
  cur,
  details,
  el,
  facts,
  filters,
  form,
  listQuery,
  loadMe,
  me,
  money,
  num,
  pager,
  panel,
  reload,
  row,
  secretPanel,
  section,
  session,
  setToken,
  state,
  table,
  view,
  when,
  words,
} from "./ui.js";

const list = (value) =>
  value
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
const call = (path, method, body, done) =>
  button(done, async () => {
    await api(path, method, body);
    await reload();
  });

// ---- Settings ----
const settings = {
  title: "Settings",
  permission: "settings:write",
  async render() {
    const s = await api("/settings");
    const t = s.store;
    const bank = t.bankTransfer;
    const cash = t.cashOnDelivery;
    const save = async (body) => {
      await api("/settings", "PATCH", body);
      await loadMe();
      await reload();
    };
    return [
      section(
        "Store",
        form(
          [
            ["name", "Store name", { value: t.name }],
            [
              "storefrontUrl",
              "Address of the shop",
              { type: "url", value: t.storefrontUrl, required: false, hint: "Links in emails go here" },
            ],
            ["timezone", "Timezone", { value: t.timezone }],
            ["lowStockThreshold", "Low stock at", { type: "number", value: t.lowStockThreshold }],
            ["returnWindowDays", "Returns possible for (days)", { type: "number", value: t.returnWindowDays }],
            [
              "giftCardValidDays",
              "Gift cards are valid for (days)",
              { type: "number", min: 30, value: t.giftCardValidDays, required: false, hint: "Empty: for ever" },
            ],
            ["reviewsNeedApproval", "Read reviews before they appear", { type: "checkbox", value: t.reviewsNeedApproval }],
            [
              "invoiceDetails",
              "Address and tax number on invoices",
              { type: "textarea", value: t.invoiceDetails, required: false, wide: true },
            ],
          ],
          "Save settings",
          ({ storefrontUrl, ...f }) => save({ ...f, ...(storefrontUrl && { storefrontUrl }) }),
          "Settings saved",
        ),
      ),
      section(
        "Messages to you",
        form(
          [
            [
              "alertEmail",
              "Email address",
              {
                type: "email",
                value: t.alertEmail,
                required: false,
                hint: "For failed refunds, disputes, returns and differences in payments. Without an address, every owner gets them.",
              },
            ],
            ["lowStockAlerts", "Also write when something is low in stock", { type: "checkbox", value: t.lowStockAlerts }],
          ],
          "Save messages",
          (f) => save({ ...f, alertEmail: f.alertEmail || null }),
          "Saved",
        ),
      ),
      section(
        "Bank transfer",
        panel(
          bank
            ? `Customers can pay to ${bank.accountTitle}, ${bank.bankName}, ${bank.iban}. Goods are reserved for ${bank.holdHours} hours.`
            : "Customers cannot pay by bank transfer yet.",
        ),
        form(
          [
            ["bankName", "Bank", { value: bank?.bankName }],
            ["accountTitle", "Account title", { value: bank?.accountTitle }],
            ["iban", "IBAN or account number", { value: bank?.iban }],
            ["holdHours", "Reserve the goods for (hours)", { type: "number", min: 1, value: bank?.holdHours ?? 48 }],
            ["instructions", "Note for the customer", { value: bank?.instructions, required: false, wide: true }],
          ],
          bank ? "Change bank details" : "Accept bank transfers",
          ({ instructions, ...f }) => save({ bankTransfer: { ...f, ...(instructions && { instructions }) } }),
          "Bank details saved. The address for messages gets an email about every change.",
        ),
        bank &&
          row(
            button(
              "Stop accepting bank transfers",
              ask("Payments that are already on their way can still be confirmed. Stop?", () => save({ bankTransfer: null })),
              "danger",
              "Customers can no longer choose bank transfer",
            ),
          ),
      ),
      section(
        "Cash on delivery",
        panel(
          cash
            ? `Customers can pay in cash when the parcel arrives${cash.maxAmount ? `, up to ${money(cash.maxAmount)}` : ""}${cash.countries ? `, in ${cash.countries.join(", ")}` : ""}. One person can have ${cash.maxOpenOrders} unpaid orders at a time.`
            : "Customers cannot pay in cash when the parcel arrives yet.",
        ),
        form(
          [
            ["maxAmount", "The most a courier may collect for one order", { type: "money", value: cash?.maxAmount, required: false }],
            [
              "countries",
              "Only in these countries, such as PK (empty means everywhere)",
              { value: cash?.countries?.join(", "), required: false },
            ],
            ["maxOpenOrders", "Unpaid orders per person", { type: "number", min: 1, value: cash?.maxOpenOrders ?? 3 }],
          ],
          cash ? "Change cash on delivery" : "Accept cash on delivery",
          ({ maxAmount, countries, maxOpenOrders }) =>
            save({
              cashOnDelivery: {
                maxOpenOrders,
                ...(maxAmount && { maxAmount }),
                ...(countries.trim() && {
                  countries: countries
                    .toUpperCase()
                    .split(/[\s,]+/)
                    .filter(Boolean),
                }),
              },
            }),
          "Cash on delivery saved",
        ),
        cash &&
          row(
            button(
              "Stop accepting cash on delivery",
              ask("Orders that are already on their way can still be paid in cash. Stop?", () => save({ cashOnDelivery: null })),
              "danger",
              "Customers can no longer choose cash on delivery",
            ),
          ),
      ),
      section(
        "Other payment methods",
        panel(
          facts([["Customers can choose", s.paymentProviders.map(words).join(", ") || "nothing yet"]]),
          el(
            "p",
            {},
            "Card and wallet providers are added in the server's configuration, because their secret keys must never pass through a browser.",
          ),
        ),
        form(
          [
            [
              "paymentReturnUrl",
              "Page a payment provider sends the customer back to",
              { type: "url", value: t.paymentReturnUrl, required: false, wide: true },
            ],
          ],
          "Save page",
          (f) => save({ paymentReturnUrl: f.paymentReturnUrl || null }),
          "Saved",
        ),
      ),
      ...shipping(s),
      ...taxes(s),
    ];
  },
};
const shipping = (s) => [
  el("h2", {}, "Shipping zones"),
  table(
    "Shipping zones",
    ["Zone", "Countries", "Only regions", "Used when no other fits", ""],
    s.shippingZones.map((z) => [
      z.name,
      z.countries.map((c) => (c === "*" ? "all" : c)).join(", "),
      z.regions.join(", "),
      z.fallback ? "yes" : "no",
      call(`/shipping-zones/${z.id}`, "DELETE", undefined, "Delete"),
    ]),
    "No zones yet. They are also made by themselves when you add a method for a country.",
  ),
  details(
    "New zone",
    form(
      [
        ["name", "Name"],
        ["countries", "Country codes, separated by commas", { hint: "For example PK, AE, SA" }],
        ["regions", "Only these regions", { required: false }],
        ["fallback", "Use it only when no other zone fits", { type: "checkbox" }],
      ],
      "Add zone",
      async (f) => {
        await api("/shipping-zones", "POST", { ...f, countries: list(f.countries.toUpperCase()), regions: list(f.regions) });
        await reload();
      },
      "Zone added",
    ),
  ),
  el("h2", {}, "Shipping methods"),
  table(
    "Shipping methods",
    ["Name", "Zone", num("Price"), num("Per kg"), "Limit", num("Free from"), ""],
    s.shippingMethods.map((m) => [
      m.name,
      m.zone,
      num(money(m.price)),
      num(money(m.pricePerKg)),
      m.maxWeightGrams ? `${m.maxWeightGrams / 1000} kg` : "none",
      num(m.freeOver === null ? "" : money(m.freeOver)),
      row(
        call(`/shipping-methods/${m.id}`, "PATCH", { active: !m.active }, m.active ? "Turn off" : "Turn on"),
        button(
          "Delete",
          ask(`Delete ${m.name}? Past orders keep its name.`, async () => {
            await api(`/shipping-methods/${m.id}`, "DELETE");
            await reload();
          }),
          "danger",
        ),
      ),
    ]),
  ),
  form(
    [
      ["name", "Name"],
      ["zoneId", "Zone", { options: [["", "no zone, only one country"], ...s.shippingZones.map((z) => [z.id, z.name])], required: false }],
      ["country", "Country code, or *", { value: "*", required: false }],
      ["price", "Price", { type: "money" }],
      ["pricePerKg", "Extra per kg", { type: "money", value: 0 }],
      ["maxWeightGrams", "Up to (grams)", { type: "number", min: 1, required: false }],
      ["freeOver", "Free from", { type: "money", required: false }],
    ],
    "Add shipping method",
    async ({ zoneId, country, ...f }) => {
      await api("/shipping-methods", "POST", { ...f, ...(zoneId ? { zoneId } : { country }) });
      await reload();
    },
    "Shipping method added",
  ),
];
const taxes = (s) => [
  el("h2", {}, "Tax rates"),
  panel(
    s.store.taxInclusive ? "Your prices already contain tax." : "Tax is added to your prices.",
    " Ask a tax adviser which rates apply to you.",
  ),
  table(
    "Tax rates",
    ["Country", "Region", "Class", "Name", num("Rate"), "Also on shipping", ""],
    s.taxRates.map((t) => [
      t.country,
      t.region,
      t.taxClass,
      t.name,
      num(`${t.rateBps / 100}%`),
      t.appliesToShipping ? "yes" : "no",
      button(
        "Delete",
        async () => {
          await api(`/tax-rates?${new URLSearchParams({ country: t.country, region: t.region, taxClass: t.taxClass })}`, "DELETE");
          await reload();
        },
        "danger",
      ),
    ]),
    "No tax is charged.",
  ),
  form(
    [
      ["country", "Country code"],
      ["region", "Only this region", { required: false }],
      ["taxClass", "Class", { value: "standard" }],
      ["name", "Name on invoices", { value: "Tax" }],
      ["rate", "Percent", { type: "number", step: "0.01" }],
      ["appliesToShipping", "Also on shipping", { type: "checkbox" }],
    ],
    "Save tax rate",
    async ({ rate, ...f }) => {
      await api("/tax-rates", "PUT", { ...f, country: f.country.toUpperCase(), rateBps: Math.round(rate * 100) });
      await reload();
    },
    "Tax rate saved",
  ),
];

// ---- Staff and roles ----
const staff = {
  title: "Staff",
  permission: "staff:write",
  async render() {
    const [people, { roles, permissions }] = await Promise.all([api("/staff"), api("/roles")]);
    const names = roles.map((r) => r.name);
    const own = permissions.filter((p) => me.permissions.includes(p));
    return [
      form(
        [
          ["email", "Email", { type: "email" }],
          ["password", "First password (12+ characters)", { type: "password" }],
          ["role", "Role", { options: names, value: "support" }],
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
        ["Email", "Role", "Two-step sign-in", "Added", "", ""],
        people.map((p) => [
          p.email,
          el(
            "select",
            {
              "aria-label": `Role of ${p.email}`,
              onchange: async (e) => {
                const change = button(
                  "",
                  async () => {
                    await api(`/staff/${p.id}`, "PATCH", { role: e.target.value });
                    await reload();
                  },
                  "quiet",
                  "Role changed. They have been signed out.",
                );
                change.click();
              },
            },
            names.map((r) => el("option", { selected: r === p.role }, r)),
          ),
          p.mfa ? "on" : "off",
          when(p.createdAt),
          p.mfa &&
            p.email !== me.email &&
            button(
              "Phone is lost",
              ask(`Switch off two-step sign-in for ${p.email}? First make sure that it is really them who asks.`, async () => {
                await api(`/staff/${p.id}/mfa/reset`, "POST", {});
                await reload();
              }),
            ),
          button(
            "Remove",
            ask(`Remove ${p.email}?`, async () => {
              await api(`/staff/${p.id}`, "DELETE");
              await reload();
            }),
            "danger",
          ),
        ]),
      ),
      el("h2", {}, "Roles"),
      el("p", {}, "Nobody can give away a right that they do not have themselves."),
      table(
        "Roles",
        ["Role", num("People"), "May", ""],
        roles.map((r) => [
          r.name,
          num(people.filter((p) => p.role === r.name).length),
          r.name === "owner" ? "everything" : r.permissions.join(", "),
          !r.builtIn &&
            button(
              "Delete",
              ask(`Delete the role ${r.name}?`, async () => {
                await api(`/roles/${r.name}`, "DELETE");
                await reload();
              }),
              "danger",
            ),
        ]),
      ),
      details(
        "New role, or change one of your own",
        form(
          [
            ["name", "Name, for example warehouse"],
            ["permissions", "May", { type: "checks", options: own }],
          ],
          "Save role",
          async (f) => {
            await api(`/roles/${encodeURIComponent(f.name)}`, "PUT", { permissions: f.permissions });
            await reload();
          },
          "Role saved",
        ),
      ),
    ];
  },
};

// ---- Plugins ----
const plugins = {
  title: "Plugins",
  permission: "plugins:write",
  async render() {
    const installed = await api("/plugins");
    return [
      el("p", {}, "Plugins are installed in the server's configuration. Here you switch them on or off for this store only."),
      table(
        "Plugins",
        ["Plugin", "What it does", "May", "Adds", "On", ""],
        installed.map((p) => [
          `${p.name} ${p.version}`,
          p.description,
          p.permissions.join(", "),
          p.provides.join(", "),
          p.enabled ? "yes" : "no",
          p.enabled
            ? button(
                "Turn off",
                ask(`Turn ${p.name} off for this store? Payments that were already started are still finished.`, async () => {
                  await api(`/plugins/${encodeURIComponent(p.name)}`, "PATCH", { enabled: false });
                  await reload();
                }),
                "danger",
              )
            : call(`/plugins/${encodeURIComponent(p.name)}`, "PATCH", { enabled: true }, "Turn on"),
        ]),
        "No plugins are installed.",
      ),
    ];
  },
};

// ---- Webhooks ----
const webhooks = {
  title: "Webhooks",
  permission: "webhooks:write",
  async render(_id, query) {
    const [{ endpoints, eventTypes, version }, deliveries] = await Promise.all([
      api("/webhooks"),
      api(`/webhook-deliveries?${listQuery(query)}`),
    ]);
    return [
      form(
        [
          ["url", "Address that receives the events", { type: "url", wide: true, placeholder: "https://example.com/webhooks" }],
          ["events", "Events", { type: "checks", options: eventTypes }],
        ],
        "Add webhook",
        async (f) => {
          const hook = await api("/webhooks", "POST", f);
          await reload();
          view.prepend(secretPanel("Signing secret. It is shown only once:", hook.secret));
        },
      ),
      endpoints.map((w) =>
        panel(
          facts([
            ["Address", w.url],
            ["Events", w.events.join(", ")],
            ["Active", w.active ? "yes" : w.failures >= 10 ? "no, turned off after 10 events in a row could not be delivered" : "no"],
            ["Lost in a row", w.failures || null],
            ["Old secret valid until", w.previousSecretValidUntil && when(w.previousSecretValidUntil)],
          ]),
          row(
            call(`/webhooks/${w.id}`, "PATCH", { active: !w.active }, w.active ? "Turn off" : "Turn on"),
            button(
              "Send a test",
              async () => {
                await api(`/webhooks/${w.id}/test`, "POST");
                await reload();
              },
              "quiet",
              "A test is on its way. Reload in a few seconds to see the answer.",
            ),
            button(
              "New secret",
              ask("For 24 hours every event is signed with the old and the new secret. Create a new one?", async () => {
                const r = await api(`/webhooks/${w.id}/rotate-secret`, "POST");
                await reload();
                view.prepend(
                  secretPanel(`New signing secret, shown only once. The old one works until ${when(r.previousValidUntil)}:`, r.secret),
                );
              }),
            ),
            button(
              "Delete",
              ask("Delete this webhook and its delivery history?", async () => {
                await api(`/webhooks/${w.id}`, "DELETE");
                await reload();
              }),
              "danger",
            ),
          ),
        ),
      ),
      endpoints.length === 0 && panel("No webhooks yet."),
      el("h2", {}, "Deliveries"),
      filters("webhooks", [
        ["status", "Status", { options: [["", "any"], "pending", "delivered", "failed"], value: query.get("status") ?? "" }],
      ]),
      table(
        "Webhook deliveries",
        ["Event", "Created", "Status", num("Attempts"), "Last result", ""],
        deliveries.map((d) => {
          const last = d.log.at(-1);
          return [
            d.type,
            when(d.createdAt),
            state(d.status),
            num(d.attempts),
            last ? (last.error ?? `HTTP ${last.status} in ${last.durationMs} ms`) : "waiting",
            d.status !== "pending" && call(`/webhook-deliveries/${d.id}/replay`, "POST", undefined, "Send again"),
          ];
        }),
        "Nothing sent yet.",
      ),
      pager("webhooks", query, deliveries.length),
      el("p", {}, `Event format ${version}. Events that cannot be delivered are tried again for about an hour.`),
    ];
  },
};

// ---- API keys ----
const keys = {
  title: "API keys",
  permission: "keys:write",
  async render() {
    const all = await api("/api-keys");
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
          ["expiresAt", "Ends", { type: "datetime-local", required: false, hint: "Empty: it works until you revoke it." }],
          [
            "permissions",
            "Rights of a secret key. None chosen: all that a server key can have",
            { type: "checks", options: me.permissions.filter((p) => p !== "staff:write" && p !== "keys:write") },
          ],
        ],
        "Create key",
        async (f) => {
          const { permissions, expiresAt, ...rest } = f;
          const k = await api("/api-keys", "POST", {
            ...rest,
            ...(expiresAt && { expiresAt }),
            ...(f.kind === "secret" && permissions.length && { permissions }),
          });
          await reload();
          view.prepend(secretPanel(`${k.name}: copy this key now, it is shown only once:`, k.key));
        },
      ),
      table(
        "API keys",
        ["Name", "Kind", "Last characters", "Rights", "Last used", "Ends", ""],
        all.map((k) => [
          k.name,
          k.kind,
          k.hint || "unknown",
          k.kind === "public" ? "shop" : (k.permissions?.join(", ") ?? "all"),
          when(k.lastUsedAt) || "never noticed",
          when(k.expiresAt) || "no end",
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
};

// ---- Emails ----
const emails = {
  title: "Emails",
  permission: "customers:read",
  async render(_id, query) {
    const list = await api(`/emails?${listQuery(query)}`);
    return [
      el("p", {}, "What was sent to whom. The text is not kept, because it can hold links that open an account."),
      filters("emails", [
        ["status", "Status", { options: [["", "any"], "queued", "sent", "failed"], value: query.get("status") ?? "" }],
        ["search", "To", { value: query.get("search") ?? "" }],
      ]),
      table(
        "Emails",
        ["Asked for", "To", "About", "Status", num("Attempts"), "Last problem"],
        list.map((e) => [when(e.createdAt), e.recipient, words(e.template), state(e.status), num(e.attempts), e.lastError]),
        "No emails.",
      ),
      pager("emails", query, list.length),
    ];
  },
};

// ---- Activity ----
const audit = {
  title: "Activity",
  permission: "audit:read",
  async render(_id, query) {
    const log = await api(`/audit?${listQuery(query)}`);
    return [
      filters("audit", [
        ["action", "Action starts with", { value: query.get("action") ?? "", placeholder: "refund." }],
        ["actor", "Who", { value: query.get("actor") ?? "" }],
        ["target", "On", { value: query.get("target") ?? "" }],
      ]),
      table(
        "Activity",
        ["When", "Who", "Action", "On", "Details"],
        log.map((l) => [when(l.createdAt), l.actor, l.action, l.target, Object.keys(l.data).length ? JSON.stringify(l.data) : ""]),
      ),
      pager("audit", query, log.length),
    ];
  },
};

// ---- My account ----
/** Recovery codes are shown once. Only their hashes are stored. */
function showCodes(codes) {
  const text = codes.join("\n");
  view.replaceChildren(
    el("h1", {}, "Your recovery codes"),
    panel(
      el("p", {}, "Each one works once, when your phone is gone. Keep them where you would keep a spare key. They are not shown again."),
      el(
        "ul",
        { className: "codes" },
        codes.map((code) => el("li", {}, el("code", {}, code))),
      ),
      el("p", { className: "row" }, [
        el("a", { href: URL.createObjectURL(new Blob([text], { type: "text/plain" })), download: "recovery-codes.txt" }, "Save as a file"),
        button("I have kept them", async () => {
          await loadMe();
          await reload();
        }),
      ]),
    ),
  );
}
async function setUpMfa() {
  const { secret, qr } = await api("/me/mfa/setup", "POST", {});
  view.replaceChildren(
    el("h1", {}, "Set up two-step sign-in"),
    panel(
      el(
        "p",
        {},
        "1. Scan this with an authenticator app on your phone, for example Google Authenticator, Microsoft Authenticator or Aegis.",
      ),
      el("img", { src: `data:image/svg+xml,${encodeURIComponent(qr)}`, alt: "QR code for the authenticator app", width: 220, height: 220 }),
      el("p", {}, "No camera? Type this key into the app: ", el("code", {}, secret.match(/.{4}/g).join(" "))),
      el("p", {}, "2. Type the six digits that the app shows."),
    ),
    form([["code", "Code", { autocomplete: "one-time-code" }]], "Switch on", async (f) =>
      showCodes((await api("/me/mfa/enable", "POST", f)).recoveryCodes),
    ),
    button("Cancel", reload, "quiet"),
  );
}
const twoSteps = () => {
  const { enabled, required, recoveryCodesLeft } = me.mfa;
  return panel(
    el("h2", {}, "Two-step sign-in"),
    enabled
      ? el("p", {}, `On. You have ${recoveryCodesLeft} recovery codes left.`)
      : el(
          "p",
          {},
          required
            ? "Your role can move money or hand out rights, so it needs a second step at sign-in. Set it up now to go on."
            : "Off. A code from your phone protects the account even when somebody knows your password.",
        ),
    el("p", { className: "row" }, [
      button(enabled ? "Use another phone" : "Set up", setUpMfa),
      enabled &&
        button("New recovery codes", async () => showCodes((await api("/me/mfa/recovery-codes", "POST", {})).recoveryCodes), "quiet"),
      enabled &&
        !required &&
        button(
          "Switch off",
          async () => {
            await api("/me/mfa/disable", "POST", {});
            setToken(null);
            await session.expired();
          },
          "quiet",
        ),
    ]),
  );
};
const account = {
  title: "My account",
  async render() {
    return [
      twoSteps(),
      panel(
        facts([
          ["Email", me.email],
          ["Role", me.role],
          ["Store", `${me.store.name} (${cur().toUpperCase()})`],
          ["You may", me.permissions.join(", ")],
        ]),
      ),
      form(
        [
          ["currentPassword", "Current password", { type: "password", autocomplete: "current-password" }],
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
        setToken(null);
        await session.expired();
      }),
    ];
  },
};

export const systemPages = { settings, staff, plugins, webhooks, keys, emails, audit, account };
