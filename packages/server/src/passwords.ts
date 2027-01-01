import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { availableParallelism } from "node:os";
import { fail } from "./errors.js";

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

/**
 * One hash keeps a processor busy for about a tenth of a second. Without a limit, a rush of sign-ins would slow down everybody who is
 * buying, and would take all threads that Node.js also needs to look up addresses. So one processor and one thread always stay free.
 */
const AT_ONCE = Math.max(1, Math.min(3, availableParallelism() - 1));
const MAX_WAITING = 100;
const waiting: (() => void)[] = [];
let running = 0;
async function derive(password: string, salt: Buffer, c: Cost): Promise<Buffer> {
  if (running < AT_ONCE) running++;
  else if (waiting.length >= MAX_WAITING) fail("UNAVAILABLE", "Too many people are signing in, please try again in a moment");
  else await new Promise<void>((next) => waiting.push(next)); // Whoever finishes hands over the place, so "running" stays the same.
  try {
    return await new Promise((resolve, reject) =>
      scrypt(password, salt, 64, { ...c, maxmem: 256 * c.N * c.r }, (e, key) => (e ? reject(e) : resolve(key))),
    );
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}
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
