import { CommerceError } from "@xevnox/commerce";

export interface Entry<T = unknown> {
  data?: T;
  error?: CommerceError;
  isFetching: boolean;
  updatedAt: number;
  /** How often this was declared out of date. A second time can come while the answer to the first is still on its way. */
  round?: number;
}
const EMPTY: Entry = Object.freeze({ isFetching: false, updatedAt: 0 });
export const toCommerceError = (e: unknown): CommerceError =>
  e instanceof CommerceError ? e : new CommerceError("UNKNOWN", e instanceof Error ? e.message : String(e), 0);

/** A small shared cache. Components asking for the same thing share one request and one result. */
export class QueryStore {
  private entries = new Map<string, Entry>();
  private listeners = new Map<string, Set<() => void>>();
  private inFlight = new Map<string, Promise<unknown>>();
  /** Bumped on every write, so a response that was overtaken by a newer one is dropped. */
  private versions = new Map<string, number>();
  private queue: Promise<unknown> = Promise.resolve();

  get<T>(key: string): Entry<T> {
    return (this.entries.get(key) ?? EMPTY) as Entry<T>;
  }
  subscribe(key: string, listener: () => void): () => void {
    const set = this.listeners.get(key) ?? new Set();
    this.listeners.set(key, set.add(listener));
    return () => {
      set.delete(listener);
    };
  }
  private write(key: string, entry: Entry) {
    this.entries.set(key, entry);
    for (const l of this.listeners.get(key) ?? []) l();
  }
  private bump(key: string) {
    const next = (this.versions.get(key) ?? 0) + 1;
    this.versions.set(key, next);
    this.inFlight.delete(key);
    return next;
  }
  set<T>(key: string, data: T, updatedAt = Date.now()): void {
    this.bump(key);
    this.write(key, { data, isFetching: false, updatedAt, round: this.get(key).round });
  }

  /** Resolves when the data is fresh. Never rejects: failures are stored in the entry. */
  async fetch<T>(key: string, load: () => Promise<T>, o: { staleTime: number; force?: boolean }): Promise<void> {
    const running = this.inFlight.get(key);
    if (running) {
      await running;
      return;
    }
    const current = this.get(key);
    if (!o.force && current.updatedAt && Date.now() - current.updatedAt < o.staleTime) return;
    const version = this.bump(key);
    this.write(key, { ...current, isFetching: true });
    const run = load()
      .then(
        (data): Entry => ({ data, isFetching: false, updatedAt: Date.now() }),
        (e): Entry => ({ data: this.get(key).data, error: toCommerceError(e), isFetching: false, updatedAt: Date.now() }),
      )
      .then((entry) => {
        if (this.versions.get(key) !== version) return;
        this.inFlight.delete(key);
        this.write(key, { ...entry, round: this.get(key).round });
      });
    this.inFlight.set(key, run);
    await run;
  }

  /** Marks matching entries stale. Mounted components refetch; others do so when they are next used. */
  invalidate(prefix: string): void {
    for (const [key, entry] of this.entries) {
      if (key !== prefix && !key.startsWith(`${prefix}:`)) continue;
      this.bump(key);
      this.write(key, { ...entry, isFetching: false, updatedAt: 0, round: (entry.round ?? 0) + 1 });
    }
  }
  /** Forgets matching entries completely, for example after signing out. */
  remove(prefix: string): void {
    for (const key of [...this.entries.keys()])
      if (key === prefix || key.startsWith(`${prefix}:`)) {
        this.bump(key);
        this.write(key, EMPTY);
      }
  }
  /** Runs cart changes one after another, so quick clicks cannot finish in the wrong order. */
  enqueue<T>(run: () => Promise<T>): Promise<T> {
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }
}
