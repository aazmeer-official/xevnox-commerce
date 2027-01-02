// Keeps the documentation honest. It fails when
//  1. a ts or tsx example does not type-check against the built packages
//  2. the lists of API routes with their permissions, events, error codes, settings, commands and permissions differ from the source
//  3. a link leads nowhere, also inside a page
//  4. the master checklist names a file, a test or a word in a file that does not exist
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";
import { projectFiles, root, shell } from "./files.mjs";

const read = (file) => readFile(join(root, file), "utf8");
const { files: tracked } = await projectFiles();
const files = tracked.filter((f) => f.endsWith(".md") && !f.startsWith(".") && !f.endsWith("CHANGELOG.md"));
const pages = new Map(await Promise.all(files.map(async (f) => [f, await read(f)])));
const problems = [];

// ---- 1. Examples ----
const out = join(root, ".docs-check");
await rm(out, { recursive: true, force: true });
await mkdir(out);
let count = 0;
for (const [file, text] of pages)
  for (const [, lang, code] of text.matchAll(/^```(tsx?)\n([\s\S]*?)^```/gm)) {
    count++;
    const page = `${out}/${file.replace(/\W+/g, "_")}`;
    // Files that belong together, such as those of the tutorial, begin with their name.
    const [, name] = code.match(/^\/\/ (src\/\S+)\n/) ?? [];
    if (name) await mkdir(`${page}/src`, { recursive: true });
    await writeFile(name ? `${page}/${name}` : `${page}_${count}.${lang}`, `${code}\nexport {};\n`);
  }
// The example in llms.txt is the one that AI assistants copy.
const [, copied] = (await read("packages/commerce/llms.txt")).match(/^```ts\n([\s\S]*?)^```/m);
count++;
await writeFile(
  `${out}/llms.ts`,
  `declare const apiUrl: string, publicKey: string, name: string, line1: string, city: string, postalCode: string, email: string;
declare const couponCode: string | undefined, details: Record<string, string> | undefined;
declare function showOrderPage(): void;
declare function show(...text: string[]): void;
${copied}
export {};
`,
);
// Names an example may use without declaring them.
await writeFile(
  `${out}/globals.d.ts`,
  `
interface ImportMetaEnv { readonly [setting: string]: string }
declare const commerce: import("@xevnox/commerce").Commerce;
declare const admin: import("@xevnox/commerce/admin").Admin;
declare const address: import("@xevnox/commerce").Address;
declare const variantId: string, methodId: string, checkoutId: string, orderId: string, webhookId: string, token: string;
`,
);
await writeFile(
  `${out}/tsconfig.json`,
  JSON.stringify({
    compilerOptions: {
      target: "ES2023",
      lib: ["ES2023", "DOM", "DOM.Iterable"],
      module: "ESNext",
      moduleResolution: "bundler",
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      jsx: "react-jsx",
      types: ["node"],
      paths: { next: ["../packages/commerce-next/node_modules/next"] },
    },
    include: ["**/*"],
  }),
);
execFileSync("npx", ["tsc", "-p", ".docs-check"], { stdio: "inherit", cwd: root, shell });
await rm(out, { recursive: true });
console.log(`${count} code examples type-check`);

// ---- 2. Lists that must match the source ----
function same(what, real, documented) {
  const missing = [...real].filter((r) => !documented.has(r));
  const invented = [...documented].filter((r) => !real.has(r));
  if (missing.length) problems.push(`${what}: not documented: ${missing.join(", ")}`);
  if (invented.length) problems.push(`${what}: documented but not in the source: ${invented.join(", ")}`);
  console.log(`${real.size} ${what} compared`);
}
const src = (f) => read(`packages/server/src/${f}`);
const routes = new Map();
for (const f of [
  "app.ts",
  "storefront-routes.ts",
  "admin-routes.ts",
  "admin-orders-routes.ts",
  "admin-settings-routes.ts",
  "platform-routes.ts",
]) {
  const source = await src(f);
  const found = [...source.matchAll(/app\.(get|post|put|patch|delete)\(\s*"(\/[^"]+)"/g)];
  found.forEach((m, i) => {
    const body = source.slice(m.index, found[i + 1]?.index ?? source.length);
    const needs = [...body.matchAll(/authorize\(req, ([^)]*)\)/g)].flatMap((a) =>
      [...a[1].matchAll(/"([a-z_]+:[a-z]+)"/g)].map((x) => x[1]),
    );
    routes.set(`${m[1].toUpperCase()} ${m[2]}`, [...new Set(needs)].sort());
  });
}
const api = new Map(
  [...pages.get("API_DOCUMENTATION.md").matchAll(/^\| `([A-Z]+ \/[^`]+)` \|([^|]*)\|/gm)].map((m) => [
    m[1],
    [...m[2].matchAll(/`([a-z_]+:[a-z]+)`/g)].map((x) => x[1]).sort(),
  ]),
);
same("API routes", new Set(routes.keys()), new Set(api.keys()));
for (const [route, needs] of routes)
  if (route.includes("/v1/admin/") && String(api.get(route)) !== String(needs))
    problems.push(`${route} needs ${needs.join(", ") || "no permission"}, documented: ${api.get(route)}`);

const quoted = (text) => new Set([...text.matchAll(/"([^"]+)"/g)].map((m) => m[1]));
const between = (text, from, to) => text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from)));
const table = (page, heading) => between(`${pages.get(page)}\n## end`, heading, "\n#");
const ticked = (text, pattern) => new Set([...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]).filter((w) => pattern.test(w)));
const firstCells = (text) => [...text.matchAll(/^\| (`[^|]+) \|/gm)].map((m) => m[1]).join("\n");

same(
  "events",
  quoted(between(await src("events.ts"), "EVENT_TYPES = [", "] as const")),
  ticked(firstCells(table("WEBHOOKS.md", "### Events\n")), /^[a-z_]+\.[a-z_]+$/),
);
const errors = [...(await src("errors.ts")).matchAll(/^ {2}([A-Z_]+): \d/gm)].map((m) => m[1]);
same("error codes", new Set(errors), ticked(firstCells(pages.get("docs/storefront/errors.md")), /^[A-Z_]+$/));
same(
  "permissions",
  quoted(between(await src("staff.ts"), "PERMISSION_LIST = [", "] as const")),
  ticked(table("docs/admin/dashboard.md", "## Roles\n"), /^[a-z_]+:[a-z]+$/),
);
same(
  "plugin permissions",
  quoted(between(await src("plugins.ts"), "PLUGIN_PERMISSIONS = [", "] as const")),
  ticked(firstCells(table("docs/extend/plugins.md", "## Permissions\n")), /./),
);
const cli = await src("cli.ts");
const commands = [...between(cli, "const USAGE", "`;").matchAll(/^ {2}([a-z-]+)/gm)].map((m) => m[1]);
commands.push(...[...(await read("packages/xevnox/bin/xevnox.js")).matchAll(/command === "(create)"/g)].map((m) => m[1]));
same(
  "commands",
  new Set(commands),
  ticked(firstCells(table("ENVIRONMENT_SETUP.md", "## The xevnox command\n")).replace(/ <[^`]*| \[[^`]*/g, ""), /./),
);
// Settings may be written in short form: `SMTP_HOST`, `_PORT`. ADMIN_PASSWORD belongs to one command and is described there.
const config = await read("xevnox.config.mjs");
const used = new Set(
  [...`${cli}\n${config}`.matchAll(/env\.([A-Z_]{3,})|"([A-Z]+_[A-Z_]+)"|(?:whole|choice)\("([A-Z]+)"/g)].map((m) => m[1] ?? m[2] ?? m[3]),
);
used.delete("ADMIN_PASSWORD");
const settings = new Set();
for (const [, cell] of table("ENVIRONMENT_SETUP.md", "## Settings\n").matchAll(/^\| (`[^|]+) \|/gm)) {
  let prefix = "";
  for (const [, name] of cell.matchAll(/`([A-Z_]+)`/g)) {
    if (!name.startsWith("_")) prefix = name.split("_")[0];
    settings.add(name.startsWith("_") ? prefix + name : name);
  }
}
same("settings", used, settings);
const example = new Set([...(await read(".env.example")).matchAll(/^([A-Z_]+)=/gm)].map((m) => m[1]));
const undocumented = [...used].filter((v) => !example.has(v) && v !== "XEVNOX_CONFIG");
if (undocumented.length) problems.push(`.env.example lacks ${undocumented.join(", ")}`);

// ---- 3. Links ----
const plain = (text) => text.replace(/^```[\s\S]*?^```/gm, "").replace(/`[^`\n]*`/g, (code) => code.replace(/[[\]()#]/g, ""));
const slug = (heading) =>
  heading
    .toLowerCase()
    .replace(/`/g, "")
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .trim()
    .replace(/\s+/g, "-");
const anchors = (file) => new Set([...plain(pages.get(file) ?? "").matchAll(/^#{1,6} (.+)$/gm)].map((m) => slug(m[1])));
let links = 0;
for (const [file, text] of pages)
  for (const [, target] of plain(text).matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^(https?|mailto):/.test(target)) continue;
    links++;
    const [path, anchor] = target.split("#");
    // The front page is served from another folder than it lies in, so its links start at the top of the site, without ".md".
    const front = file === "docs/index.md" && path.startsWith("/");
    const to = front ? `${path.slice(1)}.md` : path ? normalize(join(dirname(file), path)) : file;
    if ((path.startsWith("/") && !front) || !existsSync(join(root, to))) problems.push(`${file}: ${target} leads nowhere`);
    else if (anchor && !anchors(to).has(anchor)) problems.push(`${file}: ${to} has no heading #${anchor}`);
  }
console.log(`${links} links checked`);

// ---- 4. Evidence in the checklists ----
const short = new Map();
for (const f of tracked.filter((x) => /\.(ts|tsx|mjs|js|sql|yml|json|md|sh|txt)$/.test(x))) {
  const name = f.split("/").at(-1);
  short.set(name, [...(short.get(name) ?? []), f]);
}
for (const [file, text] of pages)
  if (file.startsWith("project/"))
    for (const [, named] of text.matchAll(/`([\w./-]+\.(?:tsx?|mjs|js|sql|yml|json|md|sh|txt))`/g))
      if (!existsSync(join(root, named)) && !short.has(named)) problems.push(`${file}: ${named} does not exist`);
const checklist = pages.get("project/history/MASTER_CHECKLIST.md");
if (checklist) {
  let proofs = 0;
  for (const line of checklist.split("\n").filter((l) => /^\| [A-Z]?-?\d/.test(l))) {
    const [, id, , status, evidence = ""] = line.split(/(?<!\\)\|/).map((c) => c.trim());
    if (!/^(tested|implemented|partial|missing|external|not applicable)$/.test(status))
      problems.push(`checklist ${id}: unknown status "${status}"`);
    const named = [...evidence.matchAll(/`([^`]+)`(?:: ((?:"[^"]+"(?:, )?)+))?/g)];
    if ((status === "tested" || status === "implemented") && !named.length) problems.push(`checklist ${id}: ${status} without evidence`);
    for (const [, file, words] of named) {
      const candidates = existsSync(join(root, file)) ? [file] : (short.get(file) ?? []);
      if (candidates.length !== 1) {
        problems.push(`checklist ${id}: ${file} ${candidates.length ? `could be ${candidates.join(" or ")}` : "does not exist"}`);
        continue;
      }
      proofs++;
      if (!words) continue;
      const text = await read(candidates[0]);
      for (const word of quoted(words)) {
        proofs++;
        if (!text.includes(word)) problems.push(`checklist ${id}: "${word}" is not in ${candidates[0]}`);
      }
    }
  }
  console.log(`${proofs} pieces of evidence in the master checklist checked`);
}

if (problems.length) {
  console.error(`\n${problems.join("\n")}`);
  process.exit(1);
}
