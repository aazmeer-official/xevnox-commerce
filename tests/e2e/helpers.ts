import { readFileSync } from "node:fs";
import { type Browser, test as base, expect, type Locator, type Page } from "@playwright/test";

export const credentials = JSON.parse(readFileSync(new URL("../../.demo/credentials.json", import.meta.url), "utf8")) as Record<
  string,
  { email: string; password: string; giftCard: string }
>;
export const TAANA = "http://localhost:3000";
export const KILOHERTZ = "http://localhost:3001";
export const NUKKAR = "http://localhost:3002";
export const API = "http://localhost:4000";
export const ADMIN = `${API}/admin`;
/** Answers such as "wrong code" are 4xx, and browsers log those as errors. */
export const HTTP_4XX = /status of 4\d\d/;

/** Fails any test in which a page throws or logs an error the test did not announce. */
export const test = base.extend<{ allowed: RegExp | undefined }>({
  allowed: [undefined, { option: true }],
  page: async ({ page, allowed }, use) => {
    const problems: string[] = [];
    page.on("pageerror", (e) => {
      // WebKit's words for a page that Next.js was loading ahead when the visitor went on to another one. Nothing is missing then.
      if (/_rsc=\S+ due to access control checks/.test(e.message)) return;
      problems.push(`page error: ${e.message}`);
    });
    page.on("console", (m) => {
      if (m.type() === "error" && !allowed?.test(m.text())) problems.push(`console: ${m.text()}`);
    });
    await use(page);
    expect(problems).toEqual([]);
  },
});
export { expect };
export const unique = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Fills several fields by their labels. */
export async function fill(where: Page | Locator, values: Record<string, string>) {
  for (const [label, value] of Object.entries(values)) await where.getByLabel(label, { exact: true }).fill(value);
}

// ---- Dashboard ----
export async function signInAdmin(page: Page, store: string, who = credentials[store]!, first = "Overview") {
  await page.goto(ADMIN);
  await fill(page, { Email: who.email, Password: who.password });
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: first, level: 1 })).toBeVisible();
}
/** Staff work in a browser session of their own. Questions such as "really refund?" are answered with yes. */
export async function staffPage(browser: Browser, store: string) {
  const page = await (await browser.newContext()).newPage();
  page.on("dialog", (d) => d.accept());
  await signInAdmin(page, store);
  return page;
}
/** Opens a page of the dashboard. The old page stays until the new one has loaded, so wait for its heading. */
export async function menu(page: Page, name: string) {
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true }).click();
  await expect(page.getByRole("heading", { name, level: 1, exact: true })).toBeVisible();
}

// ---- Emails, as they really arrived over SMTP ----
interface Mail {
  to: string;
  from: string;
  subject: string;
  text: string;
}
export async function email(to: string, subject: RegExp): Promise<Mail> {
  let found: Mail | undefined;
  await expect
    .poll(
      async () => {
        const all = (await (await fetch(`http://localhost:8025/messages?to=${encodeURIComponent(to)}`)).json()) as Mail[];
        found = all.find((m) => subject.test(m.subject));
        return !!found;
      },
      { message: `an email to ${to} about ${subject}`, timeout: 20_000 },
    )
    .toBe(true);
  return found!;
}
export const linkIn = (mail: Mail, path: string): string => {
  const url = mail.text.match(new RegExp(`http\\S+/${path}\\?token=\\S+`))?.[0];
  if (!url) throw new Error(`No ${path} link in:\n${mail.text}`);
  return url;
};
/** The code of a gift card email. */
export const codeIn = (mail: Mail): string => {
  const code = mail.text.match(/^[A-Z0-9]{4}(?:-[A-Z0-9]{4})+$/m)?.[0];
  if (!code) throw new Error(`No code in:\n${mail.text}`);
  return code;
};
