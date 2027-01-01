import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import type { Page } from "@playwright/test";
import { buildApp, createPool } from "@xevnox/commerce-server";
import { stripeProvider } from "@xevnox/commerce-stripe";
import { fakeStripe } from "../../packages/server/test/fake-stripe";
import { API, expect, fill, KILOHERTZ, NUKKAR, TAANA, test, unique } from "./helpers";

/*
 * Card payments in every store. Stripe itself cannot be used without an account, so two stand-ins take its place: one for its API behind
 * a second server on the same demo data, and one for its script in the browser, which draws the form. Everything between them is real.
 */
const stripe = fakeStripe("whsec_test_only", `${unique()}_`);
const databaseUrl = readFileSync(new URL("../../.env.demo", import.meta.url), "utf8").match(/^DATABASE_URL=(.+)$/m)![1]!;
const pool = createPool(databaseUrl);
let server: Awaited<ReturnType<typeof buildApp>>;
let port: number;
test.beforeAll(async () => {
  const provider = stripeProvider({ secretKey: "sk_test_x", webhookSecret: stripe.webhookSecret, client: stripe.client });
  server = await buildApp({ pool, providers: [provider], corsOrigins: [TAANA, KILOHERTZ, NUKKAR], rateLimitMax: 10_000 });
  await server.app.listen({ port: 0, host: "127.0.0.1" });
  port = (server.app.server.address() as AddressInfo).port;
});
test.afterAll(async () => {
  await server.app.close();
  await pool.end();
});

const DECLINED = "4000000000000002";
const GOOD = "4242424242424242";
/** Draws a form like Stripe's. The number goes to "Stripe" through payAtStripe, and nowhere else. */
const SCRIPT = `window.Stripe = (key) => ({
  _registerWrapper() {}, registerAppInfo() {},
  elements({ clientSecret }) {
    const input = document.createElement("input");
    const label = document.createElement("label");
    label.append("Card number", input);
    const element = { mount: (box) => box.append(label), destroy: () => label.remove() };
    return { clientSecret, number: () => input.value, create: () => element, getElement: () => element };
  },
  async confirmPayment({ elements, confirmParams }) {
    const message = await window.payAtStripe(key, elements.clientSecret, elements.number(), confirmParams.return_url);
    return message ? { error: { message } } : { paymentIntent: { status: "succeeded" } };
  },
});`;
/** Leads this page to the server with Stripe, and collects what the page tells our side. */
async function withStripe(page: Page) {
  const seen = { keys: new Set<string>(), returnUrl: "", sent: "" };
  await page.route(`${API}/v1/**`, (route) => {
    const request = route.request();
    seen.sent += `${request.url()} ${request.postData() ?? ""}\n`;
    return route.continue({ url: request.url().replace(API, `http://127.0.0.1:${port}`) });
  });
  await page.route("https://js.stripe.com/**", (route) => route.fulfill({ contentType: "text/javascript", body: SCRIPT }));
  await page.exposeFunction("payAtStripe", (key: string, secret: string, number: string, returnUrl: string) => {
    seen.keys.add(key);
    seen.returnUrl = returnUrl;
    if (number !== GOOD) return "Your card was declined.";
    stripe.pay([...stripe.intents.values()].find((i) => i.client_secret === secret).id);
    return null;
  });
  return seen;
}
/** From the button that places the order to the confirmation. The amounts are whatever the store says, and the database has to agree. */
async function payByCard(page: Page, seen: Awaited<ReturnType<typeof withStripe>>, confirmed: RegExp) {
  await page.getByLabel("Card", { exact: true }).check();
  const order = page.getByRole("button", { name: /^(Pay|Place order)/ });
  await expect(order).toBeEnabled();
  // Stripe refuses our key. The customer learns what to do, not why, and can go on as soon as it works again.
  stripe.state.failCreate = Object.assign(new Error("Invalid API Key provided"), { statusCode: 401 });
  await order.click();
  await expect(page.getByText(/^This payment method does not work at the moment/)).toBeVisible();
  await expect(page.getByText("Invalid API Key")).toHaveCount(0);
  stripe.state.failCreate = null;
  await order.click();
  const form = page.getByRole("heading", { name: /^Pay .+ by card$/ });
  await expect(form).toBeVisible();
  const due = (await form.textContent())!.match(/^Pay (.+) by card$/)![1]!;
  const button = page.getByRole("button", { name: `Pay ${due}` });
  await page.getByLabel("Card number").fill(DECLINED);
  await button.click();
  await expect(page.getByText("Your card was declined.")).toBeVisible();

  // Somebody opens the address that Stripe returns to, with the words Stripe would use. Only the server's question to Stripe counts.
  await page.goto(`${seen.returnUrl}?payment_intent=pi_x&redirect_status=succeeded`);
  await expect(form).toBeVisible();
  await page.getByLabel("Card number").fill(GOOD);
  await button.click();
  const heading = page.getByRole("heading", { name: confirmed });
  await expect(heading).toBeVisible();
  const { rows } = await pool.query(
    "SELECT p.status, p.amount, o.total FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.provider='stripe' AND o.number=$1 ORDER BY p.created_at DESC LIMIT 1",
    [Number((await heading.textContent())!.match(/#(\d+)/)![1])],
  );
  const amount = Math.round(Number(due.replace(/[^\d.]/g, "")) * 100);
  expect(rows).toEqual([{ status: "succeeded", amount, total: amount }]);

  expect([...seen.keys]).toEqual(["pk_test_stand_in"]);
  expect(seen.sent).toContain('"provider":"stripe"');
  for (const number of [DECLINED, GOOD]) expect(seen.sent).not.toContain(number);
}

const lahore = { "Full name": "Sana Tariq", "Street and house number": "12 Mall Road", City: "Lahore" };
test.use({ allowed: /status of (4\d\d|503)/ });
test("Taana takes a card", async ({ page }) => {
  const seen = await withStripe(page);
  await page.goto(`${TAANA}/shop/check-tee`);
  await page.locator("label.choice", { hasText: "M" }).click();
  await page.getByRole("button", { name: "Add to bag" }).click();
  await page.getByRole("link", { name: "Open the bag" }).click();
  await page.getByRole("link", { name: "Go to checkout" }).click();
  await page.getByLabel("Email").fill("card@example.com");
  await fill(page, lahore);
  await payByCard(page, seen, /Order #\d+ is confirmed/);
});
test("Kilohertz takes a card", async ({ page }) => {
  const seen = await withStripe(page);
  await page.goto(`${KILOHERTZ}/#/product/seven-port-hub-h7`);
  await page.getByRole("button", { name: "Add to cart" }).click();
  await page.getByRole("button", { name: "Check out" }).click();
  await fill(page, { Email: "card@example.com", "Full name": "Kim Doe", "Street address": "5 Main St", City: "Austin" });
  await fill(page, { "State or region": "TX", "ZIP or postal code": "78701" });
  await page.getByRole("button", { name: "Choose shipping" }).click();
  await payByCard(page, seen, /Order #\d+ is confirmed/);
});
test("Nukkar takes a card", async ({ page }) => {
  const seen = await withStripe(page);
  await page.goto(`${NUKKAR}/#/item/olive-soap`);
  await page.getByRole("button", { name: "Put in basket" }).click();
  await page.getByRole("link", { name: "Basket (1)" }).click();
  await page.getByRole("link", { name: "Go to the counter" }).click();
  await fill(page, {
    Email: "card@example.com",
    Name: "Bilal",
    "Street and house": "9 Gali",
    City: "Lahore",
    "Postal code (optional)": "54000",
  });
  await payByCard(page, seen, /Order #\d+ is in/);
});
