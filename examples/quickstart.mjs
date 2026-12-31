// Full purchase against a running server with mock payments:  PUBLIC_KEY=pk_... node examples/quickstart.mjs
import { createCommerce } from "../packages/commerce/dist/index.js";

const commerce = createCommerce({ apiUrl: process.env.API_URL ?? "http://127.0.0.1:4000", publicKey: process.env.PUBLIC_KEY });
const [product] = (await commerce.products.list()).items;
await commerce.cart.add(product.variants[0].id, 2);
const [shipping] = await commerce.shipping.list("PK");
const checkout = await commerce.checkout.create({
  email: "buyer@example.com",
  shippingMethodId: shipping.id,
  couponCode: "WELCOME10",
  shippingAddress: { name: "Buyer", line1: "1 Street", city: "Lahore", postalCode: "54000", country: "PK" },
});
await commerce.payments.create({ checkoutId: checkout.id, provider: "mock" });
await commerce.payments.mockComplete(checkout.id);
const done = await commerce.payments.verify(checkout.id);
console.log({ total: done.total, status: done.status, orderNumber: done.order?.number });
