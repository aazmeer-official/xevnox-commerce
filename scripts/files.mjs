// Which files belong to the project. In a repository git knows. In an unpacked archive everything does that no build or installation made.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/** The project's folder, with a slash at the end. */
export const root = fileURLToPath(new URL("..", import.meta.url));
/** npx and pnpm are batch files on Windows, and those only start through a shell. */
export const shell = process.platform === "win32";
const MADE = new Set(
  "node_modules dist .next .git .media .demo .load .vitest .docs-check .boundary-check backups test-results playwright-report cache".split(
    " ",
  ),
);
/** Full paths of all files below a folder. */
export async function walk(dir, skip = new Set()) {
  const found = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.isDirectory() ? skip.has(e.name) : !e.isFile()) continue;
    const path = join(dir, e.name);
    if (e.isDirectory()) found.push(...(await walk(path, skip)));
    else found.push(path);
  }
  return found;
}
/** Paths from the root, with "/" on every system. `fromGit` says whether private files in the list would be published. */
export async function projectFiles() {
  const fromGit = existsSync(join(root, ".git"));
  if (!fromGit) return { fromGit, files: (await walk(root, MADE)).map((f) => relative(root, f).replaceAll("\\", "/")) };
  const list = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: root, encoding: "utf8" });
  return { fromGit, files: list.split("\0").filter((f) => f && existsSync(join(root, f))) };
}
