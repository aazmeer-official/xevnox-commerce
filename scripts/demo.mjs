// Runs the API and the three storefronts together. Ctrl+C stops all of them.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";

if (!existsSync(".env.demo")) {
  console.error("Run `pnpm demo:setup` first");
  process.exit(1);
}
const mode = process.argv.includes("--production") ? "start" : "dev";
const children = [
  ["inbox", "node", ["scripts/mailbox.mjs"]],
  ["api", "node", ["--env-file=.env.demo", "packages/server/dist/cli.js", "serve"]],
  ...["nextjs-store", "react-store", "vanilla-js-store"].map((name) => [name, "pnpm", ["--dir", `examples/${name}`, mode]]),
].map(([name, command, args]) => {
  const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], detached: true });
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (d) => process.stdout.write(String(d).replace(/^(?=.)/gm, `[${name}] `)));
  child.on("exit", (code) => {
    if (!stopping) {
      console.error(`[${name}] exited with ${code}`);
      stop(1);
    }
  });
  return child;
});
let stopping = false;
function stop(code) {
  stopping = true;
  for (const c of children)
    try {
      process.kill(-c.pid, "SIGTERM");
    } catch {
      /* already gone */
    }
  setTimeout(() => process.exit(code), 1500);
}
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => stop(0));
