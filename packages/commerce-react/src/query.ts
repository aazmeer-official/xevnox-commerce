"use client";
import type { CommerceError } from "@xevnox/commerce";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useContextValue } from "./provider.js";
import { toCommerceError } from "./store.js";

export interface QueryOptions<T> {
  /** Data fetched on the server. Shown at once and not requested again until it is stale. */
  initialData?: T;
  /** How long a result is reused without a new request. Default 30 seconds. */
  staleTime?: number;
  /** Set false to wait, for example until an id is known. */
  enabled?: boolean;
}
export interface QueryResult<T> {
  data: T | undefined;
  error: CommerceError | undefined;
  /** True until the first result or error arrives. */
  isLoading: boolean;
  /** True during any request, including background refreshes. */
  isFetching: boolean;
  refetch(): Promise<void>;
}

export function useQuery<T>(key: string, load: () => Promise<T>, options: QueryOptions<T> = {}): QueryResult<T> {
  const { store } = useContextValue();
  const { initialData, staleTime = 30_000, enabled = true } = options;
  const loader = useRef(load);
  loader.current = load;
  const entry = useSyncExternalStore(
    useCallback((notify: () => void) => store.subscribe(key, notify), [store, key]),
    () => store.get<T>(key),
    () => store.get<T>(key),
  );
  const stale = entry.updatedAt === 0;
  const seed = useRef(initialData);
  seed.current = initialData;
  // Runs on mount, when the key changes, and when the entry is invalidated.
  useEffect(() => {
    if (!enabled) return;
    const current = store.get(key);
    if (seed.current !== undefined && !current.updatedAt && current.data === undefined) store.set(key, seed.current);
    else if (stale || Date.now() - current.updatedAt >= staleTime) void store.fetch(key, () => loader.current(), { staleTime });
  }, [store, key, enabled, stale, entry.round, staleTime]);
  // null is a real answer ("nobody is signed in"), only undefined means "not loaded yet".
  const data = entry.data !== undefined || entry.error ? entry.data : initialData;
  return {
    data,
    error: entry.error,
    isLoading: enabled && data === undefined && !entry.error,
    isFetching: entry.isFetching,
    refetch: useCallback(() => store.fetch(key, () => loader.current(), { staleTime: 0, force: true }), [store, key]),
  };
}

export interface Mutation<A extends unknown[], T> {
  /** For event handlers. Never rejects: resolves to undefined on failure, with the reason in error. */
  mutate(...args: A): Promise<T | undefined>;
  /** Rejects on failure, for use with try/catch. */
  mutateAsync(...args: A): Promise<T>;
  isPending: boolean;
  error: CommerceError | undefined;
  reset(): void;
}
export function useMutation<A extends unknown[], T>(run: (...args: A) => Promise<T>): Mutation<A, T> {
  const [state, setState] = useState<{ pending: number; error?: CommerceError }>({ pending: 0 });
  const latest = useRef(run);
  latest.current = run;
  const mutateAsync = useCallback(async (...args: A) => {
    setState((s) => ({ pending: s.pending + 1 }));
    try {
      const result = await latest.current(...args);
      setState((s) => ({ ...s, pending: s.pending - 1 }));
      return result;
    } catch (e) {
      const error = toCommerceError(e);
      setState((s) => ({ pending: s.pending - 1, error }));
      throw error;
    }
  }, []);
  return {
    mutateAsync,
    isPending: state.pending > 0,
    error: state.error,
    mutate: useCallback((...args: A) => mutateAsync(...args).catch(() => undefined), [mutateAsync]),
    reset: useCallback(() => setState((s) => ({ pending: s.pending })), []),
  };
}
