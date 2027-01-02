#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { basename, join, relative, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const TEMPLATES = {
  nextjs: "Next.js, product pages are rendered on the server",
  react: "React with Vite, runs completely in the browser",
  typescript: "TypeScript without a framework, a base for any other frontend",
};
const USAGE = `Usage: create-xevnox-app <folder> [options]

Creates a shop and the commerce server behind it: products, cart, checkout, accounts and orders work at once.

  --template <name>       ${Object.entries(TEMPLATES)
    .map(([name, text]) => `${name.padEnd(12)}${text}`)
    .join("\n                          ")}
  --currency <code>       three letters, for example usd or pkr (default usd)
  --country <code>        two letters, chosen first in the address form (default US)
  --database-url <url>    PostgreSQL address (default: the one of the docker-compose.yml that is created)
  --pm <name>             npm, pnpm or yarn (default: the one that started this command)
  --packages <folder>     take the @xevnox packages from .tgz files in this folder instead of npm
  --no-install            only write the files
  --yes                   take the defaults, ask nothing
  --help                  show this text`;

const stop = (message) => {
  console.error(`\n${message}`);
  process.exit(1);
};
let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: {
      template: { type: "string", short: "t" },
      currency: { type: "string" },
      country: { type: "string" },
      "database-url": { type: "string" },
      pm: { type: "string" },
      packages: { type: "string" },
      "no-install": { type: "boolean" },
      yes: { type: "boolean", short: "y" },
      help: { type: "boolean", short: "h" },
    },
  });
} catch (e) {
  stop(`${e.message}\n\n${USAGE}`);
}
const { values: options, positionals } = parsed;
if (options.help) {
  console.log(USAGE);
  process.exit(0);
}
if (Number(process.versions.node.split(".")[0]) < 22) stop(`Node.js 22 or newer is needed. This is ${process.versions.node}.`);
if (positionals.length > 1) stop(`One folder, please. These are ${positionals.length}: ${positionals.join(", ")}`);

// ---- Questions ----
const interactive = process.stdin.isTTY && !options.yes;
const terminal = interactive ? createInterface({ input: process.stdin, output: process.stdout }) : undefined;
/** Asks until the answer is good. Without somebody to ask, the default counts, and a bad option ends the program. */
async function answer(given, question, fallback, problem) {
  if (given !== undefined || !terminal) {
    const value = given ?? fallback;
    const wrong = value === undefined ? "Name a folder, for example: create-xevnox-app my-store" : problem(value);
    return wrong ? stop(wrong) : value;
  }
  for (;;) {
    const value = (await terminal.question(`${question}${fallback ? ` (${fallback})` : ""}: `)).trim() || fallback || "";
    const wrong = problem(value);
    if (!wrong) return value;
    console.log(wrong);
  }
}
const folder = await answer(positionals[0], "Folder of the new project", terminal ? "my-store" : undefined, (v) => {
  const name = basename(resolve(v));
  if (!/^[a-z0-9][a-z0-9._-]{0,60}$/.test(name)) return `"${name}" cannot be the name of a package. Use small letters, digits and dashes.`;
  return existsSync(v) ? `${v} exists already. Nothing is ever overwritten, so choose another folder.` : undefined;
});
if (terminal && !options.template) for (const [name, text] of Object.entries(TEMPLATES)) console.log(`  ${name.padEnd(12)}${text}`);
const template = await answer(options.template, "Template", "nextjs", (v) =>
  Object.hasOwn(TEMPLATES, v) ? undefined : `There is no template "${v}". There are: ${Object.keys(TEMPLATES).join(", ")}`,
);
const currency = (
  await answer(options.currency, "Currency", "usd", (v) =>
    Intl.supportedValuesOf("currency").includes(v.toUpperCase())
      ? undefined
      : `"${v}" is not a currency. Use three letters, like usd or pkr.`,
  )
).toLowerCase();
const country = (
  await answer(options.country, "Country of most customers", "US", (v) => {
    // Node answers an unknown code with the code itself.
    const known = /^[a-z]{2}$/i.test(v) && new Intl.DisplayNames("en", { type: "region" }).of(v.toUpperCase()) !== v.toUpperCase();
    return known ? undefined : `"${v}" is not a country. Use two letters, like US or PK.`;
  })
).toUpperCase();
terminal?.close();

const target = resolve(folder);
const name = basename(target);
const database = name.replace(/[^a-z0-9]+/g, "_").replace(/^(?=\d)/, "shop_");
const databaseUrl = options["database-url"] ?? `postgres://xevnox:xevnox@127.0.0.1:5432/${database}`;
if (!/^postgres(ql)?:\/\/.+\/.+/.test(databaseUrl)) stop("--database-url must look like postgres://user:password@host:5432/database");
const pm = options.pm ?? /^(pnpm|yarn|npm)/.exec(process.env.npm_config_user_agent ?? "")?.[0] ?? "npm";
if (!["npm", "pnpm", "yarn"].includes(pm)) stop(`--pm must be npm, pnpm or yarn, not "${pm}"`);

// ---- Files ----
const here = fileURLToPath(new URL("../", import.meta.url));
const { version } = JSON.parse(await readFile(join(here, "package.json"), "utf8"));
const from = (part) => join(here, "templates", part);
await mkdir(target, { recursive: true });
await cp(from("base"), target, { recursive: true });
if (template !== "typescript")
  await cp(from("react-shared"), join(target, "shop", ...(template === "react" ? ["src"] : [])), { recursive: true });
await cp(from(template), target, { recursive: true });
await cp(from("samples"), join(target, "shop", "public", "samples"), { recursive: true });
await cp(from("shop.css"), join(target, "shop", template === "nextjs" ? "app" : "src", "shop.css"));

const values = {
  __NAME__: name,
  __TITLE__: name.replace(/[-_.]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
  __CURRENCY__: currency,
  __COUNTRY__: country,
  __DATABASE__: database,
  __DATABASE_URL__: databaseUrl,
  __VERSION__: version,
  __PM__: pm,
  __RUN__: pm === "npm" ? "npm run" : pm,
  __TEMPLATE__: TEMPLATES[template],
  __API_VARIABLE__: template === "nextjs" ? "NEXT_PUBLIC_COMMERCE_API_URL" : "VITE_COMMERCE_API_URL",
  __KEY_VARIABLE__: template === "nextjs" ? "NEXT_PUBLIC_COMMERCE_PUBLIC_KEY" : "VITE_COMMERCE_PUBLIC_KEY",
  __PACKAGE__: { nextjs: "@xevnox/commerce-next", react: "@xevnox/commerce-react", typescript: "@xevnox/commerce" }[template],
};
for (const entry of await readdir(target, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const path = join(entry.parentPath, entry.name);
  const text = await readFile(path, "utf8");
  const filled = text.replace(/__[A-Z_]+__/g, (key) => values[key] ?? key);
  if (filled !== text) await writeFile(path, filled);
  // npm leaves out files like .gitignore when it packs this program, so they have another name until here.
  if (entry.name.startsWith("_"))
    await rename(path, join(entry.parentPath, entry.name.replace(/^_/, entry.name === "_package.json" ? "" : ".")));
}
await cp(join(target, "server", ".env.example"), join(target, "server", ".env"));
if (pm !== "pnpm") await import("node:fs/promises").then((fs) => fs.rm(join(target, "pnpm-workspace.yaml")));

// ---- Packages from files, until they are on npm ----
if (options.packages) {
  const directory = resolve(options.packages);
  const nameOf = (f) => /^(xevnox(?:-[a-z-]+)?)-\d+\.\d+\.\d+.*\.tgz$/.exec(f)?.[1].replace(/^xevnox-/, "@xevnox/");
  // The package "xevnox" holds all the others. A project needs either that one or the others, never both.
  const scoped = values.__PACKAGE__.startsWith("@");
  const files = (existsSync(directory) ? await readdir(directory) : []).filter((f) => nameOf(f)?.startsWith("@") === scoped);
  if (!files.length) stop(`There is no package like xevnox-${scoped ? "commerce-" : ""}${version}.tgz in ${directory}`);
  await mkdir(join(target, "packages"));
  const local = {};
  for (const f of files) {
    await cp(join(directory, f), join(target, "packages", f));
    local[nameOf(f)] = f;
  }
  for (const part of ["", "server", "shop"]) {
    const path = join(target, part, "package.json");
    const json = JSON.parse(await readFile(path, "utf8"));
    const to = (f) => `file:${relative(join(target, part), join(target, "packages", f)).replaceAll("\\", "/")}`;
    for (const key of Object.keys(json.dependencies ?? {})) if (local[key]) json.dependencies[key] = to(local[key]);
    if (!part) {
      // The packages need each other too, and those must come from the files as well.
      const all = Object.fromEntries(Object.entries(local).map(([key, f]) => [key, to(f)]));
      if (pm === "pnpm") json.pnpm = { overrides: all };
      else if (pm === "yarn") json.resolutions = all;
      // npm reads a relative path in "overrides" from the workspace that needs the package. "$name" means what stands in "dependencies" here.
      else {
        json.dependencies = all;
        json.overrides = Object.fromEntries(Object.keys(all).map((key) => [key, `$${key}`]));
      }
    }
    await writeFile(path, `${JSON.stringify(json, null, 2)}\n`);
  }
}
console.log(`\nCreated ${folder} with the ${template} template.`);

// ---- Installation ----
let installed = false;
if (!options["no-install"]) {
  console.log(`Installing with ${pm}. This can take a minute.\n`);
  const result = spawnSync(pm, ["install"], { cwd: target, stdio: "inherit", shell: process.platform === "win32" });
  installed = result.status === 0;
  if (!installed) {
    console.error(
      `\n${pm} could not install everything. The files are complete. Look at the message above${result.error ? ` (${result.error.message})` : ""}, then run "${pm} install" in ${folder}.`,
    );
    process.exitCode = 1;
  }
}
const steps = [
  `cd ${folder}`,
  ...(installed ? [] : [`${pm} install`]),
  ...(options["database-url"] ? [] : ["docker compose up -d     # PostgreSQL. Have one already? Put its address into server/.env"]),
  `${values.__RUN__} setup${" ".repeat(Math.max(1, 20 - values.__RUN__.length))}# creates the database, sample products and your login`,
  `${values.__RUN__} dev`,
];
console.log(`\nNext:\n\n  ${steps.join("\n  ")}\n\nThen open http://localhost:3000. The README.md in the folder explains the rest.`);
