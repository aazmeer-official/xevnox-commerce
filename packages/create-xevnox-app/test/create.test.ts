import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Whether a created project really installs, builds and sells something is tried by scripts/check-starters.mjs.
const program = fileURLToPath(new URL("../bin/create-xevnox-app.js", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "create-xevnox-"));
const create = (...args: string[]) => {
  const r = spawnSync(process.execPath, [program, ...args], { cwd: dir, encoding: "utf8", input: "" });
  return { status: r.status, out: r.stdout + r.stderr };
};
const quick = ["--yes", "--no-install", "--pm", "npm"];

describe("create-xevnox-app", () => {
  it.each(["nextjs", "react", "typescript"])("writes a complete %s project with nothing left to fill in", (template) => {
    const { status, out } = create(`my-${template}.shop`, "--template", template, "--currency", "PKR", "--country", "pk", ...quick);
    expect([status, out]).toEqual([0, expect.stringContaining("npm run dev")]);
    const project = join(dir, `my-${template}.shop`);
    const files = readdirSync(project, { recursive: true, encoding: "utf8" }).filter((f) => statSync(join(project, f)).isFile());
    for (const f of files) expect([f, readFileSync(join(project, f), "utf8").match(/__[A-Z_]+__/)]).toEqual([f, null]);
    expect(files.filter((f) => /(^|[\\/])_/.test(f))).toEqual([]);
    for (const need of [".gitignore", "AGENTS.md", "CLAUDE.md", "README.md", "server/.env", "server/.env.example", "shop/package.json"])
      expect(files.map((f) => f.replaceAll("\\", "/"))).toContain(need);
    for (const part of ["", "server", "shop"]) JSON.parse(readFileSync(join(project, part, "package.json"), "utf8"));
    expect(readFileSync(join(project, ".gitignore"), "utf8").split("\n")).toEqual(
      expect.arrayContaining([".env", ".env.local", "node_modules"]),
    );
    const settings = readFileSync(join(project, "server/.env"), "utf8");
    expect(settings).toContain(`DATABASE_URL=postgres://xevnox:xevnox@127.0.0.1:5432/my_${template}_shop\n`);
    expect(readFileSync(join(project, "server/setup.mjs"), "utf8")).toContain('currency: "pkr"');
  });
  it("never touches something that exists", () => {
    writeFileSync(join(dir, "mine"), "precious");
    expect(create("mine", ...quick)).toMatchObject({ status: 1, out: expect.stringContaining("exists already") });
    expect(readFileSync(join(dir, "mine"), "utf8")).toBe("precious");
  });
  it("explains what is wrong, and then writes nothing", () => {
    for (const [args, message] of [
      [[], "Name a folder"],
      [["Bad Name"], "cannot be the name"],
      [["a", "b"], "One folder"],
      [["x1", "--template", "vue"], "There are: nextjs, react, typescript"],
      [["x1", "--template", "constructor"], "There is no template"],
      [["x1", "--currency", "rupees"], "not a currency"],
      [["x1", "--country", "XX"], "not a country"],
      [["x1", "--database-url", "mysql://a@b/c"], "postgres://"],
      [["x1", "--colour", "red"], "Usage"],
    ] as [string[], string][])
      expect([args, create(...args, ...quick)]).toEqual([args, { status: 1, out: expect.stringContaining(message) }]);
    expect(existsSync(join(dir, "x1"))).toBe(false);
  });
});
