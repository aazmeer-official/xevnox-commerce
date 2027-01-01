import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { ADMIN, API, credentials, email, expect, fill, HTTP_4XX, menu, signInAdmin, staffPage, test, unique } from "./helpers";

test.use({ allowed: HTTP_4XX });

test("admin journey: products, stock, people, promotions, analytics, reports", async ({ page }) => {
  test.setTimeout(120_000);
  const id = unique();
  page.on("dialog", (d) => d.accept());
  await signInAdmin(page, "nukkar");

  await test.step("a product with an image, a price and stock", async () => {
    await menu(page, "Products");
    await page.getByText("New product").click();
    // Markup in a title must stay text.
    await fill(page, { Title: `<img src=x onerror=alert(1)> ${id}`, SKU: `S-${id}`, "Price (PKR)": "12.50", Stock: "3" });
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
  });
  const product = page.url();

  await test.step("stock in a second place", async () => {
    await menu(page, "Stock locations");
    await page.getByLabel("Name").fill(`Store room ${id}`);
    await page.getByRole("button", { name: "Add location" }).click();
    await expect(page.getByRole("cell", { name: `Store room ${id}` })).toBeVisible();
    await page.goto(product);
    await page.getByText("Stock of Default by location, and every change").click();
    await page.getByLabel("Pieces").fill("2");
    await page.getByRole("combobox", { name: "To", exact: true }).selectOption({ label: `Store room ${id}` });
    await page.getByRole("button", { name: "Move stock" }).click();
    await expect(page.getByText("Stock moved")).toBeVisible();
    await page.getByText("Stock of Default by location, and every change").click();
    await expect(page.getByRole("region", { name: "Stock by location" }).getByRole("row", { name: `Store room ${id}` })).toContainText("2");
  });

  await test.step("a category with one below it", async () => {
    await menu(page, "Categories");
    for (const [name, above] of [
      [`Outside ${id}`, "no other category"],
      [`Garden ${id}`, `Outside ${id}`],
    ] as const) {
      await page.getByText("New category").click();
      await page.getByLabel("Name").fill(name);
      await page.getByLabel("Below").selectOption({ label: above });
      await page.getByRole("button", { name: "Create category" }).click();
      await expect(page.getByRole("link", { name })).toBeVisible();
    }
    await page.goto(product);
    await page.getByLabel("Category").fill(`Garden ${id}`);
    await page.getByRole("button", { name: "Save product" }).click();
    await menu(page, "Categories");
    await expect(page.getByRole("row", { name: `Outside ${id}` })).toContainText("01"); // None directly, one below.
    await page.getByRole("link", { name: `Outside ${id}` }).click();
    await page.getByRole("button", { name: "Delete category" }).click();
    await expect(page.getByRole("status")).toContainText("still used");
  });

  await test.step("a collection", async () => {
    await menu(page, "Collections");
    await page.getByText("New collection").click();
    await page.getByLabel("Title").fill(`Picks ${id}`);
    await page.getByRole("button", { name: "Create collection" }).click();
    await page.getByLabel("Title, tag or SKU").fill("mug");
    await page.getByRole("button", { name: "Search" }).click();
    await page.getByRole("button", { name: "Add" }).click();
    await expect(page.getByRole("region", { name: "Products in this collection" })).toContainText("Enamel mug");
  });

  await test.step("a customer is found, looked at, blocked and let in again", async () => {
    await menu(page, "Customers");
    await page.getByLabel("Name or email").fill("bilal@example.com");
    await page.getByRole("button", { name: "Search" }).click();
    await page.getByRole("link", { name: "Bilal Aslam" }).click();
    await expect(page.getByRole("region", { name: "Latest orders" })).toContainText("#1001");
    await page.getByRole("button", { name: "Block and sign out" }).click();
    await expect(page.locator("dd", { hasText: "disabled" })).toBeVisible();
    await page.getByRole("button", { name: "Allow signing in again" }).click();
    await expect(page.locator("dd", { hasText: "disabled" })).toHaveCount(0);
  });

  await test.step("a promotion with rules", async () => {
    await menu(page, "Discounts");
    await page.getByLabel("Code or title").fill(`C${id}`);
    await page.getByLabel("Type").selectOption("fixed");
    await page.getByLabel("Percent or amount").fill("50");
    await page.getByLabel("Minimum spend").fill("500");
    await page.getByRole("button", { name: "Create discount" }).click();
    const row = page.getByRole("row", { name: new RegExp(`C${id}`, "i") });
    await expect(row).toContainText("PKR 50");
    await row.getByRole("link", { name: "Change" }).click();
    await expect(page.getByRole("heading", { name: new RegExp(`C${id}`, "i") })).toBeVisible();
    await page.getByLabel("Total uses").fill("10");
    await page.getByRole("button", { name: "Save discount" }).click();
    await expect(page.getByText("Discount saved")).toBeVisible();
    await menu(page, "Discounts");
    await expect(row).toContainText("max 10 uses");
  });

  await test.step("analytics and a report as CSV, with the same numbers", async () => {
    await menu(page, "Overview");
    const tiles = page.locator(".tiles");
    await expect(tiles).toContainText("Gross revenue");
    const net = (await tiles.locator("div", { hasText: "Net revenue" }).locator("b").textContent())!;
    await menu(page, "Reports");
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download as CSV" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^sales-.*\.csv$/);
    const lines = readFileSync(await file.path(), "utf8")
      .trim()
      .split("\r\n");
    const last = lines.at(-1)!.split(",");
    expect(last[0]).toBe(today);
    expect(Number(last.at(-1))).toBe(Number(net.replace(/[^\d.-]/g, "")));
    for (const title of ["Inventory", "Customers", "Gift cards"]) {
      await page.getByLabel("Report").selectOption({ label: title });
      await page.getByRole("button", { name: "Show" }).click();
      await expect(page.getByRole("heading", { name: title, level: 2 })).toBeVisible();
    }
  });

  await test.step("keys, webhooks, plugins and settings", async () => {
    await menu(page, "API keys");
    await page.getByLabel("Name").fill(`key ${id}`);
    await page.getByRole("button", { name: "Create key" }).click();
    await expect(page.locator(".secret")).toHaveText(/^pk_/);
    const key = page.getByRole("row", { name: `key ${id}` });
    await key.getByRole("button", { name: "Revoke" }).click();
    await expect(key).toContainText("revoked");

    await menu(page, "Webhooks");
    await page.getByLabel("Address that receives the events").fill("http://localhost:9/none");
    await page.getByLabel("coupon.created").check();
    await page.getByRole("button", { name: "Add webhook" }).click();
    await expect(page.locator(".secret")).toHaveText(/^whsec_/);
    await page.getByRole("button", { name: "Send a test" }).click();
    await expect(async () => {
      await page.reload();
      await expect(page.getByRole("cell", { name: /ECONNREFUSED/ })).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 15_000 });
    await page.getByRole("button", { name: "New secret" }).click();
    await expect(page.getByText(/The old one works until/)).toBeVisible();
    await page.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText("No webhooks yet.")).toBeVisible();

    await menu(page, "Plugins");
    await expect(page.getByRole("row", { name: /smtp/ })).toContainText("email");
    await menu(page, "Settings");
    await page.getByLabel("Low stock at").fill("6");
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Settings saved")).toBeVisible();
    await menu(page, "Reconciliation");
    await page.getByLabel("Provider").selectOption("mock");
    await page.getByRole("button", { name: "Compare now" }).click();
    await expect(page.locator("dd", { hasText: "completed" })).toBeVisible();
    await expect(page.getByText("No differences.")).toBeVisible();
  });

  await menu(page, "My account");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("staff journey: a role sees and does its own work, and the server refuses everything else", async ({ page, browser, request }) => {
  const id = unique();
  const owner = await staffPage(browser, "taana");
  await menu(owner, "Staff");
  await owner.getByText("New role, or change one of your own").click();
  await owner.getByLabel(/^Name, for example/).fill(`packer-${id}`);
  for (const right of ["orders:read", "orders:fulfil"]) await owner.getByLabel(right, { exact: true }).check();
  await owner.getByRole("button", { name: "Save role" }).click();
  await expect(owner.getByText("Role saved")).toBeVisible();
  const person = { email: `packer-${id}@example.com`, password: "a-long-password", giftCard: "" };
  await owner.getByLabel("Email").fill(person.email);
  await owner.getByLabel(/First password/).fill(person.password);
  await owner.getByRole("combobox", { name: "Role", exact: true }).selectOption(`packer-${id}`);
  await owner.getByRole("button", { name: "Add person" }).click();
  await expect(owner.getByRole("cell", { name: person.email })).toBeVisible();

  await signInAdmin(page, "taana", person, "Orders");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link")).toHaveText(["Orders", "Returns", "My account"]);
  await page.goto(`${ADMIN}#settings`); // Typing the address of another page leads back to the own one.
  await expect(page.getByRole("heading", { name: "Orders", level: 1 })).toBeVisible();

  await page.getByLabel("Fulfilment").selectOption("unfulfilled");
  await page.getByRole("button", { name: "Show" }).click();
  await page
    .getByRole("row", { name: /unfulfilled/ })
    .first()
    .getByRole("link")
    .click();
  await expect(page.getByRole("heading", { name: /^Order #/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Refund", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancel and refund" })).toHaveCount(0);
  await page.getByLabel("Carrier").fill("Leopards");
  await page.getByRole("button", { name: "Mark shipped" }).click();
  await expect(page.getByText("shipped, Leopards")).toBeVisible();

  // Hidden buttons are not protection. The same person asks the server directly.
  const order = page.url().split("/").at(-1)!;
  const token = await page.evaluate(() => sessionStorage.getItem("xevnox-admin")!);
  const ask = async (method: string, path: string, data?: object) =>
    (
      await request.fetch(`${API}/v1/admin${path}`, { method, data, headers: { "x-admin-token": token, "idempotency-key": `e2e-${id}` } })
    ).status();
  expect(await ask("GET", `/orders/${order}`)).toBe(200);
  for (const [method, path, data] of [
    ["POST", `/orders/${order}/refunds`, { amount: 100 }],
    ["PATCH", `/orders/${order}`, { status: "cancelled" }],
    ["POST", "/gift-cards", { amount: 1000 }],
    ["GET", "/customers", undefined],
    ["GET", "/payments", undefined],
    ["PATCH", "/settings", { name: "Mine" }],
    ["POST", "/staff", { email: "x@example.com", password: "a-long-password", role: "owner" }],
    ["PUT", `/roles/packer-${id}`, { permissions: ["staff:write"] }],
    ["GET", "/reports/sales", undefined],
  ] as const)
    expect([path, await ask(method, path, data)]).toEqual([path, 403]);

  // Removed people are out at once, also in a page that is still open.
  await owner
    .getByRole("row", { name: new RegExp(person.email) })
    .getByRole("button", { name: "Remove" })
    .click();
  await expect(owner.getByRole("cell", { name: person.email })).toHaveCount(0);
  await owner.context().close();
  expect(await ask("GET", `/orders/${order}`)).toBe(401);
  await nav.getByRole("link", { name: "Returns" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

/** What an authenticator app shows, `later` periods of 30 seconds from now. */
function appCode(key: string, later = 0) {
  const bits = [...key.replace(/\s/g, "")].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + later));
  const secret = Buffer.from(bits.match(/.{8}/g)!.map((b) => Number.parseInt(b, 2)));
  const mac = createHmac("sha1", secret).update(counter).digest();
  return String((mac.readUInt32BE(mac[19]! & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
test("two-step sign-in: set up with a phone, sign in with a code, confirm a sensitive change, lose the phone", async ({
  page,
  browser,
}) => {
  const id = unique();
  const owner = await staffPage(browser, "kilohertz");
  await menu(owner, "Staff");
  const person = { email: `second-${id}@example.com`, password: "a-long-password", giftCard: "" };
  await owner.getByLabel("Email").fill(person.email);
  await owner.getByLabel(/First password/).fill(person.password);
  await owner.getByRole("combobox", { name: "Role", exact: true }).selectOption("owner");
  await owner.getByRole("button", { name: "Add person" }).click();
  await expect(owner.getByRole("cell", { name: person.email })).toBeVisible();

  // The demo lets everybody decide. Here the server's answer says what a live server would.
  await page.route("**/v1/admin/me", async (route) => {
    const response = await route.fetch();
    const me = await response.json();
    await route.fulfill({ response, json: me.mfa ? { ...me, mfa: { ...me.mfa, required: true } } : me });
  });
  await signInAdmin(page, "kilohertz", person, "My account");
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveText(["My account"]);
  await expect(page.getByText("Your role can move money or hand out rights")).toBeVisible();
  await page.getByRole("button", { name: "Set up" }).click();
  await expect.poll(() => page.getByRole("img", { name: /QR code/ }).evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(20);
  const key = await page.locator("code").first().innerText();
  await page.getByLabel("Code").fill("000000");
  await page.getByRole("button", { name: "Switch on" }).click();
  await expect(page.getByText("This code is not right")).toBeVisible();
  await page.getByLabel("Code").fill(appCode(key));
  await page.getByRole("button", { name: "Switch on" }).click();
  await expect(page.locator(".codes li")).toHaveCount(10);
  const recovery = await page.locator(".codes li").first().innerText();
  await page.getByRole("button", { name: "I have kept them" }).click();
  await expect(page.getByText("On. You have 10 recovery codes left.")).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await fill(page, { Email: person.email, Password: person.password });
  await page.getByRole("button", { name: "Sign in" }).click();
  const second = page.getByLabel("Code from your app, or a recovery code");
  await second.fill("000000");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("This code is not right or was used already")).toBeVisible();
  await second.fill(appCode(key, 1));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Second step" })).toBeHidden();

  // As after a quarter of an hour: the first answer asks who is there, and the same change is then made without typing it again.
  let asked = false;
  await page.route("**/v1/admin/api-keys", async (route) => {
    if (asked || route.request().method() !== "POST") return route.continue();
    asked = true;
    return route.fulfill({ status: 403, json: { error: { code: "REAUTH_REQUIRED", message: "Please confirm" } } });
  });
  await menu(page, "API keys");
  await page.getByLabel("Name").fill(`key-${id}`);
  await page.getByRole("button", { name: "Create key" }).click();
  const dialog = page.getByRole("dialog", { name: "Confirm that it is you" });
  await fill(dialog, { Password: "wrong", "Code from your app, or a recovery code": recovery });
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await expect(dialog.getByText("Password is incorrect")).toBeVisible();
  await fill(dialog, { Password: person.password });
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("cell", { name: `key-${id}`, exact: true })).toBeVisible();

  await menu(owner, "My account");
  await menu(owner, "Staff");
  await owner
    .getByRole("row", { name: new RegExp(person.email) })
    .getByRole("button", { name: "Phone is lost" })
    .click();
  await expect(owner.getByRole("row", { name: new RegExp(person.email) }).getByRole("cell", { name: "off", exact: true })).toBeVisible();
  await menu(page, "My account"); // It is the only page of somebody who has to set it up, and its buttons need a living session.
  await page.getByRole("button", { name: "New recovery codes" }).click();
  await expect(page.getByRole("heading", { name: "Sign in", level: 1 })).toBeVisible();
});

test("somebody who forgot the password gets back in with the email", async ({ page }) => {
  const who = credentials.taana!;
  await page.goto(ADMIN);
  await page.getByRole("button", { name: "Forgotten password" }).click();
  await page.getByLabel("Email").fill(who.email);
  await page.getByRole("button", { name: "Send link" }).click();
  await expect(page.getByRole("status")).toContainText("a link is on its way");
  const mail = await email(who.email, /dashboard password/);
  await page.goto(/http\S+#reset\S+/.exec(mail.text)![0]);
  await page.reload(); // Only the part after the "#" is different, and people open it in a new tab.
  await page.getByLabel("New password").fill(who.password); // The same again, because the other tests use it too.
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByRole("status")).toContainText("Your password is changed");
  await signInAdmin(page, "taana");
  await menu(page, "Emails");
  await page.getByLabel("To").fill(who.email);
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page.getByRole("region", { name: "Emails" })).toContainText("staff password reset");
});
