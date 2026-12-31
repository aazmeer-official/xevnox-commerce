import { readFileSync } from "node:fs";
import { test as base, expect, type Page } from "@playwright/test";

export const credentials = JSON.parse(readFileSync(new URL("../../.demo/credentials.json", import.meta.url), "utf8")) as Record<
  string,
  { email: string; password: string }
>;
export const TAANA = "http://localhost:3000";
export const KILOHERTZ = "http://localhost:3001";
export const NUKKAR = "http://localhost:3002";
export const ADMIN = "http://localhost:4000/admin";

/** Fails any test in which a page throws or logs an error the test did not announce. */
export const test = base.extend<{ allowed: RegExp[] }>({
  allowed: [[], { option: true }],
  page: async ({ page, allowed }, use) => {
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() === "error" && !allowed.some((a) => a.test(m.text()))) problems.push(`console: ${m.text()}`);
    });
    await use(page);
    expect(problems).toEqual([]);
  },
});
export { expect };

export async function signInAdmin(page: Page, store: string) {
  await page.goto(ADMIN);
  await page.getByLabel("Email").fill(credentials[store]!.email);
  await page.getByLabel("Password").fill(credentials[store]!.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
}
export const unique = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
