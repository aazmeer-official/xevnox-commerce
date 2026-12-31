// Keeps the documentation honest:
//  1. every ts and tsx example is type-checked against the built packages
//  2. the HTTP API page lists exactly the routes that exist in the source
import { execFileSync } from "node:child_process";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";

const root = new URL("..", import.meta.url).pathname;
const out = `${root}.docs-check`;
await rm(out, { recursive: true, force: true });
await mkdir(out);
const files = (await readdir(`${root}docs`, { recursive: true })).filter((f) => f.endsWith(".md") && !f.includes("node_modules"));
files.push(...(await readdir(`${root}packages`)).map((p) => `../packages/${p}/README.md`), "../README.md");

let count = 0;
for (const file of files) {
  const text = await readFile(`${root}docs/${file}`, "utf8").catch(() => "");
  for (const [, lang, code] of text.matchAll(/^```(tsx?)\n([\s\S]*?)^```/gm)) {
    count++;
    await writeFile(`${out}/${file.replace(/\W+/g, "_")}_${count}.${lang}`, `${code}\nexport {};\n`);
  }
}
// Names an example may use without declaring them.
await writeFile(
  `${out}/globals.d.ts`,
  `
declare const commerce: import("@xevnox/commerce").Commerce;
declare const admin: import("@xevnox/commerce/admin").Admin;
declare const address: import("@xevnox/commerce").Address;
declare const variantId: string, methodId: string, checkoutId: string, orderId: string, token: string;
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
    include: ["*"],
  }),
);
execFileSync("npx", ["tsc", "-p", out], { stdio: "inherit", cwd: root });
await rm(out, { recursive: true });
console.log(`${count} code examples type-check`);

const real = new Set();
for (const f of ["app.ts", "storefront-routes.ts", "admin-routes.ts"]) {
  const source = await readFile(`${root}packages/server/src/${f}`, "utf8");
  for (const [, method, path] of source.matchAll(/app\.(get|post|put|patch|delete)\(\s*"(\/[^"]+)"/g))
    real.add(`${method.toUpperCase()} ${path}`);
}
const page = await readFile(`${root}docs/reference/http-api.md`, "utf8");
const documented = new Set([...page.matchAll(/^\| `([A-Z]+ \/[^`]+)`/gm)].map((m) => m[1]));
const missing = [...real].filter((r) => !documented.has(r));
const invented = [...documented].filter((r) => !real.has(r));
if (missing.length || invented.length) {
  console.error({ missing, invented });
  process.exit(1);
}
console.log(`${real.size} API routes match the documentation`);
