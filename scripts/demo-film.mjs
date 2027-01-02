// Takes the pictures of the short film in the README: an order with cash on delivery, from the shop to the cash in the dashboard.
//   pnpm demo:setup && pnpm build:examples && node scripts/demo.mjs --production    in one window
//   node scripts/demo-film.mjs <folder>                                             in another. Needs ffmpeg
import { execFileSync } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";
import { root } from "./files.mjs";

const out = resolve(process.argv[2] ?? ".film");
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const { nukkar } = JSON.parse(await readFile(`${root}.demo/credentials.json`, "utf8"));
const size = { width: 1000, height: 625 };
const browser = await chromium.launch();
const shop = await browser.newPage({ viewport: size });
const staff = await browser.newPage({ viewport: size });
const title = await browser.newPage({ viewport: { width: size.width, height: 55 } });
const frames = [];
/** One picture with a line of text below it, shown for some seconds. */
async function frame(page, text, seconds = 2.2) {
  const name = String(frames.length).padStart(2, "0");
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: join(out, `${name}-page.png`) });
  await title.setContent(
    `<body style="margin:0;background:#11182f;color:#fff;font:500 21px/55px Inter,system-ui,sans-serif;padding-left:24px">${text}</body>`,
  );
  await title.screenshot({ path: join(out, `${name}-text.png`) });
  execFileSync("ffmpeg", [
    ...["-y", "-loglevel", "error", "-i", join(out, `${name}-page.png`), "-i", join(out, `${name}-text.png`)],
    ...["-filter_complex", "vstack", join(out, `${name}.png`)],
  ]);
  frames.push(`file '${name}.png'\nduration ${seconds}`);
}
await staff.goto("http://localhost:4000/admin");
await staff.getByLabel("Email").fill(nukkar.email);
await staff.getByLabel("Password").fill(nukkar.password);
await staff.getByRole("button", { name: "Sign in" }).click();
await staff.getByRole("heading", { name: "Overview", level: 1 }).waitFor();

await shop.goto("http://localhost:3002");
await shop.getByRole("link", { name: /Olive soap/ }).waitFor();
await frame(shop, "Your own design. This demo shop is plain JavaScript.");
await shop.getByRole("link", { name: /Olive soap/ }).click();
await shop.getByRole("button", { name: "Put in basket" }).waitFor();
await frame(shop, "The server knows the price and the stock.", 1.6);
await shop.getByRole("button", { name: "Put in basket" }).click();
await shop.getByRole("link", { name: "Basket (1)" }).click();
await shop.getByRole("link", { name: "Go to the counter" }).click();
for (const [label, value] of [
  ["Email", "bilal@example.com"],
  ["Name", "Bilal Ahmed"],
  ["Street and house", "House 9, Street 4"],
  ["City", "Lahore"],
])
  await shop.getByLabel(label, { exact: true }).fill(value);
await shop.getByLabel("Cash on delivery").check();
await shop.getByLabel("Phone number for the courier").fill("0300 1234567");
await shop.getByLabel("Cash on delivery").scrollIntoViewIfNeeded();
await frame(shop, "Cash on delivery is built in. No bank, no payment provider.", 2.6);
await shop.getByRole("button", { name: /^Pay PKR/ }).click();
const heading = shop.getByRole("heading", { name: /Order #\d+ is in/ });
await heading.waitFor();
await shop.evaluate(() => scrollTo(0, 0));
await frame(shop, "Ordered. Nothing is paid yet, and the shop knows it.");
const number = (await heading.textContent()).match(/#(\d+)/)[1];

await staff.getByRole("link", { name: "Orders" }).first().click();
await staff.getByRole("row", { name: new RegExp(`#${number} `) }).waitFor();
await frame(staff, "The dashboard shows which cash is still out.");
await staff.getByRole("link", { name: `#${number}` }).click();
await staff.getByRole("button", { name: "Mark shipped" }).click();
await staff.getByRole("button", { name: "Mark delivered" }).click();
await staff.locator("dd", { hasText: "delivered" }).waitFor();
const received = staff.getByLabel(/Amount received/);
await received.fill((await staff.locator("dt", { hasText: "Cash to collect" }).locator("+ dd").textContent()).replace(/[^\d.]/g, ""));
await received.scrollIntoViewIfNeeded();
await frame(staff, "The courier brings the cash. A wrong amount is refused.", 2.6);
await staff.getByRole("button", { name: "Cash received" }).click();
await staff.locator("dd", { hasText: /^paid$/ }).waitFor();
await staff.evaluate(() => scrollTo(0, 0));
await frame(staff, "Paid. npx xevnox create my-store", 3);
await browser.close();

await writeFile(join(out, "frames.txt"), `${frames.join("\n")}\nfile '${String(frames.length - 1).padStart(2, "0")}.png'\n`);
const ffmpeg = (...args) => execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-i", "frames.txt", ...args], { cwd: out });
ffmpeg("-vf", "fps=5,scale=800:-1", "-c:v", "libwebp_anim", "-quality", "72", "-loop", "0", "demo.webp");
ffmpeg("-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-crf", "20", "-movflags", "+faststart", "demo.mp4");
console.log(`${frames.length} pictures, demo.webp and demo.mp4 in ${out}`);
