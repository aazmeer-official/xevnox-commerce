// Runs the commands of .github/workflows/ci.yml on this machine, every job in a fresh clone of the last commit, as GitHub would.
// Usage: node scripts/ci-local.mjs [job ...] [--skip "name of a step"]
// PostgreSQL and stripe-mock must be running. TEST_DATABASE_URL, DEMO_DATABASE_URL and STRIPE_MOCK from your shell win over the workflow's.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";

const root = new URL("..", import.meta.url).pathname;
const args = process.argv.slice(2);
const skip = args.flatMap((a, i) => (a === "--skip" ? [args[i + 1]] : []));
const wanted = args.filter((a, i) => a !== "--skip" && args[i - 1] !== "--skip");
const { jobs } = parse(await readFile(`${root}.github/workflows/ci.yml`, "utf8"));
const unknown = wanted.filter((j) => !jobs[j]);
if (unknown.length) throw new Error(`There is no job ${unknown.join(", ")}. Jobs: ${Object.keys(jobs).join(", ")}`);
const changed = execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" });
if (changed) console.log(`Not committed, so not part of this run:\n${changed}`);

const results = [];
for (const [name, job] of Object.entries(jobs)) {
  if (wanted.length && !wanted.includes(name)) continue;
  const dir = await mkdtemp(join(tmpdir(), `xevnox-ci-${name}-`));
  const clone = join(dir, "repository");
  execFileSync("git", ["clone", "--quiet", root, clone]);
  let failed = false;
  for (const step of job.steps) {
    if (!step.run) continue;
    const title = step.name ?? step.run;
    if (failed || skip.includes(title)) {
      results.push([name, title, failed ? "not reached" : "skipped", ""]);
      continue;
    }
    console.log(`\n=== ${name}: ${title}\n$ ${step.run.trim()}`);
    const started = Date.now();
    const env = { ...process.env, CI: "true", ...job.env, ...step.env, RUNNER_TEMP: dir };
    for (const key of ["TEST_DATABASE_URL", "DEMO_DATABASE_URL", "STRIPE_MOCK"]) if (process.env[key]) env[key] = process.env[key];
    const { status } = spawnSync("bash", ["-eo", "pipefail", "-c", step.run], { cwd: clone, env, stdio: ["ignore", "inherit", "inherit"] });
    failed = status !== 0;
    results.push([name, title, failed ? "FAILED" : "passed", `${Math.round((Date.now() - started) / 1000)} s`]);
  }
  await rm(dir, { recursive: true, force: true });
}
console.log(`\nCommit ${execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8" }).trim()}`);
for (const [job, step, result, time] of results) console.log(`${result.padEnd(12)}${job.padEnd(9)}${step}${time && `, ${time}`}`);
if (results.some((r) => r[2] === "FAILED")) process.exit(1);
