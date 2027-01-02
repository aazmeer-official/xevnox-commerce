// Writes what AI assistants read: packages/commerce/llms.txt (one page) and llms-full.txt (all guides for a shop, and the types).
// They are part of the package, so they always belong to the installed version. Usage: node scripts/llms.mjs [--check]
import { readFile, writeFile } from "node:fs/promises";
import { root } from "./files.mjs";

const read = (file) => readFile(root + file, "utf8");
const { version } = JSON.parse(await read("packages/commerce/package.json"));
const short = `# XEVNOX Commerce ${version}

> A finished, self-hosted commerce backend (PostgreSQL, HTTP API, admin dashboard) with a typed SDK. You write the website. Never write tables, price calculation, stock, checkout, payment webhooks or a login for a shop that uses it: they exist.

More: llms-full.txt next to this file has all guides and every type. The HTTP API is in openapi.json of @xevnox/commerce-server, and at GET /v1/openapi.json on every running server.

## Which package

- \`@xevnox/commerce\`: SDK for any website, and for none. \`createCommerce({ apiUrl, publicKey })\`
- \`@xevnox/commerce-react\`: \`<CommerceProvider config={{ apiUrl, publicKey }}>\` and hooks
- \`@xevnox/commerce-next\`: Next.js 15 or newer. \`<NextCommerceProvider>\` and the same hooks; \`@xevnox/commerce-next/server\` has cached data for server components (getProducts, getProduct, getProductOrNotFound, getCategories, getCollection, getStore, productMetadata, getAdmin)
- \`@xevnox/commerce/admin\`: \`createAdmin({ apiUrl, secretKey })\` for programs on your own server: products, categories, orders, refunds, shipping, discounts, reports
- \`@xevnox/commerce/webhooks\`: \`verifyWebhook(body, signature, secret)\`
- \`@xevnox/commerce-server\`: the server itself, command \`xevnox\`. Payment and email plugins: \`@xevnox/commerce-stripe\`, \`-jazzcash\`, \`-easypaisa\`, \`-smtp\`
- A whole new project: \`npx create-xevnox-app my-store --template nextjs|react|typescript --yes\`

## Settings of a website

- Next.js: \`NEXT_PUBLIC_COMMERCE_API_URL\`, \`NEXT_PUBLIC_COMMERCE_PUBLIC_KEY\`. Others: pass apiUrl and publicKey yourself, for example from \`VITE_...\`
- The public key starts with \`pk_\` and may be in a browser. The secret key starts with \`sk_\` and never leaves a server
- The server must allow the website: \`CORS_ORIGINS=http://localhost:3000\`

## From product to order

\`\`\`ts
import { CommerceError, createCommerce, formatMoney } from "@xevnox/commerce";
const commerce = createCommerce({ apiUrl, publicKey }); // Keeps cart, session and checkout in localStorage

const { items } = await commerce.products.list({ category: "Clothing", search: "shirt", sort: "price_asc", limit: 20 });
const product = await commerce.products.get("everyday-shirt"); // id or slug; product.variants[].{ id, title, options, price, available }
await commerce.cart.add(product.variants[0].id, 2); // creates the cart when there is none
const cart = await commerce.cart.get(); // items[].{ id, title, unitPrice, quantity, purchasable }, subtotal

const to = { name, line1, city, postalCode, country: "PK" }; // country has two letters
const [method] = await commerce.cart.shippingOptions(to);
const quote = await commerce.cart.quote({ ...to, shippingMethodId: method.id, couponCode }); // all totals, nothing reserved
const checkout = await commerce.checkout.create({ email, shippingAddress: to, shippingMethodId: method.id, couponCode, expectedTotal: quote.total });

const { paymentMethods } = await commerce.store.get(); // [{ name: "mock", fields: [] }, ...]; show f.label for each field
const payment = await commerce.payments.create({ checkoutId: checkout.id, provider: paymentMethods[0].name, details });
if (!commerce.payments.follow(payment.action)) showOrderPage(); // follow() opens the provider's page when there is one

// On the page after the payment, and again after every reload:
let c = await commerce.checkout.current();
if (c?.status === "awaiting_payment") c = await commerce.payments.verify(c.id);
if (c?.status === "completed") show(\`Order \${c.order!.number}\`, formatMoney(c.total, c.currency));
\`\`\`

With simulated payments (provider \`mock\`, development only) call \`commerce.payments.mockComplete(checkoutId, "succeeded" | "failed")\` before \`verify\`.

Payment declined: the checkout stays open (\`awaiting_payment\`, \`payment.status === "failed"\`) and keeps its stock. Call \`payments.create\` again with the same checkout id.

Accounts: \`commerce.auth.register/login/logout/isSignedIn\`, \`commerce.customers.me()\`, \`commerce.orders.getMyOrders()\`, \`commerce.orders.get(id)\`. Signing in joins the guest's cart to the account.

Pages mentioned in the guides that are not in this package (PAYMENTS.md, DEPLOYMENT.md and others) are in the repository https://github.com/aazmeer-official/xevnox-commerce.

React has the same as hooks: useCommerce (the SDK itself, for example for mockComplete), useProducts, useProduct, useCategories, useCart, useAddToCart, useUpdateCartItem, useRemoveFromCart, useQuote, useShippingOptions, useCoupons, useCheckout (create, pay, follow, verify, resume), useAuth, useOrders, useOrder, useGuestOrder, useStore. Changes return \`{ mutate, mutateAsync, isPending, error }\`. \`useCheckout().create\` uses the code from useCoupons by itself.

## A server for development

Folder with \`.env\`: NODE_ENV=development, DATABASE_URL, PORT=4000, PUBLIC_URL=http://localhost:4000, CORS_ORIGINS=http://localhost:3000. Start with \`npx xevnox dev\` (migrates, simulated payments on, dashboard at /admin). Automatic tests share one address: raise RATE_LIMIT_MAX (300 a minute) and RATE_LIMIT_STRICT_MAX (20).

A script that fills an empty database (complete in llms-full.txt, "The server in your own project"): \`createPool\`, \`migrate\`, \`createStore(pool, name, { currency })\` and \`createAdminUser\` from \`@xevnox/commerce-server\`, then \`buildApp({ pool })\`, \`app.listen\` and the admin SDK:

\`\`\`js
await admin.products.create({ title: "Mug", slug: "mug", category: "Kitchen", status: "active", variants: [{ sku: "MUG", title: "Default", price: 1200, stock: 10 }] });
await admin.shipping.create({ name: "Standard", country: "*", price: 500 });
await admin.discounts.create({ code: "SAVE10", type: "percent", value: 10 });
await admin.settings.update({ storefrontUrl, paymentReturnUrl });
\`\`\`

## Rules

1. Amounts are whole numbers in the smallest unit: 1999 is 19.99. Show them with \`formatMoney(amount, currency)\`. Never calculate totals; take them from the quote or the checkout.
2. An order exists only when \`checkout.status === "completed"\`. Arriving on a success page proves nothing. With cash on delivery (provider \`cash_on_delivery\`, \`details: { phone }\`) the order is there at once and not paid: show \`checkout.order.amountDue\` as the cash to have ready, and never write "paid".
3. Every failure is a \`CommerceError\` with \`code\` and a \`message\` that customers may read. Common codes: INSUFFICIENT_STOCK, INVALID_COUPON, PRICE_CHANGED, SHIPPING_UNAVAILABLE, CART_EMPTY, UNAUTHORIZED, RATE_LIMITED.
4. Do not call the API with fetch in a website; the SDK keeps the secrets of cart and checkout.
5. Emails link to \`/track?token=\`, \`/reset-password?token=\` and \`/verify-email?token=\` of the website. Make these pages: \`commerce.guestOrders.get(token)\`, \`commerce.auth.resetPassword({ token, password })\`, \`commerce.auth.verifyEmail(token)\` (after a click, not on load).
6. Every product has at least one variant; a product without choices has one titled "Default". An address needs a country (two letters). Passwords of customers have at least 10 characters. Images are complete URLs in \`product.images\`. Stock, prices and products are changed in the dashboard at \`/admin\` of the server or with the admin SDK, never from the website.
`;
const GUIDES = [
  "guide/concepts",
  "guide/quick-start",
  "guide/tutorial",
  "guide/new-shop",
  "guide/server-in-your-project",
  "storefront/products",
  "storefront/categories",
  "storefront/cart",
  "storefront/checkout",
  "storefront/orders",
  "storefront/customers",
  "storefront/errors",
  "storefront/typescript",
  "integrations/react",
  "integrations/nextjs",
  "integrations/vanilla",
  "payments/stripe",
  "admin/sdk",
  "admin/emails",
  "extend/plugins",
  "operate/faq",
];
const parts = [short];
for (const guide of GUIDES) parts.push(`<!-- docs/${guide}.md -->\n\n${(await read(`docs/${guide}.md`)).trim()}\n`);
parts.push(
  `<!-- packages/commerce/src/types.ts -->\n\n# Types of @xevnox/commerce\n\n\`\`\`ts\n${(await read("packages/commerce/src/types.ts")).trim()}\n\`\`\`\n`,
);
const out = { "llms.txt": short, "llms-full.txt": parts.join("\n") };
for (const [name, text] of Object.entries(out)) {
  const path = `packages/commerce/${name}`;
  if (process.argv.includes("--check")) {
    if (text !== (await read(path).catch(() => ""))) {
      console.error(`${path} is not up to date. Run: node scripts/llms.mjs`);
      process.exit(1);
    }
  } else await writeFile(root + path, text);
  console.log(`${path}: ${(text.length / 1024).toFixed(0)} KB`);
}
