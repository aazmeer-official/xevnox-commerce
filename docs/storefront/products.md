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

Every filter is optional. There are also `collection`, `featured` and `kind`.

`search` looks at title, description, category, tags, SKU and barcode, and needs every word. Price and stock filters look for one variant that meets all of them, so "in stock under 50.00" never matches a product whose cheap variant is sold out.

`sort` is `newest` (default), `title`, `price_asc`, `price_desc`, `rating` or, in a collection, `manual`. `limit` goes up to 100.

## Variants and pictures

Every product has at least one variant, and the variant has the price, the SKU and the stock. A product without choices has a single one, by custom called `Default`; show its title only when `variants.length > 1`. `options`, such as `{ Size: "M" }`, name the choices.

`images` are complete web addresses. Uploads in the dashboard become such addresses. Pictures in the folder of your website work too, as `http://localhost:3000/mug.webp`.

## One product

```ts
const product = await commerce.products.get("classic-tee"); // slug or id
const similar = await commerce.products.related(product.id, 4);
console.log(product.seoTitle ?? product.title, product.rating.average);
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

`available` leaves out everything that open checkouts hold, also the customer's own. Only the cart counts what this customer has reserved as still available to them. `attributes` on the product holds specifications such as `{ Material: "Cotton" }`.

## Kinds

| `kind` | What it means |
| --- | --- |
| `physical` | Has stock and is shipped |
| `digital` | One or more files. No stock, no shipping. Each piece can be downloaded five times within 30 days |
| `gift_card` | Worth its price. Every unit becomes a card, see [Gift cards](../../GIFT_CARDS.md) |

## Reviews

```ts
const reviews = await commerce.products.reviews("classic-tee", { limit: 10 });
console.log(reviews.average, reviews.distribution[5], reviews.items);

await commerce.products.review("classic-tee", { rating: 5, title: "Soft", body: "Washes well." });
```

Only signed-in customers whose order with the product was sent out can write one, and only one for each product. By default staff approve a review before it appears.

## Cancel a request

```ts
const controller = new AbortController();
const results = commerce.products.list({ search: "tee" }, controller.signal);
controller.abort();
await results.catch((error) => console.log(error.code)); // "ABORTED"
```

To create and edit products, use the [dashboard](../admin/dashboard.md) or the [admin SDK](../admin/sdk.md).
