import { readFileSync } from "node:fs";
import { API, expect, HTTP_4XX, test, unique } from "./helpers";

test.use({ allowed: HTTP_4XX });
const token = /^PLATFORM_TOKEN=(.+)$/m.exec(readFileSync(new URL("../../.env.demo", import.meta.url), "utf8"))![1]!;

test("platform journey: a plan, an account, a store that works, and a suspension", async ({ page, request }) => {
  const id = unique();
  page.on("dialog", (d) => d.accept(d.type() === "prompt" ? `TX-${id}` : undefined));
  const menu = (name: string) => page.getByRole("navigation").getByRole("link", { name }).click();
  await page.goto(`${API}/platform`);
  await page.getByLabel("Platform token").fill("wrong");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("status")).toContainText("platform token");
  await page.getByLabel("Platform token").fill(token);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await menu("Plans");
  await page.getByText("New plan").click();
  await page.getByLabel("Short name").fill(`plan-${id}`.toLowerCase());
  await page.getByLabel("Name", { exact: true }).fill(`Starter ${id}`);
  await page.getByLabel("Price per month").fill("2500");
  await page.getByLabel("Stores", { exact: true }).fill("1");
  await page.getByRole("button", { name: "Create plan" }).click();
  await expect(page.getByRole("row", { name: `Starter ${id}` })).toContainText("2,500.00");

  await menu("Accounts");
  await page.getByText("New account").click();
  await page.getByLabel("Name", { exact: true }).fill(`Noor ${id}`);
  await page.getByLabel("Email", { exact: true }).fill(`noor-${id}@example.com`);
  await page.getByLabel("Plan").selectOption({ label: `Starter ${id}, PKR 2,500.00` });
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: `Noor ${id}` })).toBeVisible();

  const open = async () => {
    await page.getByText("New store", { exact: true }).click();
    await page.getByLabel("Name", { exact: true }).fill(`Ceramics ${id}`);
    await page.getByLabel("Email of the owner").fill(`noor-${id}@example.com`);
    await page.getByLabel("First password").fill("a-long-password");
    await page.getByRole("button", { name: "Create store" }).click();
  };
  await open();
  const publicKey = await page.locator(".secret").first().innerText();
  const shop = () => request.get(`${API}/v1/store`, { headers: { "x-api-key": publicKey } });
  expect((await (await shop()).json()).name).toBe(`Ceramics ${id}`);
  await open();
  await expect(page.getByRole("status")).toContainText("The plan allows 1 stores");

  const stores = page.getByRole("region", { name: "Stores" });
  await stores.getByRole("button", { name: "Suspend" }).click();
  await expect(stores).toContainText("by you");
  expect((await shop()).status()).toBe(403);
  await stores.getByRole("button", { name: "Activate" }).click();
  await expect(stores).toContainText("active");
  expect((await shop()).status()).toBe(200);

  await page.getByRole("button", { name: "Paid" }).click();
  await expect(page.getByRole("region", { name: "Invoices" })).toContainText(`TX-${id}`);
  await menu("Log");
  await expect(page.getByRole("region", { name: "Log" })).toContainText("invoice.paid");
});
