import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

interface Cost {
  N: number;
  r: number;
  p: number;
}
/** One of the scrypt settings in OWASP's Password Storage Cheat Sheet. It is stored with every hash, so it can be raised later. */
const COST: Cost = { N: 2 ** 14, r: 8, p: 5 };
/** Hashes without a cost come from before v1.0. */
const OLD: Cost = { N: 2 ** 14, r: 8, p: 1 };
const PREFIX = `scrypt$${COST.N}$${COST.r}$${COST.p}$`;

const derive = (password: string, salt: Buffer, c: Cost) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, { ...c, maxmem: 256 * c.N * c.r }, (e, key) => (e ? reject(e) : resolve(key))),
  );
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${PREFIX}${salt.toString("hex")}$${(await derive(password, salt, COST)).toString("hex")}`;
}
/** Used when the account does not exist, so that answer takes as long as the one for a wrong password. */
const NOBODY = `${PREFIX}${"0".repeat(32)}$${"0".repeat(128)}`;

/** `stronger` is set when the password is right but was stored with an older, cheaper setting. Store it in place of the old hash. */
export async function checkPassword(password: string, stored: string = NOBODY): Promise<{ ok: boolean; stronger?: string }> {
  const old = !stored.startsWith("scrypt$");
  const [N, r, p, salt, hash] = old ? [OLD.N, OLD.r, OLD.p, ...stored.split(":")] : stored.split("$").slice(1);
  const actual = await derive(password, Buffer.from(String(salt), "hex"), { N: Number(N), r: Number(r), p: Number(p) });
  const ok = timingSafeEqual(actual, Buffer.from(String(hash), "hex"));
  // Also worked out for a wrong password. Otherwise the time would tell which accounts still have an old hash.
  const stronger = stored.startsWith(PREFIX) ? undefined : await hashPassword(password);
  return ok ? { ok, stronger } : { ok };
}
