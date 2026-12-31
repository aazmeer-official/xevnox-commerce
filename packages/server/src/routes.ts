import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Pool } from "./db.js";
import type { Payments } from "./payments.js";
import type { PluginHost } from "./plugins.js";
import type { MockProvider } from "./providers.js";
import type { Shipping } from "./shipping.js";

export interface RouteContext {
  app: FastifyInstance;
  pool: Pool;
  payments: Payments;
  plugins: PluginHost;
  shipping: Shipping;
  mock?: MockProvider;
  /** Resolves the store from a public or secret API key. */
  auth(req: FastifyRequest): Promise<string>;
  strict: { config: { rateLimit: { max: number; timeWindow: string } } };
  allowPrivateWebhooks: boolean;
}
export const header = (req: FastifyRequest, name: string): string => {
  const v = req.headers[name];
  return typeof v === "string" ? v : "";
};
export const param = (req: FastifyRequest, name: string): string => (req.params as Record<string, string>)[name]!;
export const page = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});
