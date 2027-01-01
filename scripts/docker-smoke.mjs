// Builds the image and tests the containers as a whole: start, a sale, files, a crash of the API and of the database, a clean stop,
// updates, backup and restore. It uses a project of its own and removes it at the end.
// Usage: node scripts/docker-smoke.mjs [--https] [--keep]      NODE_IMAGE, POSTGRES_IMAGE and CADDY_IMAGE can name other base images.
import { execFileSync, spawnSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { root } from "./files.mjs";

const [HTTPS, KEEP] = [process.argv.includes("--https"), process.argv.includes("--keep")];
const backups = await mkdtemp(join(tmpdir(), "xevnox-smoke-"));
const env = {
  ...process.env,
  COMPOSE_PROJECT_NAME: "xevnox-smoke",
  POSTGRES_PASSWORD: "any p@ss:w/rd #1 'works'", // On purpose: nobody should have to think about which characters a password may have.
  API_PORT: "4010",
  HTTP_PORT: "8480",
  HTTPS_PORT: "8443",
  API_DOMAIN: "localhost",
  PUBLIC_URL: "https://api.example.com",
  ADMIN_PASSWORD: "smoke-test-password",
  RATE_LIMIT_STRICT_MAX: "300",
};
const API = `http://127.0.0.1:${env.API_PORT}`;
const docker = (...args) =>
  execFileSync("docker", args, { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1e8 }).trim();
const compose = (...args) => docker("compose", "--env-file", "/dev/null", "--profile", "https", "--profile", "tools", ...args);
const container = (service) => compose("ps", "-a", "-q", service);
const inspect = (service, format) => docker("inspect", "-f", format, container(service));

let done = 0;
function check(what, ok, more = "") {
  if (!ok) throw new Error(`${what}${more ? `: ${more}` : ""}`);
  done++;
  console.log(`ok  ${what}`);
}
async function call(method, path, headers = {}, body) {
  const raw = body instanceof Uint8Array;
  const res = await fetch(API + path, {
    method,
    headers: { ...(body && { "content-type": raw ? "image/png" : "application/json" }), ...headers },
    body: raw ? body : body && JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} answered ${res.status}: ${text}`);
  return text.startsWith("{") || text.startsWith("[") ? JSON.parse(text) : text;
}
/** What an authenticator app shows: RFC 6238. */
function totp(secret) {
  const bits = [...secret].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => Number.parseInt(b, 2)));
  const mac = createHmac("sha1", key).update(counter).digest();
  return String((mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
const ready = () =>
  fetch(`${API}/health/ready`).then(
    (r) => r.status,
    () => 0,
  );
async function until(what, test, seconds = 90) {
  const end = Date.now() + seconds * 1000;
  while (!(await test())) {
    if (Date.now() > end) throw new Error(`Never happened: ${what}`);
    await new Promise((r) => setTimeout(r, 300));
  }
}
/** Ends a program from outside, as a crash or the kernel would. `docker kill` would count as a stop on purpose, after which nothing restarts. */
function crash(service) {
  const pid = inspect(service, "{{.State.Pid}}");
  const kill = spawnSync(process.getuid?.() === 0 ? "kill" : "sudo", process.getuid?.() === 0 ? ["-9", pid] : ["kill", "-9", pid]);
  if (kill.status !== 0) throw new Error(`Cannot end process ${pid}`);
}

async function main() {
  const started = Date.now();
  compose("build");
  check(`the image builds (${Math.round((Date.now() - started) / 1000)} s)`, true);
  const size = Number(docker("image", "inspect", "-f", "{{.Size}}", "xevnox-api")) / 1e6;
  const inside = docker(
    "run",
    "--rm",
    "--entrypoint",
    "sh",
    "xevnox-api",
    "-c",
    // Some packages from npm bring tests of their own, so only ours are looked for.
    "id -u; ls -a; find / -xdev \\( -name '.env*' -o -path '*xevnox*' -name '*.test.*' \\) -not -path '/proc/*' 2>/dev/null | head",
  );
  check(
    `it runs as an ordinary user and contains no settings and no tests (${Math.round(size)} MB)`,
    inside.startsWith("1000") && !/\.env|\.test\./.test(inside),
    inside,
  );

  compose("up", "-d", "--wait", "db", "migrate", "api");
  check(
    "database, migrations and API start in the right order",
    (await ready()) === 200 && inspect("migrate", "{{.State.ExitCode}}") === "0",
  );
  const write = spawnSync("docker", ["exec", container("api"), "sh", "-c", "touch /app/changed"], { env });
  check("the program cannot be changed from inside", write.status !== 0);

  // ---- A sale, with a payment method that works without any account: a bank transfer ----
  const made = compose("run", "--rm", "-T", "api", "create-store", "Smoke Store", "PKR", "Asia/Karachi");
  const key = made.match(/pk_\S+/)[0];
  const store = made.match(/store_\w+/)[0];
  compose("run", "--rm", "-T", "api", "create-admin", "owner@example.com", store);
  const session = (await call("POST", "/v1/admin/login", {}, { email: "owner@example.com", password: env.ADMIN_PASSWORD })).token;
  const staff = { "x-admin-token": session };
  const refused = await fetch(`${API}/v1/admin/orders`, { headers: staff });
  check("an owner can do nothing before two-step sign-in is set up", (await refused.text()).includes("MFA_SETUP_REQUIRED"));
  const { secret } = await call("POST", "/v1/admin/me/mfa/setup", staff, {});
  await call("POST", "/v1/admin/me/mfa/enable", staff, { code: totp(secret) });
  await call("PATCH", "/v1/admin/settings", staff, {
    bankTransfer: { bankName: "HBL", accountTitle: "Smoke Store", iban: "PK36SCBL0000001123456702" },
  });
  const { id: method } = await call("POST", "/v1/admin/shipping-methods", staff, { name: "Standard", country: "PK", price: 25000 });
  const image = await call(
    "POST",
    "/v1/admin/media",
    staff,
    Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"),
  );
  const product = await call("POST", "/v1/admin/products", staff, {
    title: "Kettle",
    slug: "kettle",
    status: "active",
    images: [image.url],
    variants: [{ sku: "KTL", title: "Default", price: 300000, stock: 3 }],
  });
  const shop = { "x-api-key": key };
  const { cart, token } = await call("POST", "/v1/carts", shop);
  await call("POST", `/v1/carts/${cart.id}/items`, { ...shop, "x-cart-token": token }, { productId: product.id, quantity: 2 });
  const bought = await call(
    "POST",
    "/v1/checkouts",
    { ...shop, "x-cart-token": token },
    {
      cartId: cart.id,
      email: "buyer@example.com",
      shippingMethodId: method,
      shippingAddress: { name: "Sana Tariq", line1: "12 Mall Road", city: "Lahore", postalCode: "54000", country: "PK" },
    },
  );
  const mine = { ...shop, "x-checkout-token": bought.token };
  const pay = await call("POST", `/v1/checkouts/${bought.checkout.id}/payment`, mine, { provider: "bank_transfer" });
  await call("POST", `/v1/admin/transfers/${pay.providerRef}/confirm`, staff, { amount: 625000, bankReference: "SMOKE-1" });
  const paid = async () => (await call("GET", `/v1/checkouts/${bought.checkout.id}`, mine)).order?.number;
  const stock = async () => (await call("GET", "/v1/admin/products/kettle", staff)).variants[0].onHand;
  const number = await paid();
  check("a customer buys something and staff confirm the money", number > 0 && (await stock()) === 1);
  const picture = `/media/${image.url.split("/").pop()}`;
  const mock = await call("POST", `/v1/checkouts/${bought.checkout.id}/mock-pay`, mine).catch((e) => e.message);
  check("pretended payments do not exist here", mock.includes("404"), mock);

  // ---- Accidents ----
  crash("api");
  await until("the API is back", async () => (await ready()) === 200 && inspect("api", "{{.RestartCount}}") === "1");
  check("the API comes back after a crash", (await paid()) === number);
  crash("db");
  await until("the database is back", async () => (await ready()) === 200 && inspect("db", "{{.RestartCount}}") === "1");
  check(
    "the database comes back after a crash, and the API finds it again without a restart",
    (await paid()) === number && inspect("api", "{{.RestartCount}}") === "1",
  );

  // ---- A clean stop, and everything is still there afterwards ----
  const t = Date.now();
  compose("stop", "api", "db");
  check(
    `both stop cleanly (${Math.round((Date.now() - t) / 100) / 10} s)`,
    inspect("api", "{{.State.ExitCode}}") === "0" && inspect("db", "{{.State.ExitCode}}") === "0",
  );
  compose("rm", "-f", "api", "db", "migrate");
  compose("up", "-d", "--wait", "db", "migrate", "api");
  // This program stood still while Docker worked, so it may still hold a connection to the old container.
  await until("the new API answers", async () => (await ready()) === 200, 10);
  check(
    "new containers find the old orders and pictures",
    (await paid()) === number && (await stock()) === 1 && (await call("GET", picture)).length > 0,
  );

  // ---- HTTPS ----
  if (HTTPS) {
    compose("up", "-d", "--wait", "caddy");
    const curl = (...args) => execFileSync("curl", ["-sS", "--noproxy", "localhost", "-m", "10", ...args], { encoding: "utf8" });
    // The certificate for "localhost" comes from Caddy's own authority, which this check reads from the container instead of switching checks off.
    const ca = join(backups, "ca.crt");
    await until(
      "Caddy has a certificate",
      () => spawnSync("docker", ["cp", `${container("caddy")}:/data/caddy/pki/authorities/local/root.crt`, ca]).status === 0,
      30,
    );
    const secure = (path, ...args) => curl("--cacert", ca, ...args, `https://localhost:${env.HTTPS_PORT}${path}`);
    // The authority exists a moment before the certificate for "localhost" does. Every try checks the certificate.
    await until(
      "HTTPS answers",
      () =>
        spawnSync("curl", ["-sf", "--noproxy", "localhost", "-m", "5", "--cacert", ca, `https://localhost:${env.HTTPS_PORT}/health/ready`])
          .status === 0,
      30,
    );
    check("HTTPS works, with the certificate checked", JSON.parse(secure("/health/ready")).status === "ok");
    check(
      "plain HTTP only leads to HTTPS",
      /^HTTP\/1.1 30[18][\s\S]*location: https:/i.test(curl("-I", `http://localhost:${env.HTTP_PORT}/health/ready`)),
    );
    secure("/v1/downloads/token-in-a-link?a=token-in-a-query", "-H", "x-admin-token: token-in-a-header", "-o", "/dev/null");
    await until("Caddy has written its log", () => compose("logs", "caddy").includes("/v1/downloads/"), 10);
    const log = compose("logs", "caddy");
    check("the proxy's log holds no session, no link and no query", !log.includes("token-in-a"));
    check("the numbers for monitoring are not public", secure("/metrics", "-o", "/dev/null", "-w", "%{http_code}") === "404");
    // Behind the proxy every visitor still has a limit of their own. A made-up address in the request does not give a new one.
    const codes = Array.from(
      { length: 305 },
      (_, i) =>
        `url = "https://localhost:${env.HTTPS_PORT}/v1/store"\nheader = "X-Forwarded-For: 203.0.113.${i % 250}"\noutput = "/dev/null"\nwrite-out = "%{http_code}\\n"`,
    ).join("\nnext\n");
    const answers = execFileSync("curl", ["-sS", "--noproxy", "localhost", "--cacert", ca, "-K", "-"], {
      input: codes.replace(/^url/gm, `cacert = "${ca}"\nurl`),
      encoding: "utf8",
    })
      .trim()
      .split("\n");
    check("an invented address does not get around the request limit", answers.at(-1) === "429", answers.at(-1));
  }

  // ---- Backup and restore ----
  compose("run", "--rm", "-T", "-v", `${backups}:/backups`, "backup");
  // Backups belong to root and nobody else may look inside, so a container looks.
  const look = (command) => compose("run", "--rm", "-T", "-v", `${backups}:/backups`, "--entrypoint", "bash", "backup", "-c", command);
  const finished = () =>
    look("ls /backups")
      .split("\n")
      .filter((f) => f.startsWith("xevnox-"));
  const [folder] = finished();
  const files = look(`ls /backups/${folder}`);
  check("a backup is written", files.includes("database.dump") && files.includes("media.tar.gz"), files);
  compose("exec", "-T", "db", "createdb", "-U", "xevnox", "restored");
  const restored = "postgres://xevnox@db:5432/restored";
  compose(
    "run",
    "--rm",
    "-T",
    "-v",
    `${backups}:/backups`,
    "-e",
    `DATABASE_URL=${restored}`,
    "-e",
    "MEDIA_DIR=/tmp/media",
    "--entrypoint",
    "bash",
    "backup",
    "/deploy/restore.sh",
    `/backups/${folder}`,
  );
  const orders = (db) =>
    compose("exec", "-T", "db", "psql", "-U", "xevnox", "-d", db, "-Atc", "SELECT count(*) || ' ' || sum(total) FROM orders");
  check(
    "and restored into another database with the same orders",
    orders("restored") === orders("xevnox") && orders("restored").startsWith("1 "),
    orders("restored"),
  );
  const doctor = spawnSync(
    "docker",
    ["compose", "--env-file", "/dev/null", "run", "--rm", "-T", "-e", `DATABASE_URL=${restored}`, "api", "doctor"],
    { cwd: root, env, encoding: "utf8" },
  );
  check(
    "the restored data is complete and consistent",
    doctor.status === 0 && doctor.stdout.includes("are consistent"),
    doctor.stdout + doctor.stderr,
  );
  const sums = look(`cat /backups/${folder}/SHA256SUMS`);
  check("the backup carries checksums", sums.split("\n").length >= 3);

  // ---- The same, encrypted and tried out ----
  const request = ["req", "-x509", "-newkey", "rsa:3072", "-nodes", "-days", "30", "-subj", "/CN=smoke"];
  execFileSync("openssl", [...request, "-keyout", join(backups, "backup.key"), "-out", join(backups, "backup.crt")], { stdio: "ignore" });
  const secret2 = ["-e", "BACKUP_VERIFY=1", "-e", "BACKUP_CERT=/backups/backup.crt", "-e", "BACKUP_KEEP=1"];
  compose("run", "--rm", "-T", "-v", `${backups}:/backups`, ...secret2, "backup");
  const kept = finished();
  const inside2 = look(`ls /backups/${kept[0]}`);
  check(
    "a backup is encrypted, restored on trial, and the older one is removed",
    kept.length === 1 && kept[0] !== folder && inside2.includes("database.dump.cms") && !/database\.dump$/m.test(inside2),
    `${kept.join(", ")}: ${inside2}`,
  );
  const noted = compose(
    "exec",
    "-T",
    "db",
    "psql",
    "-U",
    "xevnox",
    "-Atc",
    "SELECT encrypted, restored FROM backup_runs ORDER BY id DESC LIMIT 1",
  );
  check("and the server knows about it", noted === "t|t", noted);
  const schedule = compose("--profile", "backup", "run", "-d", "-v", `${backups}:/backups`, "backup-schedule").split("\n").at(-1);
  const scheduled = docker("inspect", "-f", "{{.State.Status}}", schedule);
  await until(
    "a scheduled backup",
    () => Number(compose("exec", "-T", "db", "psql", "-U", "xevnox", "-Atc", "SELECT count(*) FROM backup_runs")) === 3,
  );
  check("the schedule makes one at once and then waits", scheduled === "running", scheduled);
  console.log(`\n${done} checks passed in ${Math.round((Date.now() - started) / 1000)} s`);
}

try {
  await main();
} catch (e) {
  console.error(`\nFAILED  ${e.message}\n${e.stderr ?? ""}`);
  console.error(
    spawnSync("docker", ["compose", "--env-file", "/dev/null", "logs", "--tail", "40"], { cwd: root, env, encoding: "utf8" }).stdout,
  );
  process.exitCode = 1;
} finally {
  if (!KEEP) {
    // They belong to root, so on a machine where we are not root only a container can remove them.
    spawnSync("docker", [
      "run",
      "--rm",
      "-v",
      `${backups}:/b`,
      "--entrypoint",
      "sh",
      env.POSTGRES_IMAGE ?? "postgres:16",
      "-c",
      "rm -rf /b/*",
    ]);
    compose("--profile", "backup", "down", "-v", "--remove-orphans");
    await rm(backups, { recursive: true, force: true }).catch(() => undefined);
  }
}
