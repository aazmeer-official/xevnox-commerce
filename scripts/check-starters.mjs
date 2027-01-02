// Makes a project from every template exactly as a developer would: packed packages, an empty folder, a real installation. Then it builds it,
// starts it and buys something in a real browser. Nothing in a generated project is repaired by this script.
// Usage: STARTER_DATABASE_URL=postgres://user:password@127.0.0.1:5432/ node scripts/check-starters.mjs [--one | --npm] [nextjs react typescript]
// With --one the projects are made by "xevnox create" and need only the package "xevnox".
// --npm does the same with the version that is on npm, and with nothing from here.
// The databases starter_<template> are deleted and made again. Needs "pnpm build" first, and the ports 3000 and 4000.
import { spawn, spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import pg from "../packages/server/node_modules/pg/lib/index.js";
import { root, shell } from "./files.mjs";

const base = process.env.STARTER_DATABASE_URL ?? "postgres://xev:xev@127.0.0.1:5432/";
// Different package managers, so that each of them is tried at least once.
const PM = { nextjs: "npm", react: "pnpm", typescript: "npm" };
const npm = process.argv.includes("--npm");
const one = npm || process.argv.includes("--one");
const named = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const chosen = named.length ? named : Object.keys(PM);
// On Windows the folder for temporary files can have a short name such as RUNNER~1, which no developer's project has.
const dir = realpathSync.native(await mkdtemp(join(tmpdir(), "xevnox-starters-")));
const run = (command, args, cwd, env = {}) => {
  const r = spawnSync(command, args, { cwd, shell, encoding: "utf8", env: { ...process.env, CI: "1", ...env } });
  if (r.status !== 0) throw new Error(`${command} ${args.join(" ")} failed in ${cwd}:\n${(r.stdout + r.stderr).slice(-4000)}`);
  return r.stdout;
};
const until = async (what, ok, seconds = 90) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise((r) => setTimeout(r, 500)))
    if (await ok().catch(() => false)) return;
  throw new Error(`${what} did not happen within ${seconds} seconds`);
};
const answers = (url) => async () => (await fetch(url)).ok;
let browser;
try {
  if (!npm) run("node", ["scripts/pack.mjs", join(dir, "packed")], root);
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  for (const template of chosen) {
    const started = Date.now();
    const pm = PM[template] ?? "npm";
    const name = `starter-${template}`;
    const project = join(dir, name);
    const database = `starter_${template}`;
    const server = new pg.Client({ connectionString: `${base}postgres` });
    await server.connect();
    await server.query(`DROP DATABASE IF EXISTS ${database}`);
    await server.end();
    const create = one
      ? [join(root, "packages/xevnox/bin/xevnox.js"), "create"]
      : [join(root, "packages/create-xevnox-app/bin/create-xevnox-app.js")];
    run(
      npm ? "npx" : "node",
      [
        ...(npm ? ["--yes", "xevnox@latest", "create"] : create),
        name,
        "--template",
        template,
        "--pm",
        pm,
        ...(npm ? [] : ["--packages", join(dir, "packed")]),
        "--database-url",
        base + database,
        "--currency",
        "pkr",
        "--country",
        "PK",
        "--yes",
      ],
      dir,
    );
    for (const part of ["server", "shop"]) {
      const needs = Object.keys(JSON.parse(await readFile(join(project, part, "package.json"), "utf8")).dependencies);
      if (one !== needs.includes("xevnox") || one === needs.some((n) => n.startsWith("@xevnox/")))
        throw new Error(`${part} needs the wrong packages: ${needs.join(", ")}`);
    }
    // "setup" creates the database by itself, and a second time it changes nothing.
    const output = run(pm, ["run", "setup"], project);
    const password = /Password +(\S+)/.exec(output)?.[1];
    const again = spawnSync(pm, ["run", "setup"], { cwd: project, shell, encoding: "utf8" });
    if (again.status === 0 || !again.stderr.includes("already has a store"))
      throw new Error(`A second setup was not refused: ${again.stderr}`);
    run(pm, ["run", "build"], project);
    run(pm, ["run", "doctor"], project);
    // No secret key and no password may reach the folder of the shop.
    const environment = await readFile(join(project, "shop/.env.local"), "utf8");
    if (/sk_|postgres/.test(environment)) throw new Error("A secret was written into the shop");

    const dev = spawn(pm, ["run", "dev"], {
      cwd: project,
      shell,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });
    let log = "";
    for (const stream of [dev.stdout, dev.stderr]) stream.on("data", (d) => (log += d));
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    const refused = [];
    page.on("response", (r) => r.status() >= 400 && refused.push(`${r.status()} ${r.url()}`));
    page.setDefaultTimeout(30_000);
    try {
      await until("The server", answers("http://localhost:4000/health/ready"));
      await until("The shop", answers("http://localhost:3000/"));
      const click = (role, label, exact = false) => page.getByRole(role, { name: label, exact }).first().click();
      const sees = (text) => page.getByText(text).first().waitFor();
      await page.goto("http://localhost:3000/");
      await sees("Stoneware mug");
      await click("link", "Clothing", true); // Shirts are below it.
      await page.getByText("Stoneware mug").waitFor({ state: "detached" });
      await click("link", "Everyday shirt");
      await page.getByRole("heading", { name: "Everyday shirt" }).waitFor();
      if (!(await page.locator("main img").evaluate((img) => img.complete || new Promise((r) => (img.onload = () => r(true))))))
        throw new Error("No picture");
      await page.getByLabel("M", { exact: true }).check();
      await click("button", "Add to cart");
      await sees("Added.");
      await sees("Cart (1)");
      await click("link", "Account");
      const signUp = page.getByRole("button", { name: "Create account" }).first();
      await signUp.waitFor();
      if (template !== "typescript") await signUp.click();
      const form = page.locator("form").filter({ has: page.locator('[autocomplete="new-password"]') });
      await form.getByLabel("Name").fill("Sana Khan");
      await form.getByLabel("Email").fill("sana@example.com");
      await form.getByLabel("Password").fill("a-long-password");
      await form.getByRole("button", { name: "Create account" }).click();
      await sees("Hello Sana Khan");
      await click("link", "Cart (1)");
      await sees("Everyday shirt, M");
      await page.getByText("Check out").last().click();
      await page.getByLabel("Street and number").fill("1 Mall Road");
      await page.getByLabel("City").fill("Lahore");
      await click("button", "Continue");
      await page.getByLabel("Discount code").fill("WELCOME10");
      await click("button", "Apply");
      await page
        .getByRole("row", { name: /^Total/ })
        .filter({ hasText: /31\.10/ })
        .waitFor(); // 29.00 - 2.90 + 5.00
      await click("button", "Place order");
      await click("button", "Decline payment");
      await sees("so you can try again");
      await click("button", "Pay", true);
      await click("button", "Approve payment");
      await sees("is confirmed");
      await sees("Cart (0)");
      await page.reload(); // The confirmation comes from the server, so it is still there.
      await sees("is confirmed");
      await click("link", "Account");
      await click("link", /^Order \d+/);
      await sees("Total with shipping and tax");
      if (process.env.STARTER_PICTURES)
        for (const [file, path] of [
          ["home", "/"],
          ["product", "/products/everyday-shirt"],
        ]) {
          await page.goto(`http://localhost:3000${path}`);
          await sees("Everyday shirt");
          await page.waitForLoadState("networkidle");
          await page.screenshot({ path: join(process.env.STARTER_PICTURES, `${template}-${file}.png`) });
        }
      // The login that "setup" showed opens the dashboard, and the order is there.
      await page.goto("http://localhost:4000/admin");
      await page.getByLabel("Email").fill("owner@example.com");
      await page.getByLabel("Password").fill(password);
      await click("button", "Sign in");
      await page.getByRole("link", { name: "Orders" }).first().click();
      await sees("sana@example.com");
      // A refused payment and a wrong code answer with an error status, and the browser notes that. Everything else is a mistake.
      const unexpected = errors.filter((e) => !/Failed to load resource/.test(e));
      if (unexpected.length) throw new Error(`Errors in the browser:\n${unexpected.join("\n")}`);
    } catch (e) {
      await writeFile(join(tmpdir(), `${name}.log`), log);
      await page.screenshot({ path: join(tmpdir(), `${name}.png`), fullPage: true }).catch(() => undefined);
      throw new Error(`${template}: ${e.message}\n${[...errors, ...refused].join("\n")}\n--- last output of dev ---\n${log.slice(-1500)}`);
    } finally {
      await context.close();
      if (process.platform === "win32") spawnSync("taskkill", ["/pid", dev.pid, "/T", "/F"]);
      else process.kill(-dev.pid, "SIGTERM");
      await until("The end of both programs", async () => !(await answers("http://localhost:4000/health/live")().catch(() => false)), 30);
      await until("The end of the shop", async () => !(await answers("http://localhost:3000/")().catch(() => false)), 30);
    }
    console.log(
      `ok  ${one ? "xevnox create, " : ""}${template} with ${pm}: created, installed, set up, built, started, bought, seen in the dashboard (${Math.round((Date.now() - started) / 1000)} s)`,
    );
  }
} finally {
  await browser?.close();
  // The last shop can still write a file while it ends, and then a folder is not empty.
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
