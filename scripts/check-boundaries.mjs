// Proves that server code cannot end up in a browser: importing a server entry point of commerce-next from a client component has to
// break the build of a Next.js shop. Whether anything secret is in the files that browsers download is checked by check-secrets.mjs.
import { spawnSync } from "node:child_process";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { root, shell } from "./files.mjs";

const shop = `${root}examples/nextjs-store`;
const copy = `${root}examples/.boundary-check`;
const env = {
  ...process.env,
  NEXT_PUBLIC_COMMERCE_API_URL: "http://localhost:4000",
  NEXT_PUBLIC_COMMERCE_PUBLIC_KEY: "pk_only_for_building",
};
const build = () => {
  const { status, stdout, stderr } = spawnSync("npx", ["next", "build"], { cwd: copy, env, shell, encoding: "utf8" });
  return { works: status === 0, output: stdout + stderr };
};
await rm(copy, { recursive: true, force: true });
try {
  await cp(shop, copy, { recursive: true, verbatimSymlinks: true, filter: (src) => !/[\\/](\.next|\.env\.local)([\\/]|$)/.test(src) });
  const before = build();
  if (!before.works) throw new Error(`The shop does not build even without the forbidden import:\n${before.output.slice(-2000)}`);
  for (const entry of ["@xevnox/commerce-next/server", "@xevnox/commerce-next/webhooks", "xevnox/next/server", "xevnox/next/webhooks"]) {
    await mkdir(`${copy}/app/leak`, { recursive: true });
    await writeFile(
      `${copy}/app/leak/page.tsx`,
      `"use client";\nimport * as leak from "${entry}";\nexport default function Page() { return <p>{Object.keys(leak).length}</p>; }\n`,
    );
    const { works, output } = build();
    if (works) throw new Error(`A client component could import ${entry}`);
    if (!output.includes("server-only")) throw new Error(`The build failed for another reason:\n${output.slice(-2000)}`);
    console.log(`Importing ${entry} from a client component stops the build`);
  }
} finally {
  await rm(copy, { recursive: true, force: true });
}
