import { one, type Q } from "./db.js";

/** A day, and two hours for a large database or a slow night. */
export const backupIsLate = (hours: number): boolean => hours > 26;
/** Hours since deploy/backup.sh last finished. Null when it never has. */
export const backupAge = async (q: Q): Promise<number | null> =>
  (await one(q, "SELECT extract(epoch FROM now() - max(finished_at))::float8 / 3600 AS hours FROM backup_runs"))?.hours ?? null;
