import { randomUUID, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyError } from "fastify";
import { ZodError } from "zod";
import { adminRoutes } from "./admin-routes.js";
import { KEY_WORKS, one, type Pool, pendingMigrations, sha256 } from "./db.js";
import type { EmailProvider } from "./email.js";
import { CommerceError, fail, reasonOf } from "./errors.js";
import { clientKey } from "./limits.js";
import { Metrics } from "./metrics.js";
import { Payments } from "./payments.js";
import { platformRoutes } from "./platform-routes.js";
import { type CommercePlugin, PluginHost, type PluginLogger } from "./plugins.js";
import { MockProvider, type PaymentProvider, ProviderError } from "./providers.js";
import { Reconciliation } from "./reconciliation.js";
import { header, param, type RouteContext } from "./routes.js";
import { Shipping } from "./shipping.js";
import { isImageKey, mediaType, type StorageProvider } from "./storage.js";
import { storefrontRoutes } from "./storefront-routes.js";
import { createWorker } from "./worker.js";

export interface AppOptions {
  pool: Pool;
  plugins?: CommercePlugin[];
  /** Shortcut for a plugin that only adds payment providers. */
  providers?: PaymentProvider[];
  email?: EmailProvider;
  storage?: StorageProvider;
  /** The address under which the internet reaches this API. Needed for download links and for payment pages that send the customer back. */
  publicUrl?: string;
  /** Only accepted when NODE_ENV is explicitly "development" or "test": anyone holding a checkout token could mark it paid. */
  enableMock?: boolean;
  corsOrigins?: string[];
  /** Requests per minute per client IP, in this process. Default 300. */
  rateLimitMax?: number;
  /** The same for signing in, registering, password resets, gift card codes and downloads. Default 20, and never more than rateLimitMax. */
  strictRateLimitMax?: number;
  /** Set when running behind a proxy, otherwise every visitor shares the proxy's IP and one rate limit. */
  trustProxy?: boolean | number | string;
  /** Lets webhooks reach http and private addresses. Development and tests only. */
  allowPrivateWebhooks?: boolean;
  /**
   * "required": staff who can move money or hand out rights must use two-step sign-in. Always so on a live server; "optional", which
   * lets everybody decide, is the default in development and tests and is accepted nowhere else.
   */
  staffMfa?: "required" | "optional";
  /** Turns on GET /metrics for whoever sends this token. */
  metricsToken?: string;
  /** Turns on the routes under /v1/platform for whoever sends this token: accounts, plans, limits and invoices of a hosted service. */
  platformToken?: string;
  /** Who looks after the server. Gets an email when daily backups stop. */
  operatorEmail?: string;
  /** Called for every unexpected error, for example to forward it to an error tracker. It receives no request body and no headers. */
  onError?: (error: unknown, info: { requestId: string; method: string; route: string } | { job: string }) => void;
  logger?: boolean;
}

/** Trusts exactly n proxies in front of the server. */
const trustHops = (n: number) => (_address: string, hop: number) => hop < n;
/** An answer to a request with one of these belongs to one person. */
const PERSONAL_HEADERS = ["x-admin-token", "x-customer-token", "x-cart-token", "x-checkout-token", "x-order-token"];
const SECRET_HEADERS = ["authorization", "x-api-key", ...PERSONAL_HEADERS, "idempotency-key", "stripe-signature", "cookie"];

export async function buildApp(o: AppOptions) {
  const { pool } = o;
  const developing = process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test";
  if (o.enableMock && !developing) throw new Error('Mock payments need NODE_ENV to be "development" or "test"');
  if (o.allowPrivateWebhooks && !developing) throw new Error('Private webhook addresses need NODE_ENV to be "development" or "test"');
  if (o.staffMfa === "optional" && !developing) throw new Error('Optional two-step sign-in needs NODE_ENV to be "development" or "test"');
  if (o.metricsToken !== undefined && o.metricsToken.length < 16) throw new Error("The metrics token needs at least 16 characters");
  if (o.platformToken !== undefined && o.platformToken.length < 32) throw new Error("The platform token needs at least 32 characters");
  // NaN, for example from a mistyped setting, would be no limit at all.
  for (const max of [o.rateLimitMax, o.strictRateLimitMax])
    if (max !== undefined && !(max >= 1)) throw new Error("A request limit must be a number from 1 upwards");

  const app = Fastify({
    bodyLimit: 256 * 1024,
    requestTimeout: 30_000,
    genReqId: () => randomUUID(),
    trustProxy: typeof o.trustProxy === "number" ? trustHops(o.trustProxy) : (o.trustProxy ?? false),
    // Download links carry their token in the address, so the address is cut before it is logged.
    logger: o.logger
      ? {
          redact: SECRET_HEADERS.map((h) => `req.headers["${h}"]`),
          serializers: {
            req: (r) => ({ method: r.method, url: r.url.replace(/(\/v1\/downloads\/)[^/?]+/, "$1...").split("?")[0], ip: r.ip }),
          },
        }
      : false,
  });
  const logger: PluginLogger = o.logger
    ? { info: (m) => app.log.info(m), warn: (m) => app.log.warn(m), error: (m) => app.log.error(m) }
    : console;
  const log = (m: string) => logger.error(m);
  const plugins = new PluginHost(logger);
  plugins.payments.push(...(o.providers ?? []));
  plugins.email = o.email;
  plugins.storage = o.storage;
  await plugins.load(o.plugins ?? []);

  const mock = o.enableMock ? new MockProvider(pool) : undefined;
  const disabled = (storeId: string) => plugins.disabledProviders(pool, storeId);
  const payments = new Payments(pool, [...plugins.payments, ...(mock ? [mock] : [])], { publicUrl: o.publicUrl, disabled, log });
  const reconciliation = new Reconciliation(pool, payments, log);
  const shipping = new Shipping(plugins.shipping, disabled, log);

  // Counted in memory and written once a minute, so counting costs no query per request.
  const usage = new Map<string, number>();
  const usedKeys = new Set<string>();
  const keyUsed = (id: string) => void usedKeys.add(id);
  const flushUsage = async () => {
    for (const [storeId, n] of [...usage]) {
      usage.delete(storeId);
      await pool.query(
        "INSERT INTO store_usage (store_id,day,requests) VALUES ($1, current_date, $2) ON CONFLICT (store_id,day) DO UPDATE SET requests=store_usage.requests+EXCLUDED.requests",
        [storeId, n],
      );
    }
  };
  const flushKeys = async () => {
    if (!usedKeys.size) return;
    const ids = [...usedKeys];
    usedKeys.clear();
    // Old keys that nobody needs any more can be found this way. Some minutes more or less do not matter.
    await pool.query(
      "UPDATE api_keys SET last_used_at=now() WHERE id = ANY($1) AND (last_used_at IS NULL OR last_used_at < now() - interval '5 minutes')",
      [ids],
    );
  };
  const worker = createWorker({
    pool,
    payments,
    reconciliation,
    plugins,
    flushUsage: async () => {
      await flushUsage();
      await flushKeys();
    },
    operatorEmail: o.operatorEmail,
    webhooks: { allowPrivate: o.allowPrivateWebhooks },
    log: (e) => {
      log((e as Error)?.stack ?? String(e));
      o.onError?.(e, { job: "worker" });
    },
  });
  const metrics = o.metricsToken ? new Metrics(pool) : undefined;

  await app.register(helmet, {
    contentSecurityPolicy: { directives: { "img-src": ["'self'", "data:", "https:", "http:"], "upgrade-insecure-requests": null } },
  });
  await app.register(cors, {
    origin: o.corsOrigins ?? false,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    exposedHeaders: ["x-request-id", "content-disposition"],
    maxAge: 600,
  });
  await app.register(rateLimit, {
    max: o.rateLimitMax ?? 300,
    timeWindow: "1 minute",
    keyGenerator: (req) => clientKey(req.ip),
    errorResponseBuilder: () => new CommerceError("RATE_LIMITED", "Too many requests"),
  });
  app.addHook("onRequest", async (req, reply) => {
    reply.header("x-request-id", req.id);
  });
  if (metrics)
    app.addHook("onResponse", async (req, reply) =>
      metrics.observe(req.method, req.routeOptions.url ?? "unknown", reply.statusCode, reply.elapsedTime / 1000),
    );

  // A request that is still open when the server stops gets its answer, and then its connection ends. Otherwise a client that
  // keeps connections alive would hold up the shutdown for more than a minute.
  let closing = false;
  app.addHook("preClose", async () => {
    closing = true;
  });
  app.addHook("onSend", async (req, reply) => {
    if (closing) reply.header("connection", "close");
    // A cache in front of the API, such as a CDN, must never give the answer for one person to somebody else.
    if (!reply.hasHeader("cache-control") && (/^\/v1\/(admin|platform)/.test(req.url) || PERSONAL_HEADERS.some((h) => req.headers[h])))
      reply.header("cache-control", "private, no-store");
  });

  // Keep the exact bytes: webhook signatures are computed over the raw body.
  const fromProvider = (url: string) => url.startsWith("/webhooks/") || url.startsWith("/payments/");
  // Fastify's own parser refuses "__proto__" and "constructor.prototype", however they are written.
  const parseJson = app.getDefaultJsonParser("error", "error");
  app.addContentTypeParser("application/json", { parseAs: "buffer" }, (req, body, done) => {
    (req as unknown as { rawBody: Buffer }).rawBody = body as Buffer;
    if (fromProvider(req.url) || !body.length) return done(null, undefined);
    parseJson(req, body.toString(), (e, value) => done(e && new CommerceError("VALIDATION_ERROR", "Invalid JSON"), value));
  });
  app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "buffer" }, (req, body, done) => {
    if (!fromProvider(req.url)) return done(new CommerceError("VALIDATION_ERROR", "Send JSON"));
    (req as unknown as { rawBody: Buffer }).rawBody = body as Buffer;
    done(null, undefined);
  });
  for (const type of [/^image\//, "application/octet-stream"])
    app.addContentTypeParser(type, { parseAs: "buffer" }, (_req, body, done) => done(null, body));
  app.setNotFoundHandler((_req, reply) => reply.status(404).send({ error: { code: "NOT_FOUND", message: "Unknown route" } }));
  app.setErrorHandler((error: FastifyError | CommerceError | ZodError, request, reply) => {
    let e: CommerceError;
    const status = (error as FastifyError).statusCode ?? 500;
    const code = (error as { code?: string }).code;
    if (error instanceof CommerceError) e = error;
    else if (error instanceof ZodError)
      e = new CommerceError(
        "VALIDATION_ERROR",
        `Please check: ${[...new Set(error.issues.map((i) => i.path.join(".") || "the whole input"))].join(", ")}`,
        error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      );
    else if (code === "23505") e = new CommerceError("CONFLICT", "A record with these values already exists");
    else if (code === "23503") e = new CommerceError("CONFLICT", "Something this belongs to was removed at the same moment");
    else if (code === "22021" || code === "22P05")
      e = new CommerceError("VALIDATION_ERROR", "The text contains characters that cannot be stored");
    else if (code === "40P01" || code === "40001")
      e = new CommerceError("CONFLICT", "Too many changes at the same moment, please try again");
    // Only for what Fastify itself refuses. On any other error a status code belongs to somebody else's API, such as a file store.
    else if (code?.startsWith("FST_") && status < 500)
      e = new CommerceError("VALIDATION_ERROR", status === 413 ? "Request body is too large" : "Bad request");
    else {
      const provider = error instanceof ProviderError ? `Payment provider ${error.provider}: ${error.message}` : undefined;
      request.log.error(error, provider);
      if (!o.logger) log(provider ?? (error as Error).stack ?? String(error));
      o.onError?.(error, { requestId: request.id, method: request.method, route: request.routeOptions.url ?? "unknown" });
      // No details leave the server. The id leads from a customer's message to the log line.
      const requestId = { requestId: request.id };
      if (error instanceof ProviderError)
        e = new CommerceError(
          "UNAVAILABLE",
          request.url.startsWith("/v1/admin/")
            ? `The payment provider ${error.provider} reported a problem: ${error.message}`
            : "This payment method does not work at the moment. Please try again, or choose another way to pay",
          requestId,
        );
      else if (/timeout exceeded when trying to connect|ECONNREFUSED|Connection terminated/.test(reasonOf(error)))
        e = new CommerceError("UNAVAILABLE", "The service is busy, please try again in a moment", requestId);
      else e = new CommerceError("INTERNAL_ERROR", "Something went wrong", requestId);
    }
    reply.status(e.status).send({ error: { code: e.code, message: e.message, details: e.details } });
  });

  // ---- Operations ----
  const open = { config: { rateLimit: false as const } };
  const description = await readFile(new URL("../openapi.json", import.meta.url));
  app.get("/v1/openapi.json", open, async (_req, reply) => reply.type("application/json; charset=utf-8").send(description));
  app.get("/health/live", open, async () => ({ status: "ok" }));
  const ready = async () => {
    const missing = await pendingMigrations(pool);
    if (missing.length) fail("UNAVAILABLE", "Database migrations are missing", { missing });
    return { status: "ok" };
  };
  app.get("/health/ready", open, ready);
  app.get("/health", open, ready);
  if (metrics) {
    const expected = Buffer.from(sha256(o.metricsToken!));
    app.get("/metrics", open, async (req, reply) => {
      const given = Buffer.from(sha256(header(req, "authorization").replace(/^Bearer /, "")));
      if (!timingSafeEqual(given, expected)) fail("UNAUTHORIZED", "Send the metrics token as a bearer token");
      return reply.type("text/plain; version=0.0.4; charset=utf-8").send(await metrics.text(worker));
    });
  }
  if (plugins.storage?.read) {
    app.get("/media/:key", open, async (req, reply) => {
      const key = param(req, "key");
      // Only names that storeImage() gives. A storage provider may keep sold files in the same place.
      const body = (isImageKey(key) && (await plugins.storage!.read!(key))) || fail("NOT_FOUND", "Image not found");
      // Storefronts run on other origins and must be able to show these images.
      return reply
        .type(mediaType(key))
        .header("cache-control", "public, max-age=31536000, immutable")
        .header("cross-origin-resource-policy", "cross-origin")
        .send(body);
    });
  }

  const context: RouteContext = {
    staffMfaRequired: (o.staffMfa ?? (developing ? "optional" : "required")) === "required",
    app,
    pool,
    payments,
    reconciliation,
    plugins,
    shipping,
    mock,
    log,
    allowPrivateWebhooks: o.allowPrivateWebhooks ?? false,
    keyUsed,
    publicUrl: o.publicUrl,
    strict: {
      config: { rateLimit: { max: Math.min(o.strictRateLimitMax ?? 20, o.rateLimitMax ?? 300), timeWindow: "1 minute" } },
    },
    async auth(req) {
      const row = await one(
        pool,
        `SELECT k.id, k.store_id, s.status FROM api_keys k JOIN stores s ON s.id=k.store_id WHERE k.key_hash=$1 AND ${KEY_WORKS}`,
        [sha256(header(req, "x-api-key"))],
      );
      if (!row) fail("UNAUTHORIZED", "Invalid API key");
      if (row.status === "suspended") fail("STORE_SUSPENDED", "This store is not available at the moment");
      keyUsed(row.id);
      usage.set(row.store_id, (usage.get(row.store_id) ?? 0) + 1);
      return row.store_id;
    },
  };
  storefrontRoutes(context);
  await adminRoutes(context);
  if (o.platformToken) await platformRoutes(context, o.platformToken, worker);
  app.addHook("onClose", async () => {
    await worker.stop();
    await flushUsage().catch(log);
    metrics?.close();
    await plugins.close();
  });
  return { app, payments, reconciliation, plugins, worker };
}
