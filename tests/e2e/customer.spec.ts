import { email, expect, fill, linkIn, menu, staffPage, TAANA, test, unique } from "./helpers";

// The second message comes from the test itself: it reads the invoice, and the frame of the invoice runs no scripts at all.
test.use({ allowed: /status of 4\d\d|Blocked script execution in 'about:srcdoc'/ });
const lahore = { "Full name": "Sana Tariq", "Street and house number": "12 Mall Road", City: "Lahore", "Postal code (optional)": "54000" };

test("customer journey: register, browse, pay, track, review, return, refund", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const id = unique();
  const mail = `buyer-${id}@example.com`;
  const staff = await staffPage(browser, "taana");
  /** Pieces of all sizes, as the dashboard shows them. Nothing may still be reserved. */
  const stock = async () => {
    await menu(staff, "Products");
    await staff.getByRole("link", { name: "Ajrak kurta", exact: true }).click();
    const sizes = staff.getByText(/Change stock \(now \d+, 0 reserved\)/);
    await expect(sizes).toHaveCount(3);
    return (await sizes.allTextContents()).reduce((n, text) => n + Number(text.match(/now (\d+)/)![1]), 0);
  };
  const before = await stock();

  await test.step("browse and fill the bag as a guest", async () => {
    await page.goto(TAANA);
    await page.getByRole("link", { name: "See all pieces" }).click();
    await page.getByRole("link", { name: /^tops/i }).click();
    await expect(page.getByRole("heading", { name: "tops" })).toBeVisible();
    await page.getByRole("link", { name: /Ajrak kurta/ }).click();
    const add = page.getByRole("button", { name: "Add to bag" });
    await expect(add).toBeDisabled();
    await page.locator("label.choice", { hasText: "M" }).click();
    await add.click();
    await page.getByRole("link", { name: "Open the bag" }).click();
    await page.getByRole("button", { name: "One more Ajrak kurta" }).click();
    await expect(page.getByLabel("Quantity of Ajrak kurta")).toHaveText("2");
    await expect(page.getByRole("link", { name: "Bag (2)" })).toBeVisible();
  });

  await test.step("the guest bag survives creating an account, and the email address is confirmed through its link", async () => {
    await page.getByRole("link", { name: "Account" }).click();
    await page.getByRole("button", { name: "Create an account" }).click();
    await page.getByLabel("Name").fill("Sana Tariq");
    await page.getByLabel("Email").fill(mail);
    await page.getByLabel(/Password/).fill("a-long-password");
    await page.getByRole("button", { name: "Create an account" }).click();
    await expect(page.getByRole("heading", { name: "Hello, Sana Tariq" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Bag (2)" })).toBeVisible();
    const verify = await email(mail, /Verify your email/);
    expect(verify.from).toContain("Taana");
    await page.goto(linkIn(verify, "verify-email"));
    await page.getByRole("button", { name: "Confirm email" }).click();
    await expect(page.getByRole("heading", { name: "Email confirmed" })).toBeVisible();
  });

  await test.step("a wrong discount code explains itself, a right one changes the total", async () => {
    await page.getByRole("link", { name: "Bag (2)" }).click();
    await page.getByLabel("Discount code").fill("NOPE");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Coupon not found" })).toBeVisible();
    await page.getByLabel("Discount code").fill("pehla10");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText("Code PEHLA10 is applied.")).toBeVisible();
    await page.getByRole("link", { name: "Go to checkout" }).click();
  });

  let number = "";
  await test.step("a declined payment can be repeated, and only the server's answer counts", async () => {
    await expect(page.getByLabel("Email")).toHaveValue(mail);
    await fill(page, lahore);
    // 2 x 7,800 - 10% = 14,040. Tax 18% = 2,527.20. Shipping 250 + 1 kg x 100 = 350. Total 16,917.20
    await page.getByRole("button", { name: "Pay PKR 16,917.20" }).click();
    await page.getByRole("button", { name: "Decline payment" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "declined" })).toBeVisible();
    await page.getByRole("button", { name: "Pay PKR 16,917.20" }).click();
    await page.getByRole("button", { name: "Approve payment" }).click();
    const heading = page.getByRole("heading", { name: /Order #\d+ is confirmed/ });
    await expect(heading).toBeVisible();
    number = (await heading.textContent())!.match(/#(\d+)/)![1]!;
    await expect(page.getByRole("link", { name: "Bag", exact: true })).toBeVisible();
    await page.reload(); // The confirmation page can be opened again.
    await expect(heading).toBeVisible();
    await page.getByRole("link", { name: "Account" }).click();
    const order = page.getByRole("region", { name: `Order ${number}` });
    await expect(order).toContainText("Being packed");
    await expect(order).toContainText("2 x Ajrak kurta - M");
  });

  await test.step("staff ship the order and give part of the money back", async () => {
    await menu(staff, "Orders");
    await staff.getByRole("link", { name: `#${number}` }).click();
    await fill(staff, { Carrier: "TCS", "Tracking number": "TCS-778" });
    await staff.getByRole("button", { name: "Mark shipped" }).click();
    await expect(staff.getByText("shipped, TCS, TCS-778")).toBeVisible();
    await staff.getByLabel(/^Amount/).fill("917.20");
    await staff.getByRole("button", { name: "Refund", exact: true }).click();
    await expect(staff.getByText("partially refunded")).toBeVisible();
    await staff.getByRole("button", { name: "Mark delivered" }).click();
    await expect(staff.getByText("delivered, TCS, TCS-778")).toBeVisible();
    expect(await stock()).toBe(before - 2);
    await menu(staff, "Activity");
    await expect(staff.getByRole("cell", { name: "refund.requested" }).first()).toBeVisible();
  });

  await test.step("the link in the email opens the order without an account", async () => {
    const guest = await (await browser.newContext()).newPage();
    await guest.goto(linkIn(await email(mail, /has shipped/), "track"));
    await expect(guest.getByRole("heading", { name: `Order #${number}` })).toBeVisible();
    await expect(guest.getByText("TCS-778")).toBeVisible();
    await expect(guest.getByText("PKR 917.20 refunded")).toBeVisible();
    await guest.context().close();
  });

  await test.step("the customer writes a review and sends one piece back", async () => {
    await page.goto(`${TAANA}/shop/ajrak-kurta`);
    await page.getByText("Write a review").click();
    await page.getByLabel("In a few words").fill(`Wears like paper ${id}`);
    await page.getByRole("button", { name: "Publish review" }).click();
    await expect(page.getByText("Your review is online.")).toBeVisible();
    await expect(page.getByRole("heading", { name: `Wears like paper ${id}` })).toBeVisible();

    await page.getByRole("link", { name: "Account" }).click();
    await page.getByRole("link", { name: `Order #${number}` }).click();
    await page.getByRole("button", { name: "Invoice" }).click();
    await expect(page.frameLocator("iframe").getByRole("heading", { name: `Invoice ${number}` })).toBeVisible();
    await page.getByText("Send something back").click();
    await page.getByLabel(/How many of Ajrak kurta/).selectOption("1");
    await page.getByLabel("What is wrong with it").fill("Too long for me");
    await page.getByRole("button", { name: "Ask for a return" }).click();
    await expect(page.getByRole("heading", { name: "We are looking at your request" })).toBeVisible();
  });

  await test.step("staff accept it, receive it, restock it and refund it", async () => {
    await menu(staff, "Overview");
    await staff.getByRole("link", { name: /returns to decide/ }).click();
    await staff
      .getByRole("row", { name: new RegExp(`#${number}`) })
      .getByRole("link", { name: /^R\d+/ })
      .click();
    await staff.getByRole("button", { name: "Save and tell the customer" }).click();
    await staff.getByLabel(/1 x Ajrak kurta/).check();
    await staff.getByRole("button", { name: "Mark as received" }).click();
    // One of two: 7,800 less 10% plus 18% tax.
    await expect(staff.getByLabel(/^Refund/)).toHaveValue("8283.60");
    await staff.getByRole("button", { name: "Refund", exact: true }).click();
    await expect(staff.locator("dd").filter({ hasText: "refunded" })).toBeVisible();
    expect(await stock()).toBe(before - 1);
    await staff.context().close();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Refunded" })).toBeVisible();
    await expect(page.getByText("PKR 9,200.80 refunded")).toBeVisible();
    await email(mail, /Return #\d+: Refunded/);
  });
});

test("a file is sold without an address, and downloaded by a guest through the email", async ({ page }) => {
  const mail = `sewer-${unique()}@example.com`;
  await page.goto(`${TAANA}/shop/ajrak-kurta-pattern`);
  await page.getByRole("button", { name: "Add to bag" }).click();
  await expect(page.getByRole("link", { name: "Bag (1)" })).toBeVisible();
  await page.goto(`${TAANA}/checkout`);
  await expect(page.getByText("There is nothing to ship.")).toBeVisible();
  await page.getByLabel("Email").fill(mail);
  await page.getByRole("button", { name: /^Pay PKR/ }).click();
  await page.getByRole("button", { name: "Approve payment" }).click();
  await expect(page.getByText("Your files are ready.")).toBeVisible();
  await page.goto(linkIn(await email(mail, /confirmed/), "track"));
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("kurta-pattern.pdf");
  const { readFile } = await import("node:fs/promises");
  expect((await readFile(await file.path())).subarray(0, 5).toString()).toBe("%PDF-");
  await expect(page.getByText("4 downloads left")).toBeVisible();
});

test("a bank transfer waits for staff, and the open page notices when the money is confirmed", async ({ page, browser }) => {
  const mail = `transfer-${unique()}@example.com`;
  await page.goto(`${TAANA}/shop/loom-end-tote`);
  await page.getByRole("button", { name: "Add to bag" }).click();
  await expect(page.getByRole("link", { name: "Bag (1)" })).toBeVisible();
  await page.goto(`${TAANA}/checkout`);
  await page.getByLabel("Email").fill(mail);
  await fill(page, lahore);
  await page.getByLabel("Bank transfer").check();
  await page.getByRole("button", { name: /^Pay PKR/ }).click();
  // 2,200 - 15% = 1,870 + 18% tax + 350 shipping
  await expect(page.getByRole("heading", { name: "Send PKR 2,556.60" })).toBeVisible();
  const reference = (await page.getByText(/^BT-/).textContent())!;
  await page.reload(); // The instructions come back.
  await expect(page.getByText(reference)).toBeVisible();
  expect((await email(mail, /How to pay/)).text).toContain(reference);

  const staff = await staffPage(browser, "taana");
  await staff.getByRole("link", { name: /bank transfers? to check/ }).click();
  await staff.getByRole("link", { name: reference }).click();
  await fill(staff, { "Bank's transaction number": `FT-${unique()}` });
  await staff.getByLabel(/Amount on your bank statement/).fill("2000");
  await staff.getByRole("button", { name: "The money has arrived" }).click();
  await expect(staff.getByRole("status")).toContainText(/amount/i); // Not what was asked for, so nothing happens.
  await staff.getByLabel(/Amount on your bank statement/).fill("2556.60");
  await staff.getByRole("button", { name: "The money has arrived" }).click();
  await expect(staff.getByRole("row", { name: new RegExp(reference) })).toContainText("succeeded");
  await staff.context().close();
  await expect(page.getByRole("heading", { name: /Order #\d+ is confirmed/ })).toBeVisible({ timeout: 15_000 });
});

test("money for a checkout that the customer had left becomes one order", async ({ page, browser }) => {
  const mail = `late-${unique()}@example.com`;
  const order = async () => {
    await page.goto(`${TAANA}/checkout`);
    await page.getByLabel("Email").fill(mail);
    await fill(page, lahore);
    await page.getByLabel("Bank transfer").check();
    await page.getByRole("button", { name: /^Pay PKR/ }).click();
    await expect(page.getByRole("heading", { name: /^Send PKR/ })).toBeVisible();
    return (await page.getByText(/^BT-/).textContent())!;
  };
  await page.goto(`${TAANA}/shop/loom-end-tote`);
  await page.getByRole("button", { name: "Add to bag" }).click();
  await expect(page.getByRole("link", { name: "Bag (1)" })).toBeVisible();
  const first = await order();
  const second = await order(); // Begins again, although the money for the first one is already on its way.
  expect(second).not.toBe(first);

  const staff = await staffPage(browser, "taana");
  await menu(staff, "Bank transfers");
  await staff.getByLabel("Reference or email").fill(first);
  await staff.getByRole("button", { name: "Show" }).click();
  await expect(staff.getByRole("row", { name: new RegExp(second) })).toHaveCount(0);
  await expect(staff.getByRole("row", { name: new RegExp(first) })).toContainText("cancelled");
  await staff.getByRole("link", { name: first }).click();
  await expect(staff.getByText(/The goods are not reserved any more/)).toBeVisible();
  await expect(staff.getByText("The money did not arrive")).toHaveCount(0);
  await staff.getByLabel(/Amount on your bank statement/).fill("2556.60");
  await fill(staff, { "Bank's transaction number": `FT-${unique()}` });
  await staff.getByRole("button", { name: "The money has arrived" }).click();
  const row = staff.getByRole("row", { name: new RegExp(first) });
  await expect(row).toContainText("succeeded");
  await expect(row.getByRole("link", { name: /^#\d+$/ })).toBeVisible();
  await expect(staff.getByRole("row", { name: new RegExp(second) })).toContainText("cancelled");
  await staff.context().close();

  await expect(page.getByRole("heading", { name: "This checkout is cancelled" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/No payment has reached us/)).toBeVisible();
  await expect(page.getByText(/Have you paid already\? Then you get an email/)).toBeVisible();
  await email(mail, /Order #\d+/);
});

test("a forgotten password is replaced through the link in the email", async ({ page }) => {
  const mail = `reset-${unique()}@example.com`;
  await page.goto(`${TAANA}/account`);
  await page.getByRole("button", { name: "Create an account" }).click();
  await fill(page, { Name: "Forgetful", Email: mail });
  await page.getByLabel(/Password/).fill("the-first-password");
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.getByRole("button", { name: "Forgotten password" }).click();
  await page.getByLabel("Email").fill(mail);
  await page.getByRole("button", { name: "Send reset link" }).click();
  const link = linkIn(await email(mail, /Reset your/), "reset-password");
  await page.goto(link);
  await page.getByLabel(/New password/).fill("the-second-password");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByRole("heading", { name: "Password changed" })).toBeVisible();
  await page.goto(link); // The link works only once.
  await page.getByLabel(/New password/).fill("the-third-password");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /invalid|expired/i })).toBeVisible();
  await page.goto(`${TAANA}/account`);
  for (const [password, works] of [
    ["the-first-password", false],
    ["the-second-password", true],
  ] as const) {
    await page.getByLabel("Email").fill(mail);
    await page.getByLabel(/Password/).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(
      works ? page.getByRole("heading", { name: "Hello, Forgetful" }) : page.getByRole("alert").filter({ hasText: "Invalid" }),
    ).toBeVisible();
  }
});
