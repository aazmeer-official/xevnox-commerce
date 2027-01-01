# Categories, collections and tags

A **category** is the one place a product belongs to. Each product has one or none. Categories can be below each other, up to five levels.

```ts
const categories = await commerce.categories.list();
const top = categories.filter((c) => c.parentId === null);
const below = (id: string) => categories.filter((c) => c.parentId === id);
// "Clothing" also finds the products of "Shirts" below it. That is what totalProducts counts.
const { items } = await commerce.products.list({ category: "Clothing" });
```

On your server you create and change them. A product may also name a category that does not exist yet; it is created with it.

```ts
const clothing = await admin.categories.create({ name: "Clothing", position: 1 });
await admin.categories.create({ name: "Shirts", parentId: clothing.id });
await admin.categories.update(clothing.id, { name: "Garments" }); // Products and discounts follow by themselves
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

Only categories and collections with something to show are useful to a shopper: categories are returned only when they or those below have active products, collections when they are switched on.

Discounts can be limited to a category with everything below it, a tag or single products.
