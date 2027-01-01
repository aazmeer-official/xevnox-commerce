import { timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { sha256 } from "./db.js";
import { fail } from "./errors.js";
import * as platform from "./platform.js";
import { header, page, param, type RouteContext } from "./routes.js";
import type { Worker } from "./worker.js";

/**
 * For whoever runs the server, never for a store. These routes exist only when a platform token is set. They tell about accounts, limits and
 * invoices, and deliberately nothing about customers, orders or payments of a store.
 */
export async function platformRoutes({ app, pool }: RouteContext, token: string, worker: Worker) {
  const expected = Buffer.from(sha256(token));
  type Req = Parameters<typeof header>[0];
  const operator = (req: Req) => {
    const given = Buffer.from(sha256(header(req, "authorization").replace(/^Bearer /, "")));
    if (!timingSafeEqual(given, expected)) fail("UNAUTHORIZED", "Send the platform token as a bearer token");
  };
  const search = page.extend({ search: z.string().max(200).optional() });

  for (const [path, file, type] of [
    ["/platform", "platform.html", "text/html"],
    ["/platform/platform.js", "platform.js", "text/javascript"],
  ] as const) {
    const body = await readFile(new URL(`../admin/${file}`, import.meta.url), "utf8");
    app.get(path, async (_req, reply) => reply.type(`${type}; charset=utf-8`).send(body));
  }
  app.get("/v1/platform/overview", async (req) => {
    operator(req);
    return platform.overview(pool, worker.lastSuccess());
  });
  app.get("/v1/platform/plans", async (req) => {
    operator(req);
    return platform.listPlans(pool);
  });
  app.post("/v1/platform/plans", async (req) => {
    operator(req);
    return platform.createPlan(pool, platform.planInput.parse(req.body));
  });
  app.patch("/v1/platform/plans/:id", async (req) => {
    operator(req);
    return platform.updatePlan(pool, param(req, "id"), platform.planPatch.parse(req.body));
  });
  app.get("/v1/platform/accounts", async (req) => {
    operator(req);
    return platform.listAccounts(pool, search.parse(req.query));
  });
  app.post("/v1/platform/accounts", async (req) => {
    operator(req);
    return platform.createAccount(pool, platform.accountInput.parse(req.body));
  });
  app.get("/v1/platform/accounts/:id", async (req) => {
    operator(req);
    return platform.getAccount(pool, param(req, "id"));
  });
  app.put("/v1/platform/accounts/:id/plan", async (req) => {
    operator(req);
    return platform.changePlan(pool, param(req, "id"), z.object({ planId: z.string() }).strict().parse(req.body).planId);
  });
  app.post("/v1/platform/accounts/:id/cancel", async (req) => {
    operator(req);
    return platform.setCancelled(pool, param(req, "id"), true);
  });
  app.post("/v1/platform/accounts/:id/resume", async (req) => {
    operator(req);
    return platform.setCancelled(pool, param(req, "id"), false);
  });
  app.get("/v1/platform/stores", async (req) => {
    operator(req);
    return platform.listStores(pool, search.parse(req.query));
  });
  app.post("/v1/platform/stores", async (req) => {
    operator(req);
    return platform.provisionStore(pool, platform.storeInput.parse(req.body));
  });
  app.patch("/v1/platform/stores/:id", async (req) => {
    operator(req);
    const { status } = z
      .object({ status: z.enum(["active", "suspended"]) })
      .strict()
      .parse(req.body);
    return platform.setStoreStatus(pool, param(req, "id"), status);
  });
  app.get("/v1/platform/invoices", async (req) => {
    operator(req);
    return platform.listInvoices(pool, page.extend({ status: z.enum(["open", "paid", "void"]).optional() }).parse(req.query));
  });
  app.post("/v1/platform/invoices/:id/settle", async (req) => {
    operator(req);
    const b = z
      .object({ status: z.enum(["paid", "void"]), reference: z.string().min(1).max(200) })
      .strict()
      .parse(req.body);
    return platform.settleInvoice(pool, param(req, "id"), b.status, b.reference);
  });
  app.get("/v1/platform/log", async (req) => {
    operator(req);
    return platform.platformLog(pool, page.parse(req.query));
  });
}
