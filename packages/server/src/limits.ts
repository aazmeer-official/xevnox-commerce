import { one, type Pool, sha256 } from "./db.js";
import { fail } from "./errors.js";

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
): Promise<{ clear(): Promise<void> }> {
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
    clear: async () => {
      await pool.query("DELETE FROM rate_limits WHERE key=$1", [key]);
    },
  };
}
