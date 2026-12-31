# Plain JavaScript

`@xevnox/commerce` has no dependencies and needs only `fetch`. Any bundler works, or none:

```html
<ul id="products"></ul>
<script type="module">
  import { createCommerce, formatMoney } from "/vendor/commerce/index.js"; // A copy of the package's dist folder

  const commerce = createCommerce({ apiUrl: "http://localhost:4000", publicKey: "pk_your_public_key" });
  const { items } = await commerce.products.list();
  for (const product of items) {
    const row = document.createElement("li");
    row.textContent = `${product.title} ${formatMoney(product.variants[0].price, "usd")}`;
    document.querySelector("#products").append(row);
  }
</script>
```

Put product text on the page with `textContent`, not `innerHTML`, so a product title can never run as code.

The shop in `examples/vanilla-js-store` has search, a cart, checkout and order history in a single JavaScript file.
