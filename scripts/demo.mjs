// Runs the API, an inbox and the three storefronts together. Ctrl+C stops all of them.
// --production serves the finished builds. --reuse does nothing when the demo is running already.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const WINDOWS = process.platform === "win32";
const ADDRESSES = [
  ["Taana, Next.js", "http://localhost:3000"],
  ["Kilohertz, React", "http://localhost:3001"],
  ["Nukkar, plain JavaScript", "http://localhost:3002"],
  ["Admin dashboard", "http://localhost:4000/admin"],
  ["Inbox of the demo", "http://localhost:8025"],
];
const answers = (url) =>
  fetch(url, { signal: AbortSignal.timeout(20_000) }).then(
    (r) => r.ok,
    () => false,
  );

if (process.argv.includes("--reuse") && (await Promise.all(ADDRESSES.map(([, url]) => answers(url)))).every(Boolean)) {
  console.log("Everything is running already");
  await new Promise(() => setInterval(() => undefined, 1e6)); // until whoever started this ends it
}
if (!existsSync(".env.demo")) {
  console.error("Run `pnpm demo:setup` first");
  process.exit(1);
}
let stopping = false;
const mode = process.argv.includes("--production") ? "start" : "dev";
const children = [
  ["inbox", process.execPath, ["scripts/mailbox.mjs"]],
  ["api", process.execPath, ["--env-file=.env.demo", "packages/server/dist/cli.js", "serve"]],
  ...["nextjs-store", "react-store", "vanilla-js-store"].map((name) => [name, "pnpm", ["--dir", `examples/${name}`, mode]]),
].map(([name, command, args]) => {
  const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], detached: !WINDOWS, shell: WINDOWS && command === "pnpm" });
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
function stop(code) {
  stopping = true;
  // The shops start programs of their own, and all of them have to end.
  for (const c of children)
    try {
      if (WINDOWS) spawnSync("taskkill", ["/pid", String(c.pid), "/T", "/F"]);
      else process.kill(-c.pid, "SIGTERM");
    } catch {
      /* already gone */
    }
  setTimeout(() => process.exit(code), 1500);
}
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => stop(0));

for (const [, url] of ADDRESSES) while (!stopping && !(await answers(url))) await new Promise((r) => setTimeout(r, 250));
// The browser tests wait for this line.
if (!stopping)
  console.log(`\nEverything is running. Ctrl+C stops it.\n${ADDRESSES.map(([name, url]) => `  ${name.padEnd(26)}${url}`).join("\n")}\n`);
