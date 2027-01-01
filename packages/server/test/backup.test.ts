import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkIntegrity, createPool } from "@xevnox/commerce-server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { type Env, pool, setup } from "./helpers.js";

/** The scripts in deploy/, with the real PostgreSQL tools and openssl. */
const DEPLOY = fileURLToPath(new URL("../../../deploy/", import.meta.url));
const DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://xev:xev@127.0.0.1:5432/xevnox_test";
const dir = mkdtempSync(join(tmpdir(), "xev-backup-"));
const [cert, key, media] = [join(dir, "backup.crt"), join(dir, "backup.key"), join(dir, "media")];
const script = (name: string, args: string[], env: Record<string, string> = {}) => {
  const r = spawnSync("bash", [join(DEPLOY, name), ...args], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, HOME: dir, DATABASE_URL, MEDIA_DIR: media, ...env } as unknown as NodeJS.ProcessEnv,
  });
  return { status: r.status, out: r.stdout.trim(), all: r.stdout + r.stderr };
};
const databases = async () => (await pool.query("SELECT datname FROM pg_database WHERE datname LIKE 'xevnox_verify_%'")).rows;
const sent: { to: string; subject: string }[] = [];
let env: Env;
beforeAll(async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  env = await setup({
    operatorEmail: "operator@example.com",
    email: { send: async (m) => void sent.push(m) },
    metricsToken: "a-token-for-metrics",
  });
  await env.buy(env.shop(), (await env.product(5)).id, 2);
  execFileSync("mkdir", [media]);
  writeFileSync(join(media, "picture.png"), "a picture");
  const request = ["req", "-x509", "-newkey", "rsa:3072", "-nodes", "-days", "3650", "-subj", "/CN=backup", "-keyout", key, "-out", cert];
  execFileSync("openssl", request, { stdio: "ignore" });
});
afterAll(() => env.teardown());

describe("backups", () => {
  it("are tried out, encrypted for somebody else's key, and come back whole", async () => {
    const made = script("backup.sh", [join(dir, "a")], { BACKUP_CERT: cert, BACKUP_VERIFY: "1" });
    expect(made.all).toBe(`${made.out}\n`);
    expect(readdirSync(made.out).sort()).toEqual(["SHA256SUMS", "contents.txt", "database.dump.cms", "media.tar.gz.cms"]);
    expect(readFileSync(join(made.out, "database.dump.cms")).includes("buyer@example.com")).toBe(false);
    expect(await databases()).toEqual([]);
    expect((await pool.query("SELECT encrypted, restored, bytes > 1000 AS big FROM backup_runs")).rows).toEqual([
      { encrypted: true, restored: true, big: true },
    ]);

    const url = DATABASE_URL.replace(/[^/]+$/, "xevnox_restored_test");
    await pool.query("DROP DATABASE IF EXISTS xevnox_restored_test");
    await pool.query("CREATE DATABASE xevnox_restored_test");
    const target = { DATABASE_URL: url, MEDIA_DIR: join(dir, "new-media") };
    expect(script("restore.sh", [made.out], target).all).toContain("This backup is encrypted");
    const other = join(dir, "other.key");
    execFileSync("openssl", ["genrsa", "-out", other, "3072"], { stdio: "ignore" });
    expect(script("restore.sh", [made.out], { ...target, BACKUP_KEY: other, BACKUP_CERT: cert }).status).not.toBe(0);
    expect(script("restore.sh", [made.out], { ...target, BACKUP_KEY: key, BACKUP_CERT: cert }).status).toBe(0);
    const copy = createPool(url);
    expect((await copy.query("SELECT total FROM orders")).rows).toEqual((await pool.query("SELECT total FROM orders")).rows);
    expect(await checkIntegrity(copy)).toEqual([]);
    await copy.end();
    expect(readFileSync(join(dir, "new-media/picture.png"), "utf8")).toBe("a picture");
    await pool.query("DROP DATABASE xevnox_restored_test");
  }, 60_000);
  it("are not made with tools of another version than the server", () => {
    // What GitHub's machines had: pg_dump 17 writes a setting that PostgreSQL 16 refuses when the backup is restored.
    const tools = mkdtempSync(join(dir, "tools-"));
    writeFileSync(join(tools, "pg_dump"), "#!/bin/sh\necho 'pg_dump (PostgreSQL) 99.1'\n", { mode: 0o755 });
    const r = script("backup.sh", [join(dir, "other")], { PATH: `${tools}:${process.env.PATH}` });
    expect(r.status).toBe(1);
    expect(r.all).toContain("pg_dump has version 99 and the database 16");
    expect(existsSync(join(dir, "other"))).toBe(false);
  });
  it("that were changed are refused", () => {
    const { out } = script("backup.sh", [join(dir, "b")], { BACKUP_CERT: cert });
    const file = join(out, "database.dump.cms");
    const bytes = readFileSync(file);
    bytes[bytes.length - 100]! ^= 1;
    writeFileSync(file, bytes);
    const again = { DATABASE_URL, BACKUP_KEY: key, BACKUP_CERT: cert };
    expect(script("restore.sh", [out], again).status).not.toBe(0);
    // Somebody who also corrects the checksums is stopped by the encryption itself.
    expect(
      spawnSync("openssl", ["cms", "-decrypt", "-binary", "-inform", "DER", "-in", file, "-inkey", key, "-out", "/dev/null"]).status,
    ).not.toBe(0);
  });
  it("are not written at all when they should be secret and cannot be", () => {
    expect(script("backup.sh", [join(dir, "c")], { BACKUP_CERT: join(dir, "missing.crt") }).status).not.toBe(0);
    expect(existsSync(join(dir, "c"))).toBe(false);
  });
  it("leave nothing behind when the trial fails, and do not count", async () => {
    const before = (await pool.query("SELECT count(*)::int AS n FROM backup_runs")).rows[0].n;
    await pool.query("UPDATE payments SET amount=amount+1 WHERE order_id IS NOT NULL");
    const made = script("backup.sh", [join(dir, "d")], { BACKUP_VERIFY: "1" });
    await pool.query("UPDATE payments SET amount=amount-1 WHERE order_id IS NOT NULL");
    expect(made.status).not.toBe(0);
    expect(made.all).toContain("The restored trial differs");
    expect(readdirSync(join(dir, "d")).every((f) => f.startsWith("incomplete-"))).toBe(true);
    expect(await databases()).toEqual([]);
    expect((await pool.query("SELECT count(*)::int AS n FROM backup_runs")).rows[0].n).toBe(before);
  });
  it("are kept as long as asked, and nothing else in the folder is touched", () => {
    const folder = join(dir, "e");
    for (const d of ["20260101T000000Z", "20260102T000000Z", "20260103T000000Z"])
      execFileSync("mkdir", ["-p", join(folder, `xevnox-${d}`)]);
    execFileSync("mkdir", [join(folder, "xevnox-20250101T000000Z-keep")]);
    const { out } = script("backup.sh", [folder], { BACKUP_KEEP: "2" });
    expect(readdirSync(folder).sort()).toEqual(["xevnox-20250101T000000Z-keep", "xevnox-20260103T000000Z", out.split("/").at(-1)].sort());
    expect(script("backup.sh", [folder], { BACKUP_KEEP: "0" }).status).not.toBe(0);
  });
  it("that stop coming are reported", async () => {
    await env.worker.runOnce();
    expect(sent.filter((m) => m.to === "operator@example.com")).toEqual([]);
    await pool.query("UPDATE backup_runs SET finished_at=now()-interval '27 hours'");
    await expect(env.worker.runOnce()).rejects.toThrow("The newest backup is 27 hours old");
    expect(sent.filter((m) => m.to === "operator@example.com")).toMatchObject([{ subject: "Backups have stopped" }]);
    const text = await (await fetch(`${env.url}/metrics`, { headers: { authorization: "Bearer a-token-for-metrics" } })).text();
    expect(text).toMatch(/xevnox_backup_last_success_seconds \d{10}/);
  });
});
