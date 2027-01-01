# Admin SDK

For scripts and your own servers. It refuses to run in a browser.

```ts
import { createAdmin } from "@xevnox/commerce/admin";

const admin = createAdmin({ apiUrl: "http://localhost:4000", secretKey: process.env.COMMERCE_SECRET_KEY! });
```

## Products

```ts
import { readFile } from "node:fs/promises";

const { url } = await admin.media.upload(await readFile("tee.webp"));
const product = await admin.products.create({
  title: "Classic Tee",
  slug: "classic-tee",
  category: "apparel",
  tags: ["cotton"],
  attributes: { Material: "Cotton, 180 gsm" },
  images: [url],
  featured: true,
  seoDescription: "A plain tee that keeps its shape.",
  metadata: { supplier: "Lahore Knit" }, // Only staff see this
  status: "active",
  variants: [
    { sku: "TEE-M", title: "M", options: { Size: "M" }, price: 2000, weightGrams: 180, barcode: "8961234567890", stock: 25 },
    { sku: "TEE-L", title: "L", options: { Size: "L" }, price: 2000, compareAtPrice: 2500, weightGrams: 200, stock: 10 },
  ],
});

await admin.products.update(product.id, { status: "draft" }); // Fields you leave out stay as they are
await admin.products.addVariant(product.id, { sku: "TEE-S", title: "S", options: { Size: "S" }, price: 2000 });
await admin.products.updateVariant(product.variants[0].id, { price: 1800, active: false });
await admin.products.remove(product.id); // Only while nobody has ordered it
```

Products that were sold are archived (`status: "archived"`), not deleted, because past orders refer to them. Uploads accept PNG, JPEG, GIF and WebP up to 5 MB and need `MEDIA_DIR` or a storage plugin.

**Files for sale.** Create a product with `kind: "digital"` and add files to its variants:

```ts
import { readFile } from "node:fs/promises";

await admin.products.addFile(variantId, "kurta-pattern.pdf", await readFile("kurta-pattern.pdf")); // Up to 50 MB
```

**Collections:**

```ts
const { id } = await admin.collections.create({ title: "Summer", slug: "summer" });
await admin.collections.setProducts(id, ["prod_2", "prod_1"]); // In the order of the shop
```

## Shipping, taxes and discounts

```ts
await admin.shipping.create({ name: "Standard", country: "*", price: 500, freeOver: 10_000 }); // "*" is every country
await admin.shipping.create({ name: "Express", country: "PK", price: 1500 });
await admin.taxes.set({ country: "PK", rateBps: 1800, name: "GST" }); // 1800 is 18 percent
await admin.discounts.create({ code: "SAVE10", type: "percent", value: 10, minSubtotal: 2000, usageLimit: 100 });
await admin.discounts.create({ title: "Summer week", automatic: true, type: "fixed", value: 500, category: "Clothing" }); // Needs no code
await admin.settings.update({ storefrontUrl: "https://shop.example", paymentReturnUrl: "https://shop.example/order" });
```

## Orders

```ts
const open = await admin.orders.list({ status: "confirmed", limit: 50 });
await admin.orders.update(open[0].id, { status: "processing" });
await admin.orders.ship(open[0].id, { carrier: "TCS", trackingNumber: "T-123", trackingUrl: "https://example.com/T-123" });
await admin.orders.updateShipment(open[0].id, { status: "in_transit" });
await admin.orders.updateShipment(open[0].id, { status: "delivered" });

await admin.orders.addNote(orderId, "Customer asked for a gift box");
const events = await admin.orders.timeline(orderId);
const html = await admin.orders.invoice(orderId);
await admin.orders.update(orderId, { status: "cancelled", reason: "Ordered twice" }); // Refunds first, then restocks
```

One shipment covers the whole order. It moves from `shipped` to `in_transit`, `delivered` or `returned`. The customer is emailed when it ships and when it is delivered.

Refunds, bank transfers and the comparison with the provider are described under [Payments](../../PAYMENTS.md#refunds).

## Returns

```ts
const [request] = await admin.returns.list({ status: "requested" });
await admin.returns.decide(request.id, { decision: "approved", note: "Please send it back within a week" });
await admin.returns.receive(request.id, { restock: request.items.map((i) => i.orderItemId) }); // What can be sold again
const done = await admin.returns.refund(request.id); // What the items cost, or { amount }. 0 closes the return without paying
console.log(done.return.status, done.refund?.status);
```

## Customers and reviews

```ts
const customers = await admin.customers.list({ search: "sana" });
await admin.customers.update(customers[0].id, { taxExempt: true });
const carts = await admin.customers.abandonedCarts({ idleHours: 24 });

const [review] = await admin.reviews.list({ status: "pending" });
await admin.reviews.update(review.id, { status: "approved", reply: "Thank you!" });
```
