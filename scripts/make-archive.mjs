// Packs everything that is committed into XEVNOX-FINAL-PRODUCTION.zip. Files that git ignores (modules, builds, settings, uploads) cannot get in.
// Usage: node scripts/make-archive.mjs [target file]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const target = resolve(process.argv[2] ?? `${root}XEVNOX-FINAL-PRODUCTION.zip`);
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1e8 });
const changed = git("status", "--porcelain");
if (changed) {
  console.error(`Commit these first, they would be missing:\n${changed}`);
  process.exit(1);
}
git("archive", "--format=zip", "--prefix=xevnox-commerce/", "-9", `--output=${target}`, "HEAD");
const files = git("ls-tree", "-r", "--name-only", "HEAD").split("\n").filter(Boolean);

const NEEDED = [
  ".env.example",
  ".github/workflows/ci.yml",
  "Dockerfile",
  "README.md",
  "docker-compose.yml",
  "examples/nextjs-store/package.json",
  "examples/react-store/package.json",
  "examples/vanilla-js-store/package.json",
  "packages/commerce/src/index.ts",
  "packages/commerce-stripe/src/index.ts",
  "packages/server/migrations/001_init.sql",
  "packages/server/src/payments.ts",
  "pnpm-lock.yaml",
  "scripts/demo-setup.mjs",
  "tests/e2e/customer.spec.ts",
];
const missing = NEEDED.filter((f) => !files.includes(f));
const unwanted = files.filter(
  (f) => /(^|\/)(node_modules|dist|\.next|\.demo|\.load|\.media|\.vitest|test-results)\//.test(f) || /(^|\/)\.env(?!\.example$)/.test(f),
);
if (missing.length || unwanted.length) {
  console.error({ missing, unwanted });
  process.exit(1);
}
const sum = createHash("sha256")
  .update(await readFile(target))
  .digest("hex");
console.log(
  `${target}\n${files.length} files, ${((await stat(target)).size / 1e6).toFixed(1)} MB, commit ${git("rev-parse", "--short", "HEAD").trim()}\nsha256 ${sum}`,
);
