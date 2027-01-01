import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Pool } from "./db.js";
import type { Payments } from "./payments.js";
import type { PluginHost } from "./plugins.js";
import type { MockProvider } from "./providers.js";
import type { Reconciliation } from "./reconciliation.js";
import type { Shipping } from "./shipping.js";

export interface RouteContext {
  app: FastifyInstance;
  pool: Pool;
  payments: Payments;
  reconciliation: Reconciliation;
  plugins: PluginHost;
  shipping: Shipping;
  mock?: MockProvider;
  log: (message: string) => void;
  /** Resolves the store from a public or secret API key. */
  auth(req: FastifyRequest): Promise<string>;
  /** Notes that a key is still in use. */
  keyUsed(id: string): void;
  /** The address of this server, as people reach it. */
  publicUrl?: string;
  strict: { config: { rateLimit: { max: number; timeWindow: string } } };
  allowPrivateWebhooks: boolean;
  /** Staff with far-reaching rights cannot do anything before they have set up two-step sign-in. */
  staffMfaRequired: boolean;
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
export const country = z.string().regex(/^[A-Z]{2}$/);
export const password = z.string().min(10).max(200);

/** Always a download, never something the browser opens: a sold file could contain anything. */
export function sendFile(reply: FastifyReply, file: { filename: string; contentType: string }, body: Buffer) {
  return reply
    .type(file.contentType)
    .header("content-disposition", `attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`)
    .header("cache-control", "private, no-store")
    .header("cross-origin-resource-policy", "cross-origin")
    .send(body);
}
export const sendHtml = (reply: FastifyReply, html: string) =>
  reply
    .type("text/html; charset=utf-8")
    .header("cache-control", "private, no-store")
    .header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'")
    .send(html);
