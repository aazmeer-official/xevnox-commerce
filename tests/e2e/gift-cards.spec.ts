import { API, codeIn, email, expect, fill, HTTP_4XX, KILOHERTZ, linkIn, menu, staffPage, test, unique } from "./helpers";

test.use({ allowed: HTTP_4XX });
const austin = {
  "Full name": "Kim Doe",
  "Street address": "5 Main St",
  City: "Austin",
  "State or region": "TX",
  "ZIP or postal code": "78701",
};

test("gift card journey: create, activate, spend a part, spend the rest, refuse what cannot be spent", async ({
  page,
  browser,
  request,
}) => {
  test.setTimeout(120_000);
  const staff = await staffPage(browser, "kilohertz");
  /** Makes cards in the dashboard and returns their codes. */
  async function create(values: Record<string, string>, active = true): Promise<string> {
    await menu(staff, "Gift cards");
    await staff.getByText("New gift cards").click();
    await fill(staff, values);
    await staff.getByLabel("Can be used at once").setChecked(active);
    await staff.getByRole("button", { name: "Create gift cards" }).click();
    return (await staff.locator(".secret").first().textContent())!;
  }
  const showBalance = async (code: string) => {
    await page.goto(`${KILOHERTZ}/#/gift-cards`);
    await page.getByLabel("Code on your card").fill(code);
    await page.getByRole("button", { name: "Show balance" }).click();
  };
  const cardPage = async (code: string) => {
    await menu(staff, "Gift cards");
    await staff.getByRole("link", { name: code.slice(-4), exact: true }).click();
    await expect(staff.getByRole("heading", { name: `Gift card ending in ${code.slice(-4)}` })).toBeVisible();
  };
  /** Puts a light bar for $69.00 into the cart and goes to the last step of the checkout. */
  async function toPayment(mail: string, quantity = "1") {
    await page.goto(`${KILOHERTZ}/#/product/monitor-light-bar-l2`);
    await page.getByLabel("Quantity").fill(quantity);
    await page.getByRole("button", { name: "Add to cart" }).click();
    await page.getByRole("button", { name: "Check out" }).click();
    await page.getByLabel("Email").fill(mail);
    await fill(page, austin);
    await page.getByRole("button", { name: "Choose shipping" }).click();
  }
  const use = async (code: string) => {
    await page.getByLabel("Gift card code").fill(code);
    await page.getByRole("button", { name: "Use card" }).click();
  };

  const code = await create({ "Value of each card": "100" }, false);
  await test.step("a card that is not active yet pays for nothing", async () => {
    await showBalance(code);
    await expect(page.getByRole("alert")).toContainText("cannot be used");
    await cardPage(code);
    await staff.getByRole("button", { name: "Activate" }).click();
    await expect(staff.locator("dd", { hasText: "active" })).toBeVisible();
    await showBalance(code);
    await expect(page.getByRole("row", { name: /Balance/ })).toContainText("$100.00");
  });

  const mail = `gift-${unique()}@example.com`;
  await test.step("a small order spends a part of it, and no other payment is asked for", async () => {
    await toPayment(mail);
    await use(code);
    // 69.00 + 8% tax 5.52 + shipping 6.00 + 1 kg 1.00 = 81.52
    await expect(page.getByRole("row", { name: /^Gift card/ })).toContainText("-$81.52");
    await expect(page.getByRole("row", { name: /To pay/ })).toContainText("$0.00");
    await expect(page.getByRole("group", { name: "Payment" })).toHaveCount(0);
    await page.getByRole("button", { name: "Place order" }).click();
    await expect(page.getByRole("heading", { name: /Order #\d+ is confirmed/ })).toBeVisible();
    await showBalance(code);
    await expect(page.getByRole("row", { name: /Balance/ })).toContainText("$18.48");
  });

  await test.step("the next order takes the rest, and the customer pays the difference", async () => {
    await toPayment(mail);
    await use(code);
    await use(code); // The same card twice counts once.
    await expect(page.getByRole("row", { name: /^Gift card/ })).toHaveCount(1);
    await expect(page.getByRole("row", { name: /To pay/ })).toContainText("$63.04");
    await page.getByRole("button", { name: "Place order" }).click();
    await expect(page.getByRole("heading", { name: "Demo payment of $63.04" })).toBeVisible();
    // While the customer is paying, the rest is set aside for this order and cannot be spent twice.
    await cardPage(code);
    await expect(staff.getByRole("row", { name: /hold/ }).last()).toContainText("$0.00");
    await page.getByRole("button", { name: "Approve payment" }).click();
    await expect(page.getByRole("row", { name: /Of this with gift card/ })).toContainText("$18.48");
  });

  await test.step("used up, unknown, expired and cancelled cards are refused, and nobody learns why", async () => {
    await toPayment(mail);
    await use(code);
    await expect(page.getByRole("alert")).toContainText("no balance left");
    await use("AAAA-BBBB-CCCC-DDDD");
    await expect(page.getByRole("alert")).toContainText("cannot be used");
    const old = await create({ "Value of each card": "10" });
    await cardPage(old);
    // A date in the past is refused, so this one is set to end in two seconds.
    await staff.getByLabel("Expires").fill("2020-01-01T00:00");
    await staff.getByRole("button", { name: "Save date" }).click();
    await expect(staff.getByText("The expiry date has already passed")).toBeVisible();
    const token = await staff.evaluate(() => sessionStorage.getItem("xevnox-admin")!);
    const card = staff.url().split("/").at(-1);
    const end = { expiresAt: new Date(Date.now() + 2000).toISOString() };
    expect((await request.patch(`${API}/v1/admin/gift-cards/${card}`, { data: end, headers: { "x-admin-token": token } })).status()).toBe(
      200,
    );
    await expect(async () => {
      await staff.reload();
      await expect(staff.locator("dd", { hasText: "expired" })).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 15_000 });
    await use(old);
    await expect(page.getByRole("alert")).toContainText(/expired|cannot be used/);
    const void_ = await create({ "Value of each card": "10" });
    await cardPage(void_);
    await staff.getByRole("button", { name: "Cancel for good" }).click();
    await expect(staff.locator("dd", { hasText: "cancelled" })).toBeVisible();
    await use(void_);
    await expect(page.getByRole("alert")).toContainText("cannot be used");
  });
  await staff.context().close();
});

test("a gift card bought in the shop reaches somebody else by email, is saved in an account and gets a refund back", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const [buyer, friend] = [`buyer-${unique()}@example.com`, `friend-${unique()}@example.com`];
  await page.goto(`${KILOHERTZ}/#/gift-cards`);
  await page.getByRole("link", { name: "Buy a gift card" }).click();
  await page.getByLabel("Value").selectOption({ label: "$100" });
  await page.getByLabel("Send the code to").fill(friend);
  await page.getByLabel("Their name").fill("Robin");
  await page.getByLabel("A line from you").fill("For the new desk");
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page.getByText(`Goes to ${friend}`)).toBeVisible();
  await page.getByRole("button", { name: "Check out" }).click();
  await expect(page.getByText("There is nothing to ship.")).toBeVisible();
  await page.getByLabel("Email").fill(buyer);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("row", { name: /To pay/ })).toContainText("$100.00"); // Money is not taxed.
  await page.getByRole("button", { name: "Place order" }).click();
  await page.getByRole("button", { name: "Approve payment" }).click();
  await expect(page.getByRole("heading", { name: /Order #\d+ is confirmed/ })).toBeVisible();

  const gift = await email(friend, /A gift card for Kilohertz/);
  for (const part of ["Hello Robin", "100.00 USD", "For the new desk"]) expect(gift.text).toContain(part);
  const code = codeIn(gift);

  // The friend opens an account, saves the card and pays with it without typing the code again.
  const other = await (await browser.newContext()).newPage();
  await other.goto(`${KILOHERTZ}/#/account`);
  const signUp = other.locator("form", { hasText: "New here" });
  await fill(signUp, { Name: "Robin", Email: friend });
  await signUp.getByLabel(/^Password/).fill("a-long-password");
  await signUp.getByRole("button", { name: "Create account" }).click();
  await other.getByLabel("Add a card by its code").fill(code);
  await other.getByRole("button", { name: "Save card" }).click();
  await expect(other.getByRole("region", { name: "Gift cards" }).getByRole("row", { name: code.slice(-4) })).toContainText("$100.00");
  await other.goto(`${KILOHERTZ}/#/product/seven-port-hub-h7`);
  await other.getByRole("button", { name: "Add to cart" }).click();
  await other.getByRole("button", { name: "Check out" }).click();
  await fill(other, austin);
  await other.getByRole("button", { name: "Choose shipping" }).click();
  await other.getByLabel(new RegExp(`My gift card ending in ${code.slice(-4)}`)).check();
  // 59.00 + 4.72 tax + 6.00 + 1.00 = 70.72
  await expect(other.getByRole("row", { name: /To pay/ })).toContainText("$0.00");
  await other.getByRole("button", { name: "Place order" }).click();
  const heading = other.getByRole("heading", { name: /Order #\d+ is confirmed/ });
  await expect(heading).toBeVisible();
  const number = (await heading.textContent())!.match(/#(\d+)/)![1]!;

  // Cancelling puts the money back on the card, not into the air.
  const staff = await staffPage(browser, "kilohertz");
  await menu(staff, "Orders");
  await staff.getByRole("link", { name: `#${number}` }).click();
  await staff.getByRole("button", { name: "Cancel and refund" }).click();
  await expect(staff.locator("dd", { hasText: "cancelled" })).toBeVisible();
  await staff.context().close();
  await other.goto(`${KILOHERTZ}/#/account`);
  await other.reload();
  await expect(other.getByRole("region", { name: "Gift cards" }).getByRole("row", { name: code.slice(-4) })).toContainText("$100.00");
  expect((await email(friend, /was cancelled/)).text).toContain("returned to you");
  // The link of this store's emails works too, although the store routes by hash.
  await other.goto(linkIn(await email(friend, /confirmed/), "track"));
  await expect(other.getByRole("heading", { name: `Order #${number}` })).toBeVisible();
  await other.context().close();
});
