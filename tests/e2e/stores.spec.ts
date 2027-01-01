import { email, expect, fill, HTTP_4XX, KILOHERTZ, linkIn, menu, NUKKAR, staffPage, TAANA, test, unique } from "./helpers";

test.describe("Taana, the Next.js store", () => {
  test.use({ allowed: HTTP_4XX });
  test("a product edited by staff shows up on the cached storefront through the webhook", async ({ page, browser }) => {
    const title = `Khadi trousers ${unique()}`;
    await page.goto(`${TAANA}/shop/khadi-trousers`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Khadi trousers");
    const staff = await staffPage(browser, "taana");
    await menu(staff, "Products");
    await staff.getByRole("link", { name: /Khadi trousers/ }).click();
    await staff.getByLabel("Title").first().fill(title);
    await staff.getByRole("button", { name: "Save product" }).click();
    await expect(staff.getByText("Product saved")).toBeVisible();
    // The page is cached for 60 seconds, so only the webhook can explain a change this fast.
    await expect(async () => {
      await page.reload();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title, { timeout: 500 });
    }).toPass({ timeout: 15_000 });
    await menu(staff, "Webhooks");
    await expect(staff.getByRole("cell", { name: "product.updated" }).first()).toBeVisible();
    await expect(staff.getByRole("cell", { name: "delivered" }).first()).toBeVisible();
    await staff.context().close();
  });
  test("search, collections and sold-out sizes", async ({ page }) => {
    await page.goto(`${TAANA}/shop`);
    await page.getByRole("searchbox", { name: "Search" }).fill("shawl");
    await page.getByRole("button", { name: "Find" }).click();
    await expect(page.getByRole("heading", { name: "Results for shawl" })).toBeVisible();
    await expect(page.locator(".pairs a")).toHaveCount(1);
    await page.goto(TAANA);
    await page.getByRole("link", { name: /Indigo and madder/ }).click();
    await expect(page.getByRole("heading", { name: "Indigo and madder", level: 1 })).toBeVisible();
    await expect(page.locator(".pairs a")).toHaveCount(3);
    await page.goto(`${TAANA}/shop/warp-overshirt`);
    await expect(page.locator("label.choice", { hasText: "M" }).locator("input")).toBeDisabled();
    const response = await page.goto(`${TAANA}/shop/no-such-thing`);
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "This page is not here" })).toBeVisible();
  });
});

test.describe("Kilohertz, the React store", () => {
  test.use({ allowed: HTTP_4XX });
  test("compare, buy a variant with a coupon, change the mind on the payment page", async ({ page }) => {
    await page.goto(KILOHERTZ);
    await expect(page.getByRole("row")).toHaveCount(8);
    await expect(page.getByRole("row", { name: /Pocket earbuds/ })).toContainText("Out of stock");
    await page.getByLabel("Only what is in stock").check();
    await expect(page.getByRole("row", { name: /Pocket earbuds/ })).toHaveCount(0);
    await page.getByRole("searchbox", { name: "Search" }).fill("keyboard");
    await page.getByRole("searchbox", { name: "Search" }).press("Enter");
    await expect(page.getByRole("heading", { name: "Results for keyboard" })).toBeVisible();
    await page.getByRole("link", { name: /Low-profile keyboard/ }).click();
    await page.getByLabel("Switch").selectOption({ label: "Tactile, $134.00" });
    await page.getByRole("button", { name: "Add to cart" }).click();
    await page.getByLabel(/Quantity of/).selectOption("2");
    await expect(page.getByText("Subtotal $268.00")).toBeVisible();
    await page.getByRole("button", { name: "Check out" }).click();
    const details = { Email: "k@example.com", "Full name": "Kim Doe", "Street address": "5 Main St", City: "Austin" };
    await fill(page, { ...details, "State or region": "TX", "ZIP or postal code": "78701" });
    await page.getByRole("button", { name: "Choose shipping" }).click();
    // Over $150 ground is free. Next day costs $24.
    await page.getByLabel(/Next day/).check();
    await page.getByLabel("Discount code").fill("DESK15");
    await page.getByRole("button", { name: "Apply" }).click();
    // 268 - 15% = 227.80, tax 8% = 18.22, shipping 24
    await expect(page.getByRole("row", { name: /To pay/ })).toContainText("$270.02");
    await page.getByRole("button", { name: "Place order" }).click();
    await expect(page.getByRole("heading", { name: "Demo payment of $270.02" })).toBeVisible();

    // Back to the cart instead of paying: the reserved pieces are still theirs, and a new order replaces the open one.
    await page.goto(`${KILOHERTZ}/#/cart`);
    await page.getByLabel(/Quantity of/).selectOption("1");
    await expect(page.getByText("Subtotal $134.00")).toBeVisible();
    await page.getByRole("button", { name: "Check out" }).click();
    await fill(page, { ...details, "State or region": "OR", "ZIP or postal code": "97201" });
    await page.getByRole("button", { name: "Choose shipping" }).click();
    await page.getByLabel(/Next day/).check();
    // 134 - 15% = 113.90, no sales tax in Oregon, shipping 24
    await expect(page.getByRole("row", { name: /To pay/ })).toContainText("$137.90");
    await page.getByRole("button", { name: "Place order" }).click();
    await page.getByRole("button", { name: "Approve payment" }).click();
    await expect(page.getByRole("heading", { name: /Order #\d+ is confirmed/ })).toBeVisible();
    await page.goto(`${KILOHERTZ}/#/product/pocket-earbuds-e3`);
    await expect(page.getByRole("button", { name: "Out of stock" })).toBeDisabled();
  });
  test("an account: confirm the email, forget the password, keep addresses, take the data along, leave", async ({ page }) => {
    const mail = `dana-${unique()}@example.com`;
    await page.goto(`${KILOHERTZ}/#/account`);
    const signUp = page.locator("form", { hasText: "New here" });
    await fill(signUp, { Name: "Dana", Email: mail });
    await signUp.getByLabel(/^Password/).fill("the-first-password");
    await signUp.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("heading", { name: "Hello, Dana" })).toBeVisible();
    await page.goto(linkIn(await email(mail, /Verify your email/), "verify-email"));
    await page.getByRole("button", { name: "Confirm email" }).click();
    await expect(page.getByRole("heading", { name: "Email confirmed" })).toBeVisible();
    await page.getByRole("link", { name: "Go to your account" }).click();
    await expect(page.getByText("is not confirmed yet")).toHaveCount(0);

    await page.getByText("Add an address").click();
    const form = page.locator("form", { hasText: "Save address" });
    await fill(form, {
      "Full name": "Dana Ruiz",
      "Street address": "5 Main St",
      City: "Austin",
      "State or region": "TX",
      "ZIP or postal code": "78701",
    });
    await form.getByRole("button", { name: "Save address" }).click();
    await expect(page.getByRole("row", { name: /Dana Ruiz/ })).toContainText("Used first");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download my data" }).click();
    const { readFile } = await import("node:fs/promises");
    expect(await readFile(await (await download).path(), "utf8")).toContain("5 Main St");

    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await page.getByText("I forgot my password").click();
    await page.getByLabel("Email of your account").fill(mail);
    await page.getByRole("button", { name: "Send a link" }).click();
    await page.goto(linkIn(await email(mail, /Reset your/), "reset-password"));
    await page.getByLabel("New password").fill("the-second-password");
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByRole("heading", { name: "Password changed" })).toBeVisible();
    await page.getByRole("link", { name: "Sign in" }).last().click();
    const signIn = page.locator("form", { hasText: "Sign in" }).first();
    await fill(signIn, { Email: mail, Password: "the-second-password" });
    await signIn.getByRole("button", { name: "Sign in" }).click();
    await page.getByText("Delete my account").click();
    await page.getByLabel("Your password").fill("wrong");
    await page.getByRole("button", { name: "Delete for good" }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await page.getByLabel("Your password").fill("the-second-password");
    await page.getByRole("button", { name: "Delete for good" }).click();
    await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
  });
});

test.describe("Nukkar, the plain JavaScript store", () => {
  test.use({ allowed: HTTP_4XX });
  test("search, buy with a voucher, follow the order, bring something back", async ({ page, browser }) => {
    test.setTimeout(90_000);
    const mail = `n-${unique()}@example.com`;
    await page.goto(NUKKAR);
    await expect(page.getByRole("status").first()).toHaveText("9 things on the shelf");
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
    await fill(signUp, { Name: "Bilal", Email: mail });
    await signUp.getByLabel(/Password/).fill("a-long-password");
    await signUp.getByRole("button", { name: "Open account" }).click();
    await expect(page.getByText("Nothing yet.")).toBeVisible();

    const staff = await staffPage(browser, "nukkar");
    await menu(staff, "Gift cards");
    await staff.getByText("New gift cards").click();
    await staff.getByLabel("Value of each card").fill("400");
    await staff.getByRole("button", { name: "Create gift cards" }).click();
    const code = (await staff.locator(".secret").textContent())!;

    await page.getByRole("link", { name: "Basket (5)" }).click();
    await page.getByRole("link", { name: "Go to the counter" }).click();
    await fill(page, { "Street and house": "9 Gali", City: "Lahore", "Postal code": "54000" });
    await page.getByLabel("Discount code").fill("KHATA");
    await page.getByLabel("Discount code").press("Enter"); // Applies the code. It does not place the order.
    // 5 x 280 = 1,400 - 100 + delivery 150 + 50 for 600 g
    await expect(page.getByRole("button", { name: "Pay PKR 1,500" })).toBeVisible();
    await page.getByLabel("Voucher code").fill(code);
    await page.getByLabel("Voucher code").press("Enter");
    await expect(page.getByRole("button", { name: "Pay PKR 1,100" })).toBeVisible();
    await page.getByRole("button", { name: "Leave it out" }).click();
    await expect(page.getByRole("button", { name: "Pay PKR 1,500" })).toBeVisible();
    await page.getByLabel("Voucher code").fill(code);
    await page.getByRole("button", { name: "Use voucher" }).click();
    await page.getByRole("button", { name: "Pay PKR 1,100" }).click();
    const heading = page.getByRole("heading", { name: /Order #\d+ is in/ });
    await expect(heading).toBeVisible();
    const number = (await heading.textContent())!.match(/#(\d+)/)![1]!;

    await menu(staff, "Orders");
    await staff.getByRole("link", { name: `#${number}` }).click();
    await expect(staff.getByRole("row", { name: /Gift card ending in/ })).toContainText("PKR 400");
    await staff.getByRole("button", { name: "Mark shipped" }).click();
    await staff.getByRole("button", { name: "Mark delivered" }).click();
    await expect(staff.locator("dd", { hasText: "delivered" })).toBeVisible();
    await staff.context().close();

    await page.getByRole("link", { name: "Your orders" }).click();
    await expect(page.getByRole("listitem").first()).toContainText("5 x Olive soap, delivered");
    await page.goto(linkIn(await email(mail, /was delivered/), "track"));
    await expect(page.getByRole("heading", { name: `Order #${number}` })).toBeVisible();
    await page.getByText("Bring something back").click();
    await page.getByLabel("How many: Olive soap").fill("2");
    await page.getByLabel("What is wrong with it").fill("Two were broken");
    await page.getByRole("button", { name: "Ask for a return" }).click();
    await expect(page.getByText(/Return \d+: 2 x Olive soap, we are looking at it/)).toBeVisible();
  });
});
