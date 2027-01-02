// Makes the package "xevnox": everything in one installation, so that nobody has to know which of the packages is needed.
// The built files of the other packages are copied into it, and what they import from each other becomes a path inside it.
// Runs as the build of packages/xevnox, after the builds of all others.
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { root, walk } from "./files.mjs";

const PARTS = {
  commerce: "@xevnox/commerce",
  react: "@xevnox/commerce-react",
  next: "@xevnox/commerce-next",
  server: "@xevnox/commerce-server",
  stripe: "@xevnox/commerce-stripe",
  jazzcash: "@xevnox/commerce-jazzcash",
  easypaisa: "@xevnox/commerce-easypaisa",
  smtp: "@xevnox/commerce-smtp",
};
const read = async (path) => (await readFile(path, "utf8")).replaceAll("\r\n", "\n");
const json = async (path) => JSON.parse(await readFile(path, "utf8"));
const home = `${root}packages/xevnox`;
const out = `${home}/dist`;
const own = await json(`${home}/package.json`);
await rm(out, { recursive: true, force: true });

/** The name a developer writes: "@xevnox/commerce-next/server" is "xevnox/next/server", and "@xevnox/commerce" is "xevnox". */
const publicName = (name) =>
  name.replace(/@xevnox\/commerce(?:-(react|next|server|stripe|jazzcash|easypaisa|smtp))?(?![\w-])/g, (_, part) =>
    part ? `xevnox/${part}` : "xevnox",
  );
/** Text for people: also the places of files inside node_modules. */
const inWords = (text) =>
  publicName(
    text.replace(
      /node_modules\/@xevnox\/commerce(?:-([a-z]+))?\/(?=[\w-]+\.)/g,
      (_, part) => `node_modules/xevnox/dist/${part ?? "commerce"}/`,
    ),
  );

const expected = { exports: {}, dependencies: {} };
const entries = {}; // "@xevnox/commerce/admin" -> { types, default }, as paths from the folder of this package
for (const [part, name] of Object.entries(PARTS)) {
  const from = `${root}packages/${part === "commerce" || part === "server" ? part : `commerce-${part}`}`;
  const pkg = await json(`${from}/package.json`);
  if (pkg.name !== name || pkg.version !== own.version) throw new Error(`${pkg.name} ${pkg.version} does not fit xevnox ${own.version}`);
  for (const [path, files] of Object.entries(pkg.exports)) {
    const entry = Object.fromEntries(Object.entries(files).map(([key, file]) => [key, `./dist/${part}/${file.slice(2)}`]));
    entries[join(name, path).replaceAll("\\", "/")] = entry;
    expected.exports[`.${publicName(join(name, path).replaceAll("\\", "/")).slice("xevnox".length)}`] = entry;
  }
  for (const [dependency, range] of Object.entries(pkg.dependencies ?? {}))
    if (!dependency.startsWith("@xevnox/")) expected.dependencies[dependency] = range;
  // Maps lead to sources that are not in the package.
  for (const item of pkg.files)
    await cp(`${from}/${item}`, `${out}/${part}/${item}`, { recursive: true, filter: (file) => !file.endsWith(".map") });
}
const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
for (const key of ["exports", "dependencies"])
  if (!isDeepStrictEqual(sorted(own[key]), sorted(expected[key])))
    throw new Error(`"${key}" in packages/xevnox/package.json must be:\n${JSON.stringify(sorted(expected[key]), null, 2)}`);

for (const file of await walk(out)) {
  if (!/\.(js|ts|txt|md)$/.test(file)) continue;
  const text = await read(file);
  const made = inWords(
    text
      .replace(/\n\/\/# sourceMappingURL=.*\s*$/, "\n")
      .replace(/(\bfrom |\bimport |\bimport\(|\bmodule )"(@xevnox\/[^"]+)"/g, (whole, before, name) => {
        if (!/\.(js|ts)$/.test(file)) return whole;
        if (!entries[name]) throw new Error(`${relative(out, file)} needs ${name}, which is not an entry`);
        const path = relative(dirname(file), join(home, entries[name].default)).replaceAll("\\", "/");
        return `${before}"${path.startsWith(".") ? path : `./${path}`}"`;
      }),
  );
  if (made.includes("@xevnox/")) throw new Error(`${relative(out, file)} still names a package with @xevnox/`);
  if (made !== text) await writeFile(file, made);
}

// ---- xevnox create ----
const starter = `${root}packages/create-xevnox-app`;
await mkdir(`${out}/create`, { recursive: true });
await cp(`${starter}/bin`, `${out}/create/bin`, { recursive: true });
await cp(`${starter}/templates`, `${out}/create/templates`, { recursive: true });
await writeFile(`${out}/create/package.json`, `${JSON.stringify({ type: "module", version: own.version })}\n`);
for (const file of await walk(`${out}/create`)) {
  if (!/\.(js|mjs|tsx?|json|md)$/.test(file) || file === join(out, "create", "package.json")) continue;
  const text = await read(file);
  let made;
  if (file.endsWith("_package.json")) {
    const pkg = JSON.parse(text);
    const kept = Object.entries(pkg.dependencies ?? {}).filter(([name]) => !name.startsWith("@xevnox/"));
    if (pkg.dependencies) pkg.dependencies = { xevnox: "^__VERSION__", ...Object.fromEntries(kept) };
    made = `${JSON.stringify(pkg, null, 2)}\n`;
  } else
    made = inWords(text)
      .replace(
        "Install the package, then add it here. For example Stripe:\n//   npm install xevnox/stripe --workspace server",
        "For example Stripe:",
      )
      .replaceAll("create-xevnox-app <folder>", "xevnox create <folder>")
      .replaceAll("create-xevnox-app my-store", "xevnox create my-store")
      .replaceAll("`create-xevnox-app`", "`xevnox create`")
      .replace("take the @xevnox packages from .tgz files in this folder", "take xevnox from the .tgz file in this folder");
  if (/@xevnox\/commerce|install xevnox\//.test(made)) throw new Error(`${relative(out, file)} still names a package that is not needed`);
  if (made !== text) await writeFile(file, made);
}
console.log(`packages/xevnox/dist: ${(await readdir(out)).join(", ")}`);
