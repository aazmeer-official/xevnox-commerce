// Products, collections, stock locations, reviews and discounts.
import {
  api,
  ask,
  button,
  can,
  columns,
  cur,
  details,
  el,
  facts,
  filters,
  form,
  link,
  listQuery,
  minor,
  money,
  num,
  pager,
  panel,
  reload,
  row,
  section,
  state,
  table,
  when,
  words,
} from "./ui.js";

const any = ["", "any"];
const KINDS = [
  ["physical", "a thing that is shipped"],
  ["digital", "a file to download"],
  ["gift_card", "a gift card"],
];
const slugOf = (title, fallback) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || `${fallback}-${Date.now()}`;
const lines = (o) =>
  Object.entries(o)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");
const pairs = (value) =>
  Object.fromEntries(
    value
      .split("\n")
      .map((l) => l.split(/:(.*)/s).map((x) => x?.trim()))
      .filter(([k, v]) => k && v),
  );
const words2list = (value) =>
  value
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

// ---- Products ----
const products = {
  title: "Products",
  permission: "catalog:read",
  async render(id, query) {
    if (id) return productPage(id);
    const { items, total } = await api(`/products?${listQuery(query)}`);
    return [
      can("catalog:write") &&
        details(
          "New product",
          form(
            [
              ["title", "Title"],
              ["kind", "What is it", { options: KINDS }],
              ["category", "Category", { required: false }],
              ["sku", "SKU"],
              ["price", `Price (${cur().toUpperCase()})`, { type: "money" }],
              ["stock", "Stock", { type: "number", value: 0 }],
            ],
            "Create product",
            async (f) => {
              const p = await api("/products", "POST", {
                title: f.title,
                slug: slugOf(f.title, "product"),
                kind: f.kind,
                category: f.category || null,
                status: "draft",
                variants: [{ sku: f.sku, title: "Default", price: f.price, stock: f.kind === "physical" ? f.stock : 0 }],
              });
              location.hash = `products/${p.id}`;
            },
          ),
        ),
      filters(
        "products",
        [
          ["search", "Title, tag, SKU or barcode", { value: query.get("search") ?? "" }],
          ["status", "Status", { options: [any, "draft", "active", "archived"], value: query.get("status") ?? "" }],
          [
            "kind",
            "Kind",
            { options: [any, ...KINDS.map(([k]) => k)].map((k) => (Array.isArray(k) ? k : [k, words(k)])), value: query.get("kind") ?? "" },
          ],
          ["category", "Category", { value: query.get("category") ?? "" }],
        ],
        "Search",
      ),
      el("p", {}, `${total} ${total === 1 ? "product" : "products"}`),
      table(
        "Products",
        ["Product", "Category", "Status", num("Variants"), num("From"), num("Available")],
        items.map((p) => {
          const v = p.variants.filter((x) => x.active);
          return [
            link(`products/${p.id}`, p.title),
            p.category ?? "",
            state(p.status),
            num(v.length),
            num(v.length ? money(Math.min(...v.map((x) => x.price))) : ""),
            num(p.kind === "physical" ? v.reduce((n, x) => n + x.available, 0) : "no limit"),
          ];
        }),
        query.size ? "No product matches." : undefined,
      ),
      pager("products", query, items.length),
    ];
  },
};

async function productPage(id) {
  const [p, locations] = await Promise.all([api(`/products/${id}`), api("/locations")]);
  const write = can("catalog:write");
  const save = (body) => api(`/products/${id}`, "PATCH", body);
  const setImages = async (images) => {
    await save({ images });
    await reload();
  };
  const yesNo = [
    ["true", "yes"],
    ["false", "no"],
  ];
  const variant = (v) => {
    const title = `${v.title}, ${v.sku}`;
    if (!write) return el("p", { className: "panel" }, `${title}, ${money(v.price)}, ${v.available} available`);
    return el(
      "section",
      { "aria-label": `Variant ${v.title}` },
      form(
        [
          ["title", "Title", { value: v.title }],
          ["sku", "SKU", { value: v.sku }],
          ["barcode", "Barcode", { value: v.barcode, required: false }],
          ["price", "Price", { type: "money", value: v.price }],
          ["compareAtPrice", "Old price", { type: "money", value: v.compareAtPrice, required: false }],
          p.kind === "physical" && ["weightGrams", "Weight (g)", { type: "number", value: v.weightGrams }],
          p.kind === "physical" && ["lengthMm", "Length (mm)", { type: "number", min: 1, value: v.lengthMm, required: false }],
          p.kind === "physical" && ["widthMm", "Width (mm)", { type: "number", min: 1, value: v.widthMm, required: false }],
          p.kind === "physical" && ["heightMm", "Height (mm)", { type: "number", min: 1, value: v.heightMm, required: false }],
          ["active", "On sale", { options: yesNo, value: String(v.active) }],
          p.kind === "physical" && [
            "delta",
            `Change stock (now ${v.onHand}, ${v.reserved} reserved)`,
            { type: "number", min: -1000000, value: 0 },
          ],
          p.kind === "physical" &&
            locations.length > 1 && [
              "locationId",
              "At",
              { options: [["", "the first location"], ...locations.map((l) => [l.id, l.name])] },
            ],
        ],
        "Save variant",
        async ({ delta, locationId, active, ...f }) => {
          await api(`/variants/${v.id}`, "PATCH", { ...f, barcode: f.barcode || null, active: active === "true" });
          if (delta) await api(`/inventory/${v.id}`, "POST", { delta, reason: "dashboard", ...(locationId && { locationId }) });
          await reload();
        },
        "Variant saved",
      ),
      p.kind === "digital" && filesOf(v),
      p.kind === "physical" && stockOf(v, locations),
    );
  };
  return [
    el("p", {}, link("products", "All products")),
    el("h2", {}, p.title),
    el(
      "p",
      {},
      `${words(p.kind)}, `,
      p.rating.count ? `rated ${p.rating.average} by ${p.rating.count}` : "no reviews yet",
      p.kind === "digital" && p.variants.some((v) => !v.files.length) && ". Add a file to every variant before you sell it.",
    ),
    write &&
      form(
        [
          ["title", "Title", { value: p.title }],
          ["slug", "Address name", { value: p.slug }],
          ["category", "Category", { value: p.category, required: false }],
          ["tags", "Tags, separated by commas", { value: p.tags.join(", "), required: false }],
          ["status", "Status", { options: ["draft", "active", "archived"], value: p.status }],
          ["taxClass", "Tax class", { value: p.taxClass }],
          ["featured", "Show on the front page", { type: "checkbox", value: p.featured }],
          ["description", "Description", { type: "textarea", value: p.description, required: false, wide: true }],
          [
            "attributes",
            "Specifications, one per line as Name: value",
            { type: "textarea", value: lines(p.attributes), required: false, wide: true },
          ],
          ["seoTitle", "Title for search engines", { value: p.seoTitle, required: false }],
          ["seoDescription", "Description for search engines", { value: p.seoDescription, required: false, wide: true }],
          [
            "metadata",
            "Your own notes, one per line as Name: value. Shoppers never see them.",
            { type: "textarea", value: lines(p.metadata), required: false, wide: true },
          ],
        ],
        "Save product",
        async (f) => {
          await save({
            ...f,
            category: f.category || null,
            seoTitle: f.seoTitle || null,
            seoDescription: f.seoDescription || null,
            tags: words2list(f.tags),
            attributes: pairs(f.attributes),
            metadata: pairs(f.metadata),
          });
          await reload();
        },
        "Product saved",
      ),
    el("h2", {}, "Images"),
    panel(
      el(
        "div",
        { className: "thumbs" },
        p.images.map((src, i) =>
          el(
            "figure",
            {},
            el("img", { src, alt: `Image ${i + 1} of ${p.title}` }),
            write &&
              row(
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
        [["file", "PNG, JPEG, WebP or GIF, up to 5 MB", { type: "file", accept: "image/png,image/jpeg,image/webp,image/gif" }]],
        "Upload image",
        async (f) => {
          const { url } = await api("/media", "POST", f.file);
          await setImages([...p.images, url]);
        },
        "Image added",
      ),
    el("h2", {}, "Variants"),
    p.variants.map(variant),
    write &&
      details(
        "Add a variant",
        form(
          [
            ["title", "Title"],
            ["sku", "SKU"],
            ["options", "Options, for example Size: M, Color: Blue", { required: false }],
            ["price", "Price", { type: "money" }],
            ["stock", "Stock", { type: "number", value: 0 }],
          ],
          "Add variant",
          async (f) => {
            await api(`/products/${id}/variants`, "POST", { ...f, options: pairs(f.options.replaceAll(",", "\n")) });
            await reload();
          },
          "Variant added",
        ),
      ),
    write &&
      row(
        button(
          "Delete product",
          ask("Delete this product? This works only if nobody has ordered it. Otherwise set its status to archived.", async () => {
            await api(`/products/${id}`, "DELETE");
            location.hash = "products";
          }),
          "danger",
        ),
      ),
  ];
}
const filesOf = (v) =>
  panel(
    v.files.length
      ? el(
          "ul",
          {},
          v.files.map((f) =>
            el(
              "li",
              {},
              `${f.filename} (${Math.max(1, Math.round(f.size / 1024))} KB) `,
              button(
                "Remove",
                ask(`Remove ${f.filename}? People who bought it can no longer download it.`, async () => {
                  await api(`/files/${f.id}`, "DELETE");
                  await reload();
                }),
                "danger",
              ),
            ),
          ),
        )
      : "No files yet.",
    form(
      [["file", "File to sell, up to 50 MB", { type: "file" }]],
      "Add file",
      async (f) => {
        await api(
          `/variants/${v.id}/files?${new URLSearchParams({ filename: f.file.name })}`,
          "POST",
          new Blob([f.file], { type: "application/octet-stream" }),
        );
        await reload();
      },
      "File added",
    ),
  );
/** Loaded only when somebody opens it: most visits to a product are not about its stock. */
function stockOf(v, locations) {
  const box = el("div");
  const node = details(`Stock of ${v.title} by location, and every change`, box);
  node.addEventListener(
    "toggle",
    async () => {
      const [levels, moves] = await Promise.all([api(`/inventory/${v.id}/levels`), api(`/inventory/${v.id}?limit=50`)]);
      const names = locations.map((l) => [l.id, l.name]);
      box.replaceChildren(
        table(
          "Stock by location",
          ["Location", num("Pieces")],
          levels.map((l) => [l.name, num(l.onHand)]),
        ),
        ...(names.length > 1
          ? [
              form(
                [
                  ["from", "From", { options: names }],
                  ["to", "To", { options: names, value: names[1][0] }],
                  ["quantity", "Pieces", { type: "number", min: 1 }],
                ],
                "Move stock",
                async (f) => {
                  await api("/inventory-transfers", "POST", { variantId: v.id, ...f });
                  await reload();
                },
                "Stock moved",
              ),
            ]
          : []),
        table(
          "Stock changes",
          ["When", num("Change"), "Why", "Location"],
          moves.map((m) => [
            when(m.createdAt),
            num(m.delta > 0 ? `+${m.delta}` : m.delta),
            m.reference?.startsWith("ord_") ? link(`orders/${m.reference}`, words(m.reason)) : words(m.reason),
            m.location ?? "",
          ]),
        ),
      );
    },
    { once: true },
  );
  return node;
}

// ---- Categories ----
/** In the order of a menu: every category is followed by those below it. */
function asTree(all, parentId = null, level = 0) {
  return all.filter((c) => c.parentId === parentId).flatMap((c) => [{ ...c, level }, ...asTree(all, c.id, level + 1)]);
}
const categoryFields = (all, c = {}) => [
  ["name", "Name", { value: c.name }],
  [
    "parentId",
    "Below",
    {
      options: [
        ["", "no other category"],
        ...asTree(all.filter((x) => x.id !== c.id)).map((x) => [x.id, `${"  ".repeat(x.level)}${x.name}`]),
      ],
      value: c.parentId ?? "",
    },
  ],
  ["description", "Description", { type: "textarea", value: c.description, required: false, wide: true }],
  ["position", "Place in the list", { type: "number", value: c.position ?? 0 }],
];
const categoryInput = (f) => ({ ...f, parentId: f.parentId || null, position: f.position ?? 0 });
const categories = {
  title: "Categories",
  permission: "catalog:read",
  async render(id) {
    const all = await api("/categories");
    const write = can("catalog:write");
    if (id) {
      const c = all.find((x) => x.id === id);
      const back = el("p", {}, link("categories", "All categories"));
      if (!c) return [back, panel("This category does not exist any more.")];
      return [
        back,
        el("h2", {}, c.name),
        el("p", {}, link(`products?category=${encodeURIComponent(c.name)}`, `${c.totalProducts} products`)),
        write &&
          form(
            categoryFields(all, c),
            "Save category",
            async (f) => {
              await api(`/categories/${id}`, "PATCH", categoryInput(f));
              await reload();
            },
            "Category saved",
          ),
        write &&
          row(
            button(
              "Delete category",
              ask("Delete this category? It must be empty.", async () => {
                await api(`/categories/${id}`, "DELETE");
                location.hash = "categories";
              }),
              "danger",
            ),
          ),
      ];
    }
    return [
      el("p", {}, "Every product has at most one category. A category also shows the products of the categories below it."),
      write &&
        details(
          "New category",
          form(categoryFields(all), "Create category", async (f) => {
            await api("/categories", "POST", categoryInput(f));
            await reload();
          }),
        ),
      table(
        "Categories",
        ["Category", num("Products here"), num("With those below")],
        asTree(all).map((c) => [
          el("span", { className: `level-${c.level}` }, link(`categories/${c.id}`, c.name)),
          num(c.products),
          num(c.totalProducts),
        ]),
        "No categories yet. A product can also name a new one.",
      ),
    ];
  },
};

// ---- Collections ----
const collectionFields = (c = {}) => [
  ["title", "Title", { value: c.title }],
  c.id && ["slug", "Address name", { value: c.slug }],
  ["description", "Description", { type: "textarea", value: c.description, required: false, wide: true }],
  c.id && ["position", "Place in the list", { type: "number", value: c.position }],
  ["active", "Visible in the shop", { type: "checkbox", value: c.active ?? true }],
];
const collections = {
  title: "Collections",
  permission: "catalog:read",
  async render(id, query) {
    const all = await api("/collections");
    if (id)
      return collectionPage(
        all.find((c) => c.id === id),
        query,
      );
    return [
      el("p", {}, "A collection is a list of products that you choose yourself, in your own order."),
      can("catalog:write") &&
        details(
          "New collection",
          form(collectionFields(), "Create collection", async (f) => {
            const c = await api("/collections", "POST", { ...f, slug: slugOf(f.title, "collection") });
            location.hash = `collections/${c.id}`;
          }),
        ),
      table(
        "Collections",
        ["Collection", num("Products"), "Visible"],
        all.map((c) => [link(`collections/${c.id}`, c.title), num(c.productIds.length), c.active ? "yes" : "no"]),
      ),
    ];
  },
};
async function collectionPage(c, query) {
  const back = el("p", {}, link("collections", "All collections"));
  if (!c) return [back, panel("This collection does not exist any more.")];
  const write = can("catalog:write");
  const find = query.get("search") ?? "";
  const members = await Promise.all(c.productIds.slice(0, 100).map((id) => api(`/products/${id}`)));
  const found = find ? (await api(`/products?${new URLSearchParams({ search: find, limit: 20 })}`)).items : [];
  const set = async (productIds) => {
    await api(`/collections/${c.id}/products`, "PUT", { productIds });
    await reload();
  };
  const ids = c.productIds;
  const swap = (i) => set(ids.map((x, n) => (n === i - 1 ? ids[i] : n === i ? ids[i - 1] : x)));
  return [
    back,
    el("h2", {}, c.title),
    write &&
      form(
        collectionFields(c),
        "Save collection",
        async (f) => {
          await api(`/collections/${c.id}`, "PATCH", f);
          await reload();
        },
        "Collection saved",
      ),
    section(
      "Products in this collection",
      table(
        "Products in this collection",
        [num("Place"), "Product", "Status", ""],
        members.map((p, i) => [
          num(i + 1),
          link(`products/${p.id}`, p.title),
          state(p.status),
          write &&
            row(
              i > 0 && button("Up", () => swap(i)),
              button("Remove", () => set(ids.filter((x) => x !== p.id)), "danger"),
            ),
        ]),
        "No products yet. Search for one below.",
      ),
    ),
    write && section("Add products", filters(`collections/${c.id}`, [["search", "Title, tag or SKU", { value: find }]], "Search")),
    write &&
      find &&
      table(
        "Search results",
        ["Product", "Status", ""],
        found.map((p) => [p.title, state(p.status), ids.includes(p.id) ? "already in" : button("Add", () => set([...ids, p.id]))]),
        "No product matches.",
      ),
    write &&
      row(
        button(
          "Delete collection",
          ask("Delete this collection? Its products stay.", async () => {
            await api(`/collections/${c.id}`, "DELETE");
            location.hash = "collections";
          }),
          "danger",
        ),
      ),
  ];
}

// ---- Stock locations ----
const stock = {
  title: "Stock locations",
  permission: "catalog:read",
  async render() {
    const list = await api("/locations");
    const write = can("settings:write");
    return [
      el(
        "p",
        {},
        "Orders take their goods from the location with the lowest number first. Change the stock itself on the page of a product.",
      ),
      table(
        "Stock locations",
        ["Location", "Address", num("Order"), num("Pieces"), "In use", ""],
        list.map((l) => [
          l.name,
          Object.values(l.address).join(", "),
          num(l.priority),
          num(l.units),
          l.active ? "yes" : "no",
          write &&
            button(l.active ? "Stop using" : "Use again", async () => {
              await api(`/locations/${l.id}`, "PATCH", { active: !l.active });
              await reload();
            }),
        ]),
      ),
      write &&
        form(
          [
            ["name", "Name"],
            ["city", "City", { required: false }],
            ["priority", "Order", { type: "number", value: list.length }],
          ],
          "Add location",
          async (f) => {
            await api("/locations", "POST", { name: f.name, priority: f.priority, ...(f.city && { address: { city: f.city } }) });
            await reload();
          },
          "Location added",
        ),
    ];
  },
};

// ---- Reviews ----
const reviews = {
  title: "Reviews",
  permission: "reviews:write",
  async render(_id, query) {
    const list = await api(`/reviews?${listQuery(query)}`);
    const set = (r, body) => async () => {
      await api(`/reviews/${r.id}`, "PATCH", body);
      await reload();
    };
    return [
      filters("reviews", [["status", "Status", { options: [any, "pending", "approved", "rejected"], value: query.get("status") ?? "" }]]),
      list.length === 0 && panel("No reviews."),
      list.map((r) =>
        el(
          "article",
          { className: "panel" },
          el("h3", {}, `${r.rating} of 5${r.title ? `: ${r.title}` : ""}`),
          r.body && el("p", {}, r.body),
          el(
            "p",
            { className: "muted" },
            `${r.author}, ${when(r.createdAt)}, about `,
            link(`products/${r.productId}`, r.productTitle),
            " ",
            state(r.status),
          ),
          r.reply && el("p", {}, `Your answer: ${r.reply}`),
          row(
            r.status !== "approved" && button("Approve", set(r, { status: "approved" })),
            r.status !== "rejected" && button("Reject", set(r, { status: "rejected" }), "danger"),
          ),
          details(
            r.reply ? "Change your answer" : "Answer",
            form(
              [["reply", "Public answer", { type: "textarea", value: r.reply, required: false, wide: true }]],
              "Save answer",
              async (f) => {
                await api(`/reviews/${r.id}`, "PATCH", { reply: f.reply || null });
                await reload();
              },
            ),
          ),
        ),
      ),
      pager("reviews", query, list.length),
    ];
  },
};

// ---- Discounts ----
const discountRules = (c = {}) => [
  c.type !== "free_shipping" && [
    "value",
    c.type === "fixed" ? "Amount" : c.type === "percent" ? "Percent" : "Percent or amount",
    { type: c.type === "fixed" ? "money" : "number", step: "any", value: c.value ?? 0 },
  ],
  ["minSubtotal", "Minimum spend", { type: "money", value: c.minSubtotal || null, required: false }],
  ["maxDiscount", "Never more than", { type: "money", value: c.maxDiscount, required: false }],
  !c.automatic && ["usageLimit", "Total uses", { type: "number", min: 1, value: c.usageLimit, required: false }],
  !c.automatic && ["perCustomerLimit", "Uses per customer", { type: "number", min: 1, value: c.perCustomerLimit, required: false }],
  ["category", "Only category", { value: c.category, required: false }],
  ["tag", "Only tag", { value: c.tag, required: false }],
  ["startsAt", "Starts", { type: "datetime-local", value: c.startsAt, required: false }],
  ["expiresAt", "Expires", { type: "datetime-local", value: c.expiresAt, required: false }],
  ["combinable", "May be added to other discounts that allow it", { type: "checkbox", value: c.combinable }],
];
const cleaned = (f) => ({ ...f, minSubtotal: f.minSubtotal ?? 0, category: f.category || null, tag: f.tag || null });
const discounts = {
  title: "Discounts",
  permission: "catalog:read",
  async render(id) {
    const all = await api("/coupons");
    if (id) return discountPage(all.find((c) => c.id === id));
    const value = (c) => (c.type === "percent" ? `${c.value}%` : c.type === "fixed" ? money(c.value) : "free shipping");
    const rules = (c) =>
      [
        c.minSubtotal && `from ${money(c.minSubtotal)}`,
        c.maxDiscount && `at most ${money(c.maxDiscount)}`,
        c.category && `category ${c.category}`,
        c.tag && `tag ${c.tag}`,
        c.productIds && `${c.productIds.length} chosen products`,
        c.usageLimit && `max ${c.usageLimit} uses`,
        c.perCustomerLimit && `${c.perCustomerLimit} per customer`,
        c.startsAt && `from ${when(c.startsAt)}`,
        c.expiresAt && `until ${when(c.expiresAt)}`,
        c.combinable && "combines with others",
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
            ...discountRules(),
          ],
          "Create discount",
          async ({ kind, name, type, value, usageLimit, perCustomerLimit, ...f }) => {
            await api("/coupons", "POST", {
              ...cleaned(f),
              type,
              value: type === "fixed" ? minor(value) : value,
              ...(kind === "code" ? { code: name, usageLimit, perCustomerLimit } : { automatic: true, title: name }),
            });
            await reload();
          },
          "Discount created",
        ),
      el(
        "p",
        {},
        "The customer gets the best discount, or the best combination of those that may be combined. Gift cards are money and not a discount.",
      ),
      table(
        "Discounts",
        ["Discount", "Value", "Rules", num("Used"), "Active", ""],
        all.map((c) => [
          c.code ?? `${c.title} (automatic)`,
          value(c),
          rules(c),
          num(c.used),
          c.active ? "yes" : "no",
          can("discounts:write") &&
            row(
              button(c.active ? "Turn off" : "Turn on", async () => {
                await api(`/coupons/${c.id}`, "PATCH", { active: !c.active });
                await reload();
              }),
              link(`discounts/${c.id}`, "Change"),
            ),
        ]),
      ),
    ];
  },
};
async function discountPage(c) {
  const back = el("p", {}, link("discounts", "All discounts"));
  if (!c || !can("discounts:write")) return [back, panel("This discount does not exist, or you may not change it.")];
  return [
    back,
    el("h2", {}, c.code ?? c.title),
    form(
      [["title", c.automatic ? "Title" : "Title for customers", { value: c.title, required: c.automatic }], ...discountRules(c)],
      "Save discount",
      async (f) => {
        await api(`/coupons/${c.id}`, "PATCH", cleaned(f));
        await reload();
      },
      "Discount saved",
    ),
    columns(
      panel(
        facts([
          ["Used", `${c.used} times`],
          ["Only these products", c.productIds?.length],
        ]),
      ),
    ),
    !c.used &&
      row(
        button(
          "Delete discount",
          ask("Delete this discount?", async () => {
            await api(`/coupons/${c.id}`, "DELETE");
            location.hash = "discounts";
          }),
          "danger",
        ),
      ),
  ];
}

export const catalogPages = { products, categories, collections, stock, reviews, discounts };
