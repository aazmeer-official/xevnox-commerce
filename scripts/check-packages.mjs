// Packs every package as npm would receive it, checks the contents, then installs the tarballs in an empty project and uses them.
import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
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
  for (const name of await readdir(`${root}packages`)) {
    const pkgDir = `${root}packages/${name}`;
    const { messages, pkg } = await publint({ pkgDir, strict: true });
    for (const m of messages) console.log(`${pkg.name}: ${formatMessage(m, pkg)}`);
    if (messages.some((m) => m.type !== "suggestion")) throw new Error(`${pkg.name} did not pass publint`);
    const tarball = JSON.parse(run("pnpm", ["pack", "--json", "--pack-destination", dir], pkgDir)).filename;
    const list = run("tar", ["-tzf", tarball]).split("\n").filter(Boolean);
    // The templates of the starter are source files, and they are meant to be published.
    const unwanted = list.filter(
      (f) => !f.startsWith("package/templates/") && /(^|\/)(test|src|node_modules|\.env)/.test(f.replace("package/", "")),
    );
    if (unwanted.length) throw new Error(`${pkg.name} would publish ${unwanted.join(", ")}`);
    for (const need of ["package/README.md", "package/LICENSE", "package/package.json"])
      if (!list.includes(need)) throw new Error(`${pkg.name} is missing ${need}`);
    if (run("tar", ["-xzOf", tarball, "package/package.json"]).includes("workspace:"))
      throw new Error(`${pkg.name} still has workspace: versions`);
    dependencies[pkg.name] = `file:${tarball}`;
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
} finally {
  await rm(dir, { recursive: true, force: true });
}
