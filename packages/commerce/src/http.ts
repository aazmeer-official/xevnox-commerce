export class CommerceError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "CommerceError";
  }
}
export interface HttpOptions {
  apiUrl: string;
  /** Left out for the platform, which sends a token of its own. */
  apiKey?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  retries?: number;
  fetch?: typeof fetch;
}
export interface RequestOptions {
  method?: string;
  body?: unknown;
  /** Sent as is, without JSON encoding. */
  raw?: Uint8Array | Blob;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  query?: object;
  /** What the answer is. Defaults to JSON. */
  as?: "json" | "text" | "blob";
  /** Only for writes the server recognises when they are repeated. */
  repeatable?: boolean;
}

export function createHttp(o: HttpOptions) {
  if (!/^https?:\/\//.test(o.apiUrl ?? "")) throw new CommerceError("CONFIG_ERROR", "apiUrl must be an http(s) URL", 0);
  const doFetch = o.fetch ?? globalThis.fetch.bind(globalThis);
  return async function request<T>(path: string, r: RequestOptions = {}): Promise<T> {
    const url = new URL(o.apiUrl.replace(/\/$/, "") + path);
    for (const [k, v] of Object.entries(r.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
    const method = r.method ?? "GET";
    // Only reads are retried, and writes that carry an idempotency key. Repeating any other write could add an item or charge twice.
    const attempts = method === "GET" || r.repeatable ? (o.retries ?? 2) + 1 : 1;
    for (let attempt = 1; ; attempt++) {
      const timeout = AbortSignal.timeout(o.timeoutMs ?? 15_000);
      let res: Response;
      try {
        res = await doFetch(url, {
          method,
          signal: r.signal ? AbortSignal.any([r.signal, timeout]) : timeout,
          headers: {
            ...(o.apiKey && { "x-api-key": o.apiKey }),
            ...o.headers,
            ...(r.body !== undefined && { "content-type": "application/json" }),
            ...r.headers,
          },
          body: (r.raw as BodyInit | undefined) ?? (r.body === undefined ? undefined : JSON.stringify(r.body)),
        });
      } catch (e) {
        if (r.signal?.aborted) throw new CommerceError("ABORTED", "Request was cancelled", 0);
        if (attempt >= attempts) throw new CommerceError(timeout.aborted ? "TIMEOUT" : "NETWORK_ERROR", (e as Error).message, 0);
        await new Promise((done) => setTimeout(done, 200 * attempt));
        if (r.signal?.aborted) throw new CommerceError("ABORTED", "Request was cancelled", 0);
        continue;
      }
      if (res.ok) return (await (r.as === "text" ? res.text() : r.as === "blob" ? res.blob() : res.json())) as T;
      if (res.status >= 502 && attempt < attempts) {
        await new Promise((done) => setTimeout(done, 200 * attempt));
        continue;
      }
      const err = ((await res.json().catch(() => null)) as any)?.error;
      throw new CommerceError(err?.code ?? "HTTP_ERROR", err?.message ?? res.statusText, res.status, err?.details);
    }
  };
}

/** Random without crypto.randomUUID, which browsers only offer on https pages. */
export const randomKey = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
