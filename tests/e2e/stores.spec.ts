import { readFileSync } from "node:fs";
import { expect, KILOHERTZ, NUKKAR, signInAdmin, TAANA, test, unique } from "./helpers";

const HTTP_4XX = [/status of 4\d\d/];

test.describe("Taana, the Next.js store", () => {
  test.use({ allowed: HTTP_4XX });
  test("customer browses, buys, sees the order; staff ships and refunds it", async ({ page, browser }) => {
    const email = `buyer-${unique()}@example.com`;
    await page.goto(TAANA);
    await page.getByRole("link", { name: "See all pieces" }).click();
    await page.getByRole("link", { name: /tops/i }).click();
    await expect(page.getByRole("heading", { name: "tops" })).toBeVisible();
    await page.getByRole("link", { name: /Ajrak kurta/ }).click();

    // Variant, quantity
    const add = page.getByRole("button", { name: "Add to bag" });
    await expect(add).toBeDisabled();
    await page.locator("label.choice", { hasText: "M" }).click();
    await add.click();
    await page.getByRole("link", { name: "Open the bag" }).click();
    await page.getByRole("button", { name: "One more Ajrak kurta" }).click();
    await expect(page.getByLabel("Quantity of Ajrak kurta")).toHaveText("2");
    await expect(page.getByRole("link", { name: "Bag (2)" })).toBeVisible();

    // The guest bag survives creating an account
    await page.getByRole("link", { name: "Account" }).click();
    await page.getByRole("button", { name: "Create an account" }).click();
    await page.getByLabel("Name").fill("Sana Tariq");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel(/Password/).fill("a-long-password");
    await page.getByRole("button", { name: "Create an account" }).click();
    await expect(page.getByRole("heading", { name: "Hello, Sana Tariq" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Bag (2)" })).toBeVisible();

    // Coupon: a wrong one explains itself, a right one changes the total
    await page.getByRole("link", { name: "Bag (2)" }).click();
    await page.getByLabel("Discount code").fill("NOPE");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Coupon not found" })).toBeVisible();
    await page.getByLabel("Discount code").fill("pehla10");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText("Code PEHLA10 is applied.")).toBeVisible();
    await page.getByRole("link", { name: "Go to checkout" }).click();

    // 2 x 7,800 - 10% = 14,040. Tax 18% = 2,527.20. Shipping 250 + 1 kg x 100 = 350. Total 16,917.20
    await expect(page.getByLabel("Email")).toHaveValue(email);
    await page.getByLabel("Full name").fill("Sana Tariq");
    await page.getByLabel("Street and house number").fill("12 Mall Road");
    await page.getByLabel("City").fill("Lahore");
    await page.getByLabel("Postal code").fill("54000");
    await page.getByRole("button", { name: "Pay PKR 16,917.20" }).click();

    // A declined payment can be retried without losing the reservation
    await page.getByRole("button", { name: "Decline payment" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "declined" })).toBeVisible();
    await page.getByRole("button", { name: "Approve payment" }).click();
    const heading = page.getByRole("heading", { name: /Order #\d+ is confirmed/ });
    await expect(heading).toBeVisible();
    const number = (await heading.textContent())!.match(/#(\d+)/)![1]!;
    await expect(page.getByRole("link", { name: "Bag", exact: true })).toBeVisible();
    await page.reload(); // The confirmation page can be opened again.
    await expect(heading).toBeVisible();

    await page.getByRole("link", { name: "Account" }).click();
    const order = page.getByRole("region", { name: `Order ${number}` });
    await expect(order).toContainText("Being packed");
    await expect(order).toContainText("2 x Ajrak kurta - M");

    // Staff side, in a separate browser session
    const staff = await (await browser.newContext()).newPage();
    await signInAdmin(staff, "taana");
    await staff.getByRole("link", { name: "Orders" }).click();
    await staff.getByRole("link", { name: `#${number}` }).click();
    await staff.getByLabel("Carrier").fill("TCS");
    await staff.getByLabel("Tracking number").fill("TCS-778");
    await staff.getByRole("button", { name: "Mark shipped" }).click();
    await expect(staff.getByText("shipped, TCS, TCS-778")).toBeVisible();
    await staff.getByLabel(/Amount/).fill("917.20");
    await staff.getByRole("button", { name: "Refund", exact: true }).click();
    await expect(staff.getByText("partially refunded")).toBeVisible();
    await staff.getByRole("link", { name: "Products" }).click();
    await staff.getByRole("link", { name: "Ajrak kurta" }).click();
    await expect(staff.getByLabel(/Change stock \(now 7, 0 reserved\)/)).toBeVisible();
    await staff.getByRole("link", { name: "Activity" }).click();
    await expect(staff.getByRole("cell", { name: "refund.requested" }).first()).toBeVisible();
    await staff.context().close();

    await page.reload();
    await expect(order).toContainText("On its way");
    await expect(order).toContainText("PKR 917.20 refunded");
    await expect(order).toContainText("TCS-778");
  });

  test("a product edited by staff shows up on the cached storefront through the webhook", async ({ page, browser }) => {
    const title = `Khadi trousers ${unique()}`;
    await page.goto(`${TAANA}/shop/khadi-trousers`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Khadi trousers");
    const staff = await (await browser.newContext()).newPage();
    await signInAdmin(staff, "taana");
    await staff.getByRole("link", { name: "Products" }).click();
    await staff.getByRole("link", { name: /Khadi trousers/ }).click();
    await staff.getByLabel("Title").first().fill(title);
    await staff.getByRole("button", { name: "Save product" }).click();
    await expect(staff.getByText("Product saved")).toBeVisible();
    // The page is cached for 60 seconds, so only the webhook can explain a change this fast.
    await expect(async () => {
      await page.reload();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title, { timeout: 500 });
    }).toPass({ timeout: 15_000 });
    await staff.getByRole("link", { name: "Webhooks" }).click();
    await expect(staff.getByRole("cell", { name: "product.updated" }).last()).toBeVisible();
    await expect(staff.getByRole("cell", { name: "delivered" }).first()).toBeVisible();
    await staff.context().close();
  });

  test("sold-out sizes cannot be chosen and unknown pages say so", async ({ page }) => {
    await page.goto(`${TAANA}/shop/warp-overshirt`);
    await expect(page.locator("label.choice", { hasText: "M" }).locator("input")).toBeDisabled();
    const response = await page.goto(`${TAANA}/shop/no-such-thing`);
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "This page is not here" })).toBeVisible();
  });
});

test("Kilohertz, the React store: compare, buy a variant with a coupon", async ({ page }) => {
  await page.goto(KILOHERTZ);
  await expect(page.getByRole("row")).toHaveCount(8);
  await expect(page.getByRole("row", { name: /Pocket earbuds/ })).toContainText("Out of stock");
  await page.getByLabel("Only what is in stock").check();
  await expect(page.getByRole("row", { name: /Pocket earbuds/ })).toHaveCount(0);
  await page.getByRole("link", { name: /desk/ }).click();
  await page.getByRole("link", { name: /Low-profile keyboard/ }).click();
  await page.getByLabel("Switch").selectOption({ label: "Tactile, $134.00" });
  await page.getByRole("button", { name: "Add to cart" }).click();
  await page.getByLabel(/Quantity of/).selectOption("2");
  await expect(page.getByText("Subtotal $268.00")).toBeVisible();
  await page.getByRole("button", { name: "Check out" }).click();
  for (const [label, value] of [
    ["Email", "k@example.com"],
    ["Full name", "Kim Doe"],
    ["Street address", "5 Main St"],
    ["City", "Austin"],
    ["ZIP or postal code", "78701"],
  ] as const)
    await page.getByLabel(label).fill(value);
  await page.getByRole("button", { name: "Choose shipping" }).click();
  // Over $150 ground is free. Next day costs $24.
  await page.getByLabel(/Next day/).check();
  await page.getByLabel("Discount code").fill("DESK15");
  await page.getByRole("button", { name: "Apply" }).click();
  // 268 - 15% = 227.80, tax 8% = 18.22, shipping 24
  await expect(page.getByRole("row", { name: /To pay/ })).toContainText("$270.02");
  await page.getByRole("button", { name: "Place order" }).click();
  await page.getByRole("button", { name: "Approve payment" }).click();
  await expect(page.getByRole("heading", { name: /Order #\d+ is confirmed/ })).toBeVisible();
  await page.goto(`${KILOHERTZ}/#/product/pocket-earbuds-e3`);
  await expect(page.getByRole("button", { name: "Out of stock" })).toBeDisabled();
});

test("Nukkar, the plain JavaScript store: search, buy, order history", async ({ page }) => {
  await page.goto(NUKKAR);
  await expect(page.getByRole("status").first()).toHaveText("8 things on the shelf");
  await page.getByLabel("Find").fill("coconut");
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await page.reload(); // Filters live in the address.
  await expect(page.getByLabel("Find")).toHaveValue("coconut");
  await page.getByLabel("Find").fill("");
  await page.getByLabel("Kind").selectOption("handmade");
  await expect(page.getByRole("listitem")).toHaveCount(3);
  await page.getByRole("link", { name: /Olive soap/ }).click();
  await page.getByLabel("How many").fill("5");
  await page.getByRole("button", { name: "Put in basket" }).click();
  await expect(page.getByText("Olive soap is in your basket.")).toBeVisible();

  await page.getByRole("link", { name: "Your orders" }).click();
  const signUp = page.locator("form", { hasText: "Open an account" });
  await signUp.getByLabel("Name").fill("Bilal");
  await signUp.getByLabel("Email").fill(`n-${unique()}@example.com`);
  await signUp.getByLabel(/Password/).fill("a-long-password");
  await signUp.getByRole("button", { name: "Open account" }).click();
  await expect(page.getByText("Nothing yet.")).toBeVisible();
  await page.getByRole("link", { name: "Basket (5)" }).click();
  await page.getByRole("link", { name: "Go to the counter" }).click();
  for (const [label, value] of [
    ["Street and house", "9 Gali"],
    ["City", "Lahore"],
    ["Postal code", "54000"],
  ] as const)
    await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByLabel("Discount code").fill("KHATA");
  await page.getByRole("button", { name: "Apply" }).click();
  // 5 x 280 = 1,400 - 100 + delivery 150 + 50 for 600 g
  await page.getByRole("button", { name: "Pay PKR 1,500" }).click();
  await expect(page.getByRole("heading", { name: /Order #\d+ is in/ })).toBeVisible();
  await page.getByRole("link", { name: "Your orders" }).click();
  await expect(page.getByRole("listitem")).toContainText(["5 x Olive soap, being packed"]);
});

test.describe("admin", () => {
  test.use({ allowed: HTTP_4XX });
  test("manages products, images, staff roles, keys and webhooks", async ({ page, browser }) => {
    const id = unique();
    page.on("dialog", (d) => d.accept());
    await signInAdmin(page, "nukkar");
    await page.getByRole("link", { name: "Products" }).click();
    await page.getByText("New product").click();
    // Markup in a title must stay text.
    for (const [label, value] of [
      ["Title", `<img src=x onerror=alert(1)> ${id}`],
      ["SKU", `S-${id}`],
      ["Price (PKR)", "12.50"],
      ["Stock", "3"],
    ] as const)
      await page.getByLabel(label, { exact: true }).fill(value);
    await page.getByRole("button", { name: "Create product" }).click();
    await expect(page.getByRole("heading", { name: `<img src=x onerror=alert(1)> ${id}` })).toBeVisible();
    await page.getByLabel(/PNG, JPEG/).setInputFiles({
      name: "p.webp",
      mimeType: "image/webp",
      buffer: readFileSync(new URL("../../examples/assets/olive-soap.webp", import.meta.url)),
    });
    await page.getByRole("button", { name: "Upload image" }).click();
    await expect(page.locator("figure img")).toHaveCount(1);
    await expect.poll(() => page.locator("figure img").evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(800);
    await page.getByLabel("Price", { exact: true }).first().fill("15.75");
    await page.getByLabel(/Change stock/).fill("4");
    await page.getByRole("button", { name: "Save variant" }).click();
    await expect(page.getByLabel(/now 7, 0 reserved/)).toBeVisible();

    await page.getByRole("link", { name: "Staff" }).click();
    await page.getByLabel("Email").fill(`help-${id}@example.com`);
    await page.getByLabel(/First password/).fill("a-long-password");
    await page.getByRole("button", { name: "Add person" }).click();
    await expect(page.getByRole("cell", { name: `help-${id}@example.com` })).toBeVisible();
    const helper = await (await browser.newContext()).newPage();
    await helper.goto("http://localhost:4000/admin");
    await helper.getByLabel("Email").fill(`help-${id}@example.com`);
    await helper.getByLabel("Password").fill("a-long-password");
    await helper.getByRole("button", { name: "Sign in" }).click();
    await expect(helper.getByRole("heading", { name: "Orders" })).toBeVisible();
    await expect(helper.getByRole("link", { name: "Settings" })).toHaveCount(0);
    await helper.context().close();

    await page.getByRole("link", { name: "API keys" }).click();
    await page.getByLabel("Name").fill(`key ${id}`);
    await page.getByRole("button", { name: "Create key" }).click();
    await expect(page.locator(".secret")).toHaveText(/^pk_/);
    await page
      .getByRole("row", { name: `key ${id}` })
      .getByRole("button", { name: "Revoke" })
      .click();
    await expect(page.getByRole("row", { name: `key ${id}` })).toContainText("revoked");

    await page.getByRole("link", { name: "Webhooks" }).click();
    await page.getByLabel("Address that receives the events").fill("http://localhost:9/none");
    await page.getByLabel("coupon.created").check();
    await page.getByRole("button", { name: "Add webhook" }).click();
    await expect(page.locator(".secret")).toHaveText(/^whsec_/);
    await page.getByRole("link", { name: "Discounts" }).click();
    await page.getByLabel("Code or title").fill(`C${id}`);
    await page.getByLabel("Percent or amount").fill("5");
    await page.getByRole("button", { name: "Create discount" }).click();
    await expect(page.getByRole("cell", { name: `C${id.toUpperCase()}` })).toBeVisible();
    await page.getByRole("link", { name: "Webhooks" }).click();
    await expect(async () => {
      await page.reload();
      await expect(page.getByRole("cell", { name: /ECONNREFUSED/ })).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 15_000 });
    await page.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText("No webhooks yet.")).toBeVisible();

    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByLabel("Low stock at").fill("6");
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Settings saved")).toBeVisible();
    await page.getByRole("link", { name: "My account" }).click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  });
});
