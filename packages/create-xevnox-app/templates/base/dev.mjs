// "dev" and "start" run the commerce server and the shop together, "start" with the finished build of the shop.
// "build" and "doctor" run one script and wait for it.
import { spawn } from "node:child_process";

const runner = process.env.npm_execpath ?? "npm"; // The package manager that started this.
const run = (folder, script) => {
  const script_ = /\.[cm]?js$/.test(runner);
  return spawn(script_ ? process.execPath : runner, [...(script_ ? [runner] : []), "run", script], {
    cwd: new URL(`./${folder}/`, import.meta.url),
    stdio: "inherit",
    shell: !script_ && process.platform === "win32",
  });
};
const task = process.argv[2] ?? "dev";
if (task === "doctor") run("server", "doctor").on("exit", (code) => process.exit(code ?? 1));
else if (task !== "dev" && task !== "start") run("shop", task).on("exit", (code) => process.exit(code ?? 1));
else {
  const both = [run("server", task), run("shop", task)];
  // When one of them ends, the other is of no use.
  const end = (code) => {
    process.exitCode ??= code ?? 0;
    for (const p of both) p.kill("SIGTERM");
  };
  for (const p of both) p.on("exit", end);
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => end(0));
}
