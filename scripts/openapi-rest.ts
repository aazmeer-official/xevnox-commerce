// Types of the routes that the SDK does not call or keeps to itself. Used by openapi.mjs, and compared with real answers by the tests.
import type { Cart, Customer } from "../packages/commerce/src/index.js";

interface Ok {
  ok: true;
}
interface Key {
  id: string;
  name: string;
  kind: "public" | "secret";
}
type Role = { name: string; permissions: string[]; builtIn: boolean /** Only for roles of the store's own. */; members?: number };

export interface Rest {
  "POST /v1/auth/register": {
    body: { name: string; email: string /** At least 10 characters. */; password: string };
    answer: { customer: Customer; token: string };
  };
  "POST /v1/auth/login": { body: { email: string; password: string }; answer: { customer: Customer; token: string } };
  "POST /v1/auth/logout": { answer: Ok };
  "POST /v1/auth/logout-everywhere": { answer: Ok };
  "POST /v1/carts/:id/items": {
    /** Either variantId, or productId for a product with a single variant. */
    body: { variantId?: string; productId?: string; quantity: number; metadata?: Record<string, string> };
    answer: Cart;
  };
  "GET /v1/downloads/:token": { answer: Blob };
  "POST /v1/admin/login": {
    body: { email: string; password: string /** From the authenticator app, or a recovery code. */; code?: string };
    answer: { token: string };
  };
  "POST /v1/admin/password-reset": { body: { email: string }; answer: Ok };
  "POST /v1/admin/password-reset/confirm": { body: { token: string /** At least 12 characters. */; password: string }; answer: Ok };
  "POST /v1/admin/logout": { answer: Ok };
  "GET /v1/admin/me": {
    answer: {
      email: string;
      role: string;
      permissions: string[];
      store: { name: string; currency: string; timezone: string; status: "active" | "suspended" };
      paymentProviders: string[];
      mfa: { enabled: boolean; required: boolean; recoveryCodesLeft: number };
    };
  };
  "POST /v1/admin/me/confirm": { body: { password: string; code?: string }; answer: Ok };
  "POST /v1/admin/me/mfa/setup": { answer: { secret: string; uri: string /** An SVG picture. */; qr: string } };
  "POST /v1/admin/me/mfa/enable": { body: { code: string }; answer: { recoveryCodes: string[] } };
  "POST /v1/admin/me/mfa/recovery-codes": { answer: { recoveryCodes: string[] } };
  "POST /v1/admin/me/mfa/disable": { answer: Ok };
  "POST /v1/admin/me/password": { body: { currentPassword: string; newPassword: string }; answer: Ok };
  "POST /v1/admin/media": { body: Blob; answer: { url: string } };
  "POST /v1/admin/variants/:id/files": {
    query: { filename: string };
    body: Blob;
    answer: { id: string; filename: string; size: number };
  };
  "GET /v1/admin/staff": { answer: { id: string; email: string; role: string; mfa: boolean; createdAt: string }[] };
  "POST /v1/admin/staff": { body: { email: string; password: string; role: string }; answer: { id: string } };
  "PATCH /v1/admin/staff/:id": { body: { role: string }; answer: Ok };
  "DELETE /v1/admin/staff/:id": { answer: Ok };
  "POST /v1/admin/staff/:id/mfa/reset": { answer: Ok };
  "GET /v1/admin/roles": { answer: { roles: Role[]; permissions: string[] } };
  "PUT /v1/admin/roles/:name": { body: { permissions: string[] }; answer: Ok };
  "DELETE /v1/admin/roles/:name": { answer: Ok };
  "GET /v1/admin/api-keys": {
    answer: (Key & {
      /** The last four characters. */
      hint: string;
      /** null: everything a secret key can have. */
      permissions: string[] | null;
      expiresAt: string | null;
      lastUsedAt: string | null;
      createdAt: string;
      revokedAt: string | null;
    })[];
  };
  "POST /v1/admin/api-keys": {
    body: { kind: "public" | "secret"; name: string; permissions?: string[]; expiresAt?: string | null };
    answer: Key & { /** Shown only here. */ key: string };
  };
  "POST /v1/admin/api-keys/:id/revoke": { answer: Ok };
  "GET /v1/openapi.json": { answer: unknown };
  "GET /health": { answer: { status: "ok" } };
  "GET /health/live": { answer: { status: "ok" } };
  "GET /health/ready": { answer: { status: "ok" } };
  "GET /metrics": { answer: string };
  "GET /media/:key": { answer: Blob };
  "POST /webhooks/:provider": { body: unknown; answer: unknown };
  "POST /payments/:provider/return": { body: unknown; answer: string };
  "GET /payments/:provider/return": { answer: string };
}
