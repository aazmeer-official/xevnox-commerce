# Categories

A category is a name on a product. Each product has one or none.

```ts
const categories = await commerce.categories.list();
// [{ name: "apparel", products: 12 }]
const { items } = await commerce.products.list({ category: categories[0].name });
```

Only categories with active products are returned.

Use **tags** when a product belongs to several groups, such as `gift` or `summer`:

```ts
const gifts = await commerce.products.list({ tag: "gift" });
```

Tags are lowercase letters, digits and dashes. Discounts can be limited to a category or a tag.
