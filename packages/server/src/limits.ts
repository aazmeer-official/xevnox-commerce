import { isIPv6 } from "node:net";
import { one, type Pool, sha256 } from "./db.js";
import { fail } from "./errors.js";

/** One home connection owns a whole /64 of IPv6 addresses, so counting single addresses would limit nobody. */
export function clientKey(ip: string): string {
  if (!isIPv6(ip)) return ip;
  if (ip.startsWith("::ffff:") && ip.includes(".")) return ip.slice(7);
  const [head = "", tail = ""] = ip.split("%")[0]!.split("::");
  const left = head.split(":").filter(Boolean);
  const right = tail.split(":").filter(Boolean);
  const all = ip.includes("::") ? [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right] : left;
  return `${all
    .slice(0, 4)
    .map((g) => Number.parseInt(g, 16).toString(16))
    .join(":")}::/64`;
}

/**
 * Counts attempts in PostgreSQL, so the limit holds across every server instance and survives restarts.
 * Used for the few sensitive actions; ordinary traffic uses the cheaper in-memory limiter.
 */
export async function limitAttempts(
  pool: Pool,
  scope: string,
  parts: string[],
  max: number,
  windowSeconds: number,
): Promise<{ clear(): Promise<void>; undo(): Promise<void> }> {
  const key = `${scope}:${sha256(parts.join("\n"))}`;
  const row = await one(
    pool,
    `INSERT INTO rate_limits VALUES ($1, 1, now() + make_interval(secs => $2))
    ON CONFLICT (key) DO UPDATE SET count = CASE WHEN rate_limits.reset_at <= now() THEN 1 ELSE rate_limits.count + 1 END,
      reset_at = CASE WHEN rate_limits.reset_at <= now() THEN EXCLUDED.reset_at ELSE rate_limits.reset_at END RETURNING count`,
    [key, windowSeconds],
  );
  if (row.count > max) fail("RATE_LIMITED", "Too many attempts, please try again later");
  return {
    /** For actions tied to one account: the right password proves who it is. */
    clear: async () => {
      await pool.query("DELETE FROM rate_limits WHERE key=$1", [key]);
    },
    /** For codes: this one try does not count, but earlier wrong ones still do. Otherwise one valid code would allow endless guessing. */
    undo: async () => {
      await pool.query("UPDATE rate_limits SET count=GREATEST(count-1,0) WHERE key=$1", [key]);
    },
  };
}
