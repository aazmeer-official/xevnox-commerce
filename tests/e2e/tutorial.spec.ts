import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, HTTP_4XX, NUKKAR, test, unique } from "./helpers";

test.use({ allowed: HTTP_4XX });

// A folder of a demo shop, because the server answers only to the addresses of those.
const outDir = fileURLToPath(new URL("../../examples/vanilla-js-store/dist/tutorial", import.meta.url));
/** Builds the shop from docs/guide/tutorial.md, from nothing but the code on that page. */
async function build() {
  const shop = fileURLToPath(new URL("../../examples/vanilla-js-store/", import.meta.url));
  const text = readFileSync(new URL("../../docs/guide/tutorial.md", import.meta.url), "utf8");
  // Inside the example, where the SDK is installed and .env.local has the address and the key of a store.
  const root = mkdtempSync(join(shop, ".tutorial-"));
  try {
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "index.html"), text.match(/^```html\n([\s\S]*?)^```/m)![1]!);
    for (const [, code, name] of text.matchAll(/^```ts\n(\/\/ (src\/\S+)\n[\s\S]*?)^```/gm)) writeFileSync(join(root, name!), code!);
    const { build } = await import(pathToFileURL(createRequire(join(shop, "package.json")).resolve("vite")).href);
    await build({ root, envDir: shop, configFile: false, logLevel: "error", base: "/tutorial/", build: { outDir, target: "es2022" } });
  } finally {
    rmSync(root, { recursive: true });
  }
}

test.afterAll(() => rmSync(outDir, { recursive: true, force: true }));
test("the shop from the tutorial sells something, paid at once and in cash", async ({ page }) => {
  test.setTimeout(90_000);
  await build();
  await page.goto(`${NUKKAR}/tutorial/`);
  const message = page.getByRole("status");
  const soap = page.getByRole("listitem").filter({ hasText: /^Olive soap/ });
  const buy = async (method: string) => {
    await soap.getByRole("button", { name: "Add to cart" }).click();
    await expect(page.locator("#cart")).toContainText("1 × Olive soap");
    await expect(page.getByText(/^To pay: PKR/)).toBeVisible();
    await page.getByLabel("Email").fill(`tutorial-${unique()}@example.com`);
    await page.getByLabel("Name", { exact: true }).fill("Sana");
    await page.getByLabel("Street and house").fill("12 Mall Road");
    await page.getByLabel("City").fill("Lahore");
    await page.getByLabel(method).check();
  };

  await buy("Simulated payment");
  await expect(page.getByLabel("Phone number for the courier")).toBeHidden();
  await page.getByRole("button", { name: "Order" }).click();
  await expect(message).toHaveText(/^Thank you! Order \d+ is paid\.$/);
  await expect(page.locator("#cart")).toBeEmpty();

  await buy("Cash on delivery");
  await page.getByLabel("Phone number for the courier").fill(`0302-${Date.now().toString().slice(-7)}`);
  await page.getByRole("button", { name: "Order" }).click();
  await expect(message).toHaveText(/^Order \d+ is on its way\. Please have PKR.* ready in cash\.$/);

  await buy("Bank transfer");
  await page.getByRole("button", { name: "Order" }).click();
  await expect(message).toContainText("IBAN");
  await page.reload();
  await expect(message).toHaveText("We are waiting for your payment.");
});
