import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyError } from "fastify";
import { ZodError } from "zod";
import { adminRoutes } from "./admin-routes.js";
import { one, type Pool, sha256 } from "./db.js";
import type { EmailProvider } from "./email.js";
import { CommerceError, fail } from "./errors.js";
import { Payments } from "./payments.js";
import { type CommercePlugin, PluginHost, type PluginLogger } from "./plugins.js";
import { MockProvider, type PaymentProvider } from "./providers.js";
import { header, param, type RouteContext } from "./routes.js";
import { Shipping } from "./shipping.js";
import { mediaType, type StorageProvider } from "./storage.js";
import { storefrontRoutes } from "./storefront-routes.js";
import { createWorker } from "./worker.js";

export interface AppOptions {
  pool: Pool;
  plugins?: CommercePlugin[];
  /** Shortcut for a plugin that only adds payment providers. */
  providers?: PaymentProvider[];
  email?: EmailProvider;
  storage?: StorageProvider;
  /** Only accepted when NODE_ENV is explicitly "development" or "test": anyone holding a checkout token could mark it paid. */
  enableMock?: boolean;
  corsOrigins?: string[];
  /** Requests per minute per client IP, in this process. */
  rateLimitMax?: number;
  /** Set when running behind a proxy, otherwise every visitor shares the proxy's IP and one rate limit. */
  trustProxy?: boolean | number | string;
  /** Lets webhooks reach http and private addresses. Development and tests only. */
  allowPrivateWebhooks?: boolean;
  logger?: boolean;
}

/** Trusts exactly n proxies in front of the server. */
const trustHops = (n: number) => (_address: string, hop: number) => hop < n;
const SECRET_HEADERS = [
  "authorization",
  "x-api-key",
  "x-customer-token",
  "x-cart-token",
  "x-checkout-token",
  "x-admin-token",
  "idempotency-key",
];

export async function buildApp(o: AppOptions) {
  const { pool } = o;
  const developing = process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test";
  if (o.enableMock && !developing) throw new Error('Mock payments need NODE_ENV to be "development" or "test"');
  if (o.allowPrivateWebhooks && !developing) throw new Error('Private webhook addresses need NODE_ENV to be "development" or "test"');

  const app = Fastify({
    bodyLimit: 256 * 1024,
    trustProxy: typeof o.trustProxy === "number" ? trustHops(o.trustProxy) : (o.trustProxy ?? false),
    logger: o.logger ? { redact: SECRET_HEADERS.map((h) => `req.headers["${h}"]`) } : false,
  });
  const pluginLogger: PluginLogger = o.logger
    ? { info: (m) => app.log.info(m), warn: (m) => app.log.warn(m), error: (m) => app.log.error(m) }
    : console;
  const plugins = new PluginHost(pluginLogger);
  plugins.payments.push(...(o.providers ?? []));
  plugins.email = o.email;
  plugins.storage = o.storage;
  await plugins.load(o.plugins ?? []);

  const mock = o.enableMock ? new MockProvider(pool) : undefined;
  const payments = new Payments(pool, [...plugins.payments, ...(mock ? [mock] : [])]);
  const shipping = new Shipping(plugins.shipping, (m) => pluginLogger.error(m));
  const worker = createWorker({
    pool,
    payments,
    plugins,
    webhooks: { allowPrivate: o.allowPrivateWebhooks },
    log: (e) => pluginLogger.error((e as Error)?.stack ?? String(e)),
  });

  await app.register(helmet, {
    contentSecurityPolicy: { directives: { "img-src": ["'self'", "data:", "https:", "http:"], "upgrade-insecure-requests": null } },
  });
  await app.register(cors, { origin: o.corsOrigins ?? false, methods: ["GET", "POST", "PUT", "PATCH", "DELETE"] });
  await app.register(rateLimit, { max: o.rateLimitMax ?? 300, timeWindow: "1 minute" });
  // Keep the exact bytes: webhook signatures are computed over the raw body.
  app.addContentTypeParser("application/json", { parseAs: "buffer" }, (req, body, done) => {
    (req as unknown as { rawBody: Buffer }).rawBody = body as Buffer;
    if (req.url.startsWith("/webhooks/") || !body.length) return done(null, undefined);
    try {
      done(null, JSON.parse(body.toString()));
    } catch {
      done(new CommerceError("VALIDATION_ERROR", "Invalid JSON"));
    }
  });
  app.addContentTypeParser(/^image\//, { parseAs: "buffer" }, (_req, body, done) => done(null, body));
  app.setNotFoundHandler((_req, reply) => reply.status(404).send({ error: { code: "NOT_FOUND", message: "Unknown route" } }));
  app.setErrorHandler((error: FastifyError | CommerceError | ZodError, request, reply) => {
    let e: CommerceError;
    const status = (error as FastifyError).statusCode ?? 500;
    if (error instanceof CommerceError) e = error;
    else if (error instanceof ZodError)
      e = new CommerceError(
        "VALIDATION_ERROR",
        "Invalid input",
        error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      );
    else if (error.code === "23505") e = new CommerceError("CONFLICT", "A record with these values already exists");
    else if (status === 429) e = new CommerceError("RATE_LIMITED", "Too many requests");
    else if (status >= 400 && status < 500)
      e = new CommerceError("VALIDATION_ERROR", status === 413 ? "Request body is too large" : "Bad request");
    else {
      request.log.error(error);
      e = new CommerceError("INTERNAL_ERROR", "Something went wrong");
    }
    reply.status(e.status).send({ error: { code: e.code, message: e.message, details: e.details } });
  });

  app.get("/health", async () => {
    await pool.query("SELECT 1");
    return { status: "ok" };
  });
  if (plugins.storage?.read) {
    app.get("/media/:key", { config: { rateLimit: false } }, async (req, reply) => {
      const key = param(req, "key");
      const body = (await plugins.storage!.read!(key)) ?? fail("NOT_FOUND", "Image not found");
      // Storefronts run on other origins and must be able to show these images.
      return reply
        .type(mediaType(key))
        .header("cache-control", "public, max-age=31536000, immutable")
        .header("cross-origin-resource-policy", "cross-origin")
        .send(body);
    });
  }

  const context: RouteContext = {
    app,
    pool,
    payments,
    plugins,
    shipping,
    mock,
    allowPrivateWebhooks: o.allowPrivateWebhooks ?? false,
    strict: {
      config: { rateLimit: { max: Math.min(o.rateLimitMax === undefined ? 20 : o.rateLimitMax, 10_000), timeWindow: "1 minute" } },
    },
    async auth(req) {
      const row = await one(pool, "SELECT store_id FROM api_keys WHERE key_hash=$1 AND revoked_at IS NULL", [
        sha256(header(req, "x-api-key")),
      ]);
      return row?.store_id ?? fail("UNAUTHORIZED", "Invalid API key");
    },
  };
  storefrontRoutes(context);
  await adminRoutes(context);
  app.addHook("onClose", async () => {
    await worker.stop();
    await plugins.close();
  });
  return { app, payments, plugins, worker };
}
