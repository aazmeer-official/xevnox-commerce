# Products

## List and filter

```ts
const page = await commerce.products.list({
  category: "apparel",
  tag: "cotton",
  search: "blue tee",
  minPrice: 1000,
  maxPrice: 5000,
  inStock: true,
  sort: "price_asc",
  limit: 20,
  offset: 0,
});
console.log(page.total, page.items);
```

Every filter is optional. `search` needs every word to appear in the title, description, category or tags. Price and stock filters look for one variant that meets all of them, so "in stock under 50.00" never matches a product whose cheap variant is sold out.

`sort` is `newest` (default), `title`, `price_asc` or `price_desc`. `limit` goes up to 100.

## One product

```ts
const product = await commerce.products.get("classic-tee"); // slug or id
```

Drafts and archived products give `PRODUCT_NOT_FOUND`.

## Variants

What a customer buys is always a variant. A product with no choices has a single one.

```ts
const product = await commerce.products.get("classic-tee");
for (const v of product.variants) {
  console.log(v.title, v.options, v.price, v.compareAtPrice, v.available);
}
```

`available` already excludes items reserved by other customers' open checkouts. `attributes` on the product holds specifications such as `{ Material: "Cotton" }`.

## Cancel a request

```ts
const controller = new AbortController();
const results = commerce.products.list({ search: "tee" }, controller.signal);
controller.abort();
await results.catch((error) => console.log(error.code)); // "ABORTED"
```

To create and edit products, use the [dashboard](/admin/dashboard) or the [admin SDK](/admin/sdk).
