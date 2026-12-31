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
  status: "active",
  variants: [
    { sku: "TEE-M", title: "M", options: { Size: "M" }, price: 2000, weightGrams: 180, stock: 25 },
    { sku: "TEE-L", title: "L", options: { Size: "L" }, price: 2000, compareAtPrice: 2500, weightGrams: 200, stock: 10 },
  ],
});

await admin.products.update(product.id, { status: "draft" }); // Fields you leave out stay as they are
await admin.products.addVariant(product.id, { sku: "TEE-S", title: "S", options: { Size: "S" }, price: 2000 });
await admin.products.updateVariant(product.variants[0].id, { price: 1800, active: false });
```

Products and variants are archived or switched off, not deleted, because past orders refer to them. Uploads accept PNG, JPEG, GIF and WebP up to 5 MB and need `MEDIA_DIR` or a storage plugin.

## Orders

```ts
const open = await admin.orders.list({ status: "confirmed", limit: 50 });
await admin.orders.update(open[0].id, { status: "processing" });
await admin.orders.ship(open[0].id, { carrier: "TCS", trackingNumber: "T-123", trackingUrl: "https://example.com/T-123" });
await admin.orders.updateShipment(open[0].id, { status: "in_transit" });
await admin.orders.updateShipment(open[0].id, { status: "delivered" });
```

One shipment covers the whole order. It moves from `shipped` to `in_transit`, `delivered` or `returned`. The customer is emailed when it ships and when it is delivered.

## Customers

```ts
const customers = await admin.customers.list({ search: "sana" });
const carts = await admin.customers.abandonedCarts({ idleHours: 24 });
```
