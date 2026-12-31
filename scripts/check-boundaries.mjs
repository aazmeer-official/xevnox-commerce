// Proves two promises about browser bundles. Run after `pnpm build:examples`.
//  1. no secret, and none of the server's secret variable names, is in any file sent to a browser
//  2. importing the server entry point of commerce-next from a client component breaks the build
import { spawnSync } from "node:child_process";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";

const root = new URL("..", import.meta.url).pathname;
const shop = `${root}examples/nextjs-store`;
const local = await readFile(`${shop}/.env.local`, "utf8").catch(() => "");
const secret = local.match(/COMMERCE_WEBHOOK_SECRET=(\S+)/)?.[1];
if (!secret) throw new Error("Run `pnpm demo:setup` and `pnpm build:examples` first");
const forbidden = [secret, "COMMERCE_SECRET_KEY", "COMMERCE_WEBHOOK_SECRET", "createAdmin is server-only"];
let files = 0;
for (const dir of [`${shop}/.next/static`, `${root}examples/react-store/dist`, `${root}examples/vanilla-js-store/dist`]) {
  for (const file of (await readdir(dir, { recursive: true, withFileTypes: true })).filter(
    (f) => f.isFile() && /\.(js|css|html|map|json|txt)$/.test(f.name),
  )) {
    files++;
    const text = await readFile(`${file.parentPath}/${file.name}`, "utf8");
    for (const word of forbidden)
      if (text.includes(word)) throw new Error(`${file.name} contains ${word === secret ? "the webhook secret" : word}`);
    if (/\b(sk|whsec)_[A-Za-z0-9_-]{20,}/.test(text)) throw new Error(`${file.name} contains something that looks like a secret`);
  }
}
console.log(`${files} browser files contain no secrets`);

const copy = `${root}examples/.boundary-check`;
await rm(copy, { recursive: true, force: true });
try {
  await cp(shop, copy, { recursive: true, verbatimSymlinks: true, filter: (src) => !src.includes(`${shop}/.next`) });
  for (const entry of ["server", "webhooks"]) {
    await mkdir(`${copy}/app/leak`, { recursive: true });
    await writeFile(
      `${copy}/app/leak/page.tsx`,
      `"use client";\nimport * as leak from "@xevnox/commerce-next/${entry}";\nexport default function Page() { return <p>{Object.keys(leak).length}</p>; }\n`,
    );
    const build = spawnSync("npx", ["next", "build"], { cwd: copy, encoding: "utf8" });
    const output = build.stdout + build.stderr;
    if (build.status === 0) throw new Error(`A client component could import @xevnox/commerce-next/${entry}`);
    if (!output.includes("server-only")) throw new Error(`The build failed for another reason:\n${output.slice(-2000)}`);
    console.log(`Importing commerce-next/${entry} from a client component stops the build`);
  }
} finally {
  await rm(copy, { recursive: true, force: true });
}
