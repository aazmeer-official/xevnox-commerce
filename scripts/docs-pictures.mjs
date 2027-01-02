// Takes the pictures of the dashboard that the handbook shows, from the demo stores. Run it again when the dashboard changes:
//   pnpm demo:setup && pnpm build:examples && node scripts/demo.mjs --production    in one window
//   node scripts/docs-pictures.mjs                                                  in another
import { readFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { createCommerce, memoryStorage } from "@xevnox/commerce";
import { root } from "./files.mjs";

const { nukkar } = JSON.parse(await readFile(`${root}.demo/credentials.json`, "utf8"));
const [, key] = (await readFile(`${root}examples/vanilla-js-store/.env.local`, "utf8")).match(/PUBLIC_KEY=(.+)/);

// ---- Two orders that wait for something ----
const shippingAddress = { name: "Bilal Ahmed", line1: "House 9, Street 4", city: "Lahore", country: "PK", phone: "0300 1234567" };
async function order(provider, email) {
  const shop = createCommerce({ apiUrl: "http://localhost:4000", publicKey: key, storage: memoryStorage() });
  const { items } = await shop.products.list({ search: "soap" });
  await shop.cart.add(items[0].variants[0].id, 2);
  const [method] = await shop.cart.shippingOptions(shippingAddress);
  const checkout = await shop.checkout.create({ email, shippingAddress, shippingMethodId: method.id });
  await shop.payments.create({ checkoutId: checkout.id, provider });
}
await order("cash_on_delivery", "bilal@example.com");
await order("bank_transfer", "hina@example.com");

// ---- Pictures ----
// Narrow, so that the words can be read on a phone as well, where most shop owners will look.
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 640, height: 720 }, deviceScaleFactor: 1.75 });
const picture = (name, clip) =>
  page.screenshot({ path: `${root}docs/images/handbook/${name}.jpg`, type: "jpeg", quality: 82, ...(clip && { clip, fullPage: true }) });
const open = async (hash, heading) => {
  await page.goto(`http://localhost:4000/admin#${hash}`);
  await page.getByRole("heading", { name: heading, level: 1 }).waitFor();
  await page.waitForLoadState("networkidle");
};
/** From one heading to the next one, with some room around it. */
async function part(name, from, to) {
  const top = await page.getByRole("heading", { name: from, exact: true }).first().boundingBox();
  const end = to ? await page.getByRole("heading", { name: to, exact: true }).first().boundingBox() : undefined;
  const main = await page.locator("main").boundingBox();
  const offset = await page.evaluate(() => scrollY);
  const y = top.y + offset - 16;
  await picture(name, { x: main.x, y, width: main.width, height: Math.min(end ? end.y + offset - y - 8 : 700, 900) });
}

await page.goto("http://localhost:4000/admin");
await page.getByLabel("Email").fill(nukkar.email);
await page.getByLabel("Password").fill(nukkar.password);
await page.getByRole("button", { name: "Sign in" }).click();
await open("overview", "Overview");
await picture("overview");
await open("orders", "Orders");
await picture("orders");
await page
  .getByRole("row", { name: /bilal@example\.com/ })
  .first()
  .getByRole("link")
  .first()
  .click();
await page.getByRole("heading", { name: /^Order #/ }).waitFor();
await page.waitForLoadState("networkidle");
await page.setViewportSize({ width: 640, height: 1350 });
await picture("order");
await page.setViewportSize({ width: 640, height: 720 });
await open("settings", "Settings");
await part("bank-and-cash", "Bank transfer", "Other payment methods");
await open("products", "Products");
await page.getByText("New product").click();
await picture("new-product");
await open("transfers", "Bank transfers");
await page.getByRole("table").getByRole("link").first().click();
await page.getByRole("heading", { name: /^Transfer / }).waitFor();
await picture("transfer");
await browser.close();
console.log("docs/images/handbook");
