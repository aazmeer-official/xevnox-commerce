// Packs every package as npm would receive it. Usage: node scripts/pack.mjs <folder>      Build first.
import { execFileSync } from "node:child_process";
import { mkdir, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { root, shell } from "./files.mjs";

if (!process.argv[2]) throw new Error("Name the folder: node scripts/pack.mjs <folder>");
const target = resolve(process.argv[2]);
await mkdir(target, { recursive: true });
for (const name of await readdir(`${root}packages`))
  execFileSync("pnpm", ["pack", "--pack-destination", target], {
    cwd: `${root}packages/${name}`,
    shell,
    stdio: ["ignore", "ignore", "inherit"],
  });
console.log((await readdir(target)).join("\n"));
