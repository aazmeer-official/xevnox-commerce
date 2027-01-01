# Categories, collections and tags

A **category** is a name on a product. Each product has one or none.

```ts
const categories = await commerce.categories.list(); // [{ name: "apparel", products: 12 }]
const { items } = await commerce.products.list({ category: categories[0].name });
```

A **collection** is a page the store puts together by hand, with a title, a text, a picture and its own order.

```ts
const collections = await commerce.collections.list();
const summer = await commerce.collections.get("summer");
const products = await commerce.products.list({ collection: "summer" }); // In the order the store chose
```

A **tag** is for everything else, such as `gift` or `cotton`. Lowercase letters, digits and dashes.

```ts
const gifts = await commerce.products.list({ tag: "gift" });
```

Only categories and collections with something to show are useful to a shopper: categories are returned only when they have active products, collections when they are switched on.

Discounts can be limited to a category, a tag or single products.
