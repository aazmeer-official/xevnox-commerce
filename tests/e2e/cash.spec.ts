import type { Page } from "@playwright/test";
import { email, expect, fill, HTTP_4XX, menu, NUKKAR, staffPage, test, unique } from "./helpers";

test.use({ allowed: HTTP_4XX });

/** Orders one soap with cash on delivery and returns the order number. */
async function order(page: Page, mail: string, phone: string) {
  await page.goto(NUKKAR);
  await page.getByRole("link", { name: /Olive soap/ }).click();
  await page.getByRole("button", { name: "Put in basket" }).click();
  await page.getByRole("link", { name: "Basket (1)" }).click();
  await page.getByRole("link", { name: "Go to the counter" }).click();
  await fill(page, { Email: mail, Name: "Bilal", "Street and house": "9 Gali", City: "Lahore" });
  await page.getByLabel("Cash on delivery").check();
  await page.getByLabel("Phone number for the courier").fill(phone);
  await page.getByRole("button", { name: /^Pay PKR/ }).click();
  const heading = page.getByRole("heading", { name: /Order #\d+ is in/ });
  await expect(heading).toBeVisible();
  await expect(page.getByText("To pay in cash at your door")).toBeVisible();
  return (await heading.textContent())!.match(/#(\d+)/)![1]!;
}

test("cash on delivery: ordered without paying, sent, and paid when the courier brings the money", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const mail = `cash-${unique()}@example.com`;
  const number = await order(page, mail, `0300-${Date.now().toString().slice(-7)}`);
  const confirmed = await email(mail, /confirmed/);
  expect(confirmed.text).toMatch(/Please have .* ready in cash/);
  expect(confirmed.text).not.toContain("We received your payment");

  const staff = await staffPage(browser, "nukkar");
  await menu(staff, "Orders");
  await expect(staff.getByRole("row", { name: new RegExp(`#${number} `) })).toContainText("cash due");
  await staff.getByRole("link", { name: `#${number}` }).click();
  await staff.getByRole("button", { name: "Mark shipped" }).click();
  await staff.getByRole("button", { name: "Mark delivered" }).click();
  await expect(staff.locator("dd", { hasText: "delivered" })).toBeVisible(); // The page has loaded again.
  const received = staff.getByLabel(/Amount received/);
  await received.fill("1");
  await staff.getByRole("button", { name: "Cash received" }).click();
  await expect(staff.getByText(/is not what this order costs/)).toBeVisible();
  await received.fill((await staff.locator("dt", { hasText: "Cash to collect" }).locator("+ dd").textContent())!.replace(/[^\d.]/g, ""));
  await staff.getByRole("button", { name: "Cash received" }).click();
  await expect(staff.locator("dd", { hasText: /^paid$/ })).toBeVisible();
  await expect(staff.getByRole("button", { name: "Cash received" })).toHaveCount(0);
  await staff.context().close();
});

test("cash on delivery: a refused parcel is cancelled and nothing has to be refunded", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const mail = `cash-${unique()}@example.com`;
  const number = await order(page, mail, `0301-${Date.now().toString().slice(-7)}`);
  const staff = await staffPage(browser, "nukkar");
  await menu(staff, "Orders");
  await staff.getByRole("link", { name: `#${number}` }).click();
  await staff.getByRole("button", { name: "Mark shipped" }).click();
  await expect(staff.getByRole("button", { name: "Cancel order" })).toHaveCount(0);
  await staff.getByRole("button", { name: "Mark returned" }).click();
  await expect(staff.getByText(/there is no cash to expect/)).toBeVisible();
  await staff.getByRole("button", { name: "Cancel order" }).click();
  await expect(staff.locator("dd", { hasText: "never paid" })).toBeVisible();
  expect((await email(mail, /was cancelled/)).text).toContain("You have not paid anything");

  await menu(staff, "Settings");
  await expect(staff.getByText(/Customers can pay in cash when the parcel arrives, up to PKR\s10,000\.00, in PK/)).toBeVisible();
  await staff.context().close();
});
