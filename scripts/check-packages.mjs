// Packs every package as npm would receive it, checks the contents, then installs the tarballs in an empty project and uses them.
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publint } from "publint";
import { formatMessage } from "publint/utils";
import { root, shell } from "./files.mjs";

const dir = await mkdtemp(join(tmpdir(), "xevnox-pack-"));
const run = (command, args, cwd = root) =>
  execFileSync(command, args, { cwd, shell, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
try {
  const dependencies = {};
  let single; // "xevnox" holds all the others, so it is tried alone.
  for (const name of await readdir(`${root}packages`)) {
    const pkgDir = `${root}packages/${name}`;
    const { messages, pkg } = await publint({ pkgDir, strict: true });
    for (const m of messages) console.log(`${pkg.name}: ${formatMessage(m, pkg)}`);
    if (messages.some((m) => m.type !== "suggestion")) throw new Error(`${pkg.name} did not pass publint`);
    const tarball = JSON.parse(run("pnpm", ["pack", "--json", "--pack-destination", dir], pkgDir)).filename;
    const list = run("tar", ["-tzf", tarball]).split("\n").filter(Boolean);
    // The templates of the starter are source files, and they are meant to be published.
    const unwanted = list.filter(
      (f) => !/^package\/(dist\/create\/)?templates\//.test(f) && /(^|\/)(test|src|node_modules|\.env)/.test(f.replace("package/", "")),
    );
    if (unwanted.length) throw new Error(`${pkg.name} would publish ${unwanted.join(", ")}`);
    for (const need of ["package/README.md", "package/LICENSE", "package/package.json"])
      if (!list.includes(need)) throw new Error(`${pkg.name} is missing ${need}`);
    if (run("tar", ["-xzOf", tarball, "package/package.json"]).includes("workspace:"))
      throw new Error(`${pkg.name} still has workspace: versions`);
    if (pkg.name === "xevnox") single = { tarball, pkg };
    else dependencies[pkg.name] = `file:${tarball}`;
    console.log(`${pkg.name} ${pkg.version}: ${list.length} files`);
  }
  await writeFile(
    `${dir}/package.json`,
    JSON.stringify({
      name: "consumer",
      private: true,
      type: "module",
      dependencies: { ...dependencies, next: "^16", react: "^19", "react-dom": "^19" },
      pnpm: { overrides: dependencies },
    }),
  );
  run("pnpm", ["install", "--ignore-workspace", "--silent"], dir);
  await writeFile(
    `${dir}/esm.mjs`,
    `
    import { createCommerce } from "@xevnox/commerce";
    import { createAdmin } from "@xevnox/commerce/admin";
    import { createPlatform } from "@xevnox/commerce/platform";
    import { verifyWebhook } from "@xevnox/commerce/webhooks";
    import { buildApp } from "@xevnox/commerce-server";
    import { useCart } from "@xevnox/commerce-react";
    import { stripePlugin } from "@xevnox/commerce-stripe";
    import { jazzcashPlugin } from "@xevnox/commerce-jazzcash";
    import { easypaisaPlugin } from "@xevnox/commerce-easypaisa";
    import { smtpPlugin } from "@xevnox/commerce-smtp";
    for (const f of [createCommerce, createAdmin, createPlatform, verifyWebhook, buildApp, useCart, stripePlugin, jazzcashPlugin, easypaisaPlugin, smtpPlugin]) if (typeof f !== "function") throw new Error("missing export");`,
  );
  await writeFile(
    `${dir}/cjs.cjs`,
    `const { createCommerce } = require("@xevnox/commerce"); if (typeof createCommerce !== "function") throw new Error("require() failed");`,
  );
  run("node", ["esm.mjs"], dir);
  run("node", ["cjs.cjs"], dir);
  if (!run("npx", ["create-xevnox-app", "--help"], dir).includes("Usage")) throw new Error("create-xevnox-app does not start");
  if (!run("npx", ["xevnox", "help"], dir).includes("Usage")) throw new Error("the xevnox command does not start");
  console.log("Installed from tarballs: import, require() and the xevnox command work");

  // ---- The one package: npm, an empty folder, nothing else ----
  const alone = `${dir}/alone`;
  await mkdir(alone);
  await writeFile(`${alone}/package.json`, JSON.stringify({ name: "alone", private: true, type: "module" }));
  run("npm", ["install", "--silent", "--no-audit", "--no-fund", single.tarball], alone);
  const installed = JSON.parse(run("npm", ["ls", "--all", "--json"], alone));
  if (JSON.stringify(installed).includes("@xevnox/")) throw new Error("xevnox still needs a package with @xevnox/");
  // Without React and Next.js everything for servers and plain pages has to work.
  const without = Object.keys(single.pkg.exports).filter((entry) => !/react|next/.test(entry));
  const load = (entries) => `for (const entry of ${JSON.stringify(entries.map((e) => `xevnox${e.slice(1)}`))}) {
    if (!Object.values(await import(entry)).some((value) => typeof value === "function")) throw new Error(entry + " exports nothing");
  }`;
  await writeFile(`${alone}/load.mjs`, load(without));
  run("node", ["load.mjs"], alone);
  const types = JSON.parse(await readFile(`${root}package.json`, "utf8")).devDependencies;
  const more = ["typescript", "@types/node", "@types/react", "@types/react-dom", "react", "react-dom"].map((n) => `${n}@${types[n]}`);
  run("npm", ["install", "--silent", "--no-audit", "--no-fund", "next@^16", ...more], alone);
  await writeFile(`${alone}/react.mjs`, load(["./react"]));
  run("node", ["react.mjs"], alone);
  // A number is not a cart: if the types of an entry were missing, everything would be allowed and @ts-expect-error would complain.
  const functions = {
    "": "createCommerce",
    "/admin": "createAdmin",
    "/platform": "createPlatform",
    "/webhooks": "verifyWebhook",
    "/react": "useCart",
    "/next": "NextCommerceProvider",
    "/next/server": "getProducts",
    "/next/webhooks": "createWebhookHandler",
    "/server": "buildApp",
    "/stripe": "stripePlugin",
    "/jazzcash": "jazzcashPlugin",
    "/easypaisa": "easypaisaPlugin",
    "/smtp": "smtpPlugin",
  };
  const untested = Object.keys(single.pkg.exports).filter((entry) => !(entry.slice(1) in functions));
  if (untested.length) throw new Error(`Add a function of ${untested.join(", ")} to scripts/check-packages.mjs`);
  const lines = Object.entries(functions).map(
    ([entry, name]) => `import { ${name} } from "xevnox${entry}";\n// @ts-expect-error\n${name} satisfies number;`,
  );
  await writeFile(`${alone}/types.ts`, lines.join("\n"));
  run("npx", ["tsc", "--noEmit", "--strict", "--skipLibCheck", "--module", "nodenext", "--target", "es2023", "types.ts"], alone);
  if (!run("npx", ["xevnox", "help"], alone).includes("xevnox create"))
    throw new Error("the xevnox command of the one package does not start");
  run("npx", ["xevnox", "create", "my-store", "--yes", "--no-install"], alone);
  const shop = JSON.parse(await readFile(`${alone}/my-store/shop/package.json`, "utf8")).dependencies;
  if (shop.xevnox !== `^${single.pkg.version}`) throw new Error(`xevnox create makes a shop that needs ${JSON.stringify(shop)}`);
  console.log(`xevnox alone, in an empty folder: ${Object.keys(functions).length} entries with types, the command, and xevnox create work`);
} finally {
  await rm(dir, { recursive: true, force: true });
}
