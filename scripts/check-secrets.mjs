// Looks for secrets where they must never be: in the files of the project, and in what browsers download.
// With --bundles it also fails when a storefront has not been built, so that a check in CI cannot pass by looking at nothing.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { basename, join, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const SKIP = new Set(["node_modules", "dist", ".next", ".git", ".media", ".demo", "test-results", "playwright-report", "cache"]);
async function walk(dir, skip = SKIP) {
  const found = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.isDirectory() ? skip.has(e.name) : !e.isFile()) continue;
    const path = join(dir, e.name);
    if (e.isDirectory()) found.push(...(await walk(path, skip)));
    else found.push(path);
  }
  return found;
}
const KINDS = {
  "a live Stripe key": /\b[rs]k_live_[A-Za-z0-9]{10,}/,
  "a Stripe test key": /\b[rs]k_test_[A-Za-z0-9]{24,}/,
  "a secret key or webhook secret of this engine": /\b(sk|whsec)_[A-Za-z0-9_-]{43}\b/,
  "a Resend key": /\bre_[A-Za-z0-9]{8}_[A-Za-z0-9]{20,}/,
  "a private key": /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  "an AWS key": /\bAKIA[0-9A-Z]{16}\b/,
  "a GitHub token": /\bgh[pousr]_[A-Za-z0-9]{36}/,
  "a Google key": /\bAIza[0-9A-Za-z_-]{35}/,
};
/** Made for tests only. They open nothing. */
const ALLOWED = new Map([["packages/server/test/fixtures/phase3.sql", "a throwaway store that exists only inside the upgrade test"]]);
const PRIVATE_FILE = /^(\.env(\..+)?|credentials\.json|id_(rsa|ed25519)|.+\.(pem|key|p12|pfx))$/;

const problems = [];
const git = existsSync(join(root, ".git"));
const files = git
  ? execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean)
  : (await walk(root)).map((f) => relative(root, f));
for (const file of files) {
  if (PRIVATE_FILE.test(basename(file)) && basename(file) !== ".env.example") {
    // Outside git these files are normal on a developer's machine. Inside git they would be published.
    if (git) problems.push(`${file} is private and must not be in the repository`);
    continue;
  }
  if (ALLOWED.has(file) || !(await stat(join(root, file)).catch(() => null))) continue;
  const text = await readFile(join(root, file), "latin1");
  for (const [what, pattern] of Object.entries(KINDS)) if (pattern.test(text)) problems.push(`${file} contains ${what}`);
}

// What browsers get. Nothing in it may come from a server, not even the names of its settings.
const BUNDLES = ["examples/react-store/dist", "examples/vanilla-js-store/dist", "examples/nextjs-store/.next/static"];
const SERVER_ONLY =
  /DATABASE_URL|STRIPE_SECRET_KEY|STRIPE_WEBHOOK_SECRET|COMMERCE_(SECRET_KEY|WEBHOOK_SECRET)|INTEGRITY_SALT|RESEND_API_KEY|\/v1\/admin|x-admin-token/;
const values = new Set();
for (const file of [".env", ".env.demo", ...["nextjs", "react", "vanilla-js"].map((s) => `examples/${s}-store/.env.local`)]) {
  for (const [, name, value] of (await readFile(join(root, file), "utf8").catch(() => "")).matchAll(/^([A-Z_]+)=(.+)$/gm))
    if (!/^(NEXT_PUBLIC|VITE)_/.test(name) && /SECRET|PASSWORD|KEY|TOKEN|SALT|DATABASE/.test(name) && value.length > 7) values.add(value);
}
let bundled = 0;
for (const dir of BUNDLES) {
  if (!existsSync(join(root, dir))) {
    if (process.argv.includes("--bundles")) problems.push(`${dir} is missing: build the storefronts first`);
    continue;
  }
  for (const path of await walk(join(root, dir), new Set())) {
    bundled++;
    const text = await readFile(path, "latin1");
    const file = relative(root, path);
    const name = text.match(SERVER_ONLY)?.[0];
    if (name) problems.push(`${file} contains ${name}`);
    for (const [what, pattern] of Object.entries(KINDS)) if (pattern.test(text)) problems.push(`${file} contains ${what}`);
    for (const value of values) if (text.includes(value)) problems.push(`${file} contains the value of a private setting`);
  }
}
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`No secrets in ${files.length} project files and ${bundled} files for browsers`);
