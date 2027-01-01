import { z } from "zod";
import { type Authorize, idempotencyKey } from "./admin-routes.js";
import { analytics, analyticsQuery } from "./analytics.js";
import { abandonedCarts } from "./cart.js";
import * as customers from "./customers.js";
import { snapshot } from "./db.js";
import * as giftCards from "./gift-cards.js";
import { invoiceHtml } from "./invoice.js";
import * as orders from "./orders.js";
import * as payment from "./payments.js";
import * as reconciliationLog from "./reconciliation.js";
import { assertMayRead, report, reportList, reportQuery, toCsv } from "./reports.js";
import * as returns from "./returns.js";
import { page, param, type RouteContext, sendHtml } from "./routes.js";

export function adminOrderRoutes({ app, pool, payments, reconciliation }: RouteContext, authorize: Authorize) {
  const note = z.string().trim().max(1000).optional();

  // ---- Orders and shipments ----
  app.get("/v1/admin/orders", async (req) => {
    const { s } = await authorize(req, "orders:read");
    return orders.listOrders(
      pool,
      s,
      page
        .extend({
          status: z.string().optional(),
          fulfillment: z.string().optional(),
          payment: z.string().optional(),
          search: z.string().max(200).optional(),
        })
        .parse(req.query),
    );
  });
  app.get("/v1/admin/orders/:id", async (req) => {
    const { s } = await authorize(req, "orders:read");
    return orders.getOrder(pool, s, param(req, "id"), null);
  });
  app.get("/v1/admin/orders/:id/timeline", async (req) => {
    const { s } = await authorize(req, "orders:read");
    await orders.getOrder(pool, s, param(req, "id"), null);
    return orders.timeline(pool, s, param(req, "id"));
  });
  app.get("/v1/admin/orders/:id/invoice", async (req, reply) => {
    const { s } = await authorize(req, "orders:read");
    return sendHtml(reply, await invoiceHtml(pool, s, param(req, "id")));
  });
  app.post("/v1/admin/orders/:id/notes", async (req) => {
    const { s, actor } = await authorize(req, "orders:read");
    return orders.addNote(
      pool,
      s,
      param(req, "id"),
      z
        .object({ body: z.string().trim().min(1).max(2000) })
        .strict()
        .parse(req.body).body,
      actor,
    );
  });
  app.patch("/v1/admin/orders/:id", async (req) => {
    const b = z
      .object({
        status: z.enum(["processing", "cancelled"]).optional(),
        fulfillmentStatus: z.enum(["shipped", "delivered"]).optional(),
        trackingNumber: z.string().max(100).optional(),
        reason: z.string().max(500).optional(),
      })
      .strict()
      .refine((v) => !!v.status !== !!v.fulfillmentStatus, "Send either status or fulfillmentStatus")
      .parse(req.body);
    const { s, actor } = await authorize(req, b.status === "cancelled" ? "orders:cancel" : "orders:fulfil");
    const id = param(req, "id");
    if (b.status === "cancelled") return payments.cancelOrder(s, id, actor, b.reason);
    if (b.status === "processing") return orders.markProcessing(pool, s, id, actor);
    if (b.fulfillmentStatus === "shipped") return orders.createShipment(pool, s, id, { trackingNumber: b.trackingNumber }, actor);
    return orders.updateShipment(pool, s, id, { status: "delivered", trackingNumber: b.trackingNumber }, actor);
  });
  app.post("/v1/admin/orders/:id/cash", async (req) => {
    const { s, actor } = await authorize(req, "payments:write");
    return payments.collectCash(
      s,
      param(req, "id"),
      z
        .object({ amount: z.number().int().positive(), reference: z.string().trim().min(1).max(100).optional(), note })
        .strict()
        .parse(req.body),
      actor,
    );
  });
  app.post("/v1/admin/orders/:id/shipment", async (req) => {
    const { s, actor } = await authorize(req, "orders:fulfil");
    return orders.createShipment(pool, s, param(req, "id"), orders.shipmentInput.parse(req.body ?? {}), actor);
  });
  app.patch("/v1/admin/orders/:id/shipment", async (req) => {
    const { s, actor } = await authorize(req, "orders:fulfil");
    return orders.updateShipment(pool, s, param(req, "id"), orders.shipmentPatch.parse(req.body), actor);
  });

  // ---- Returns ----
  app.get("/v1/admin/returns", async (req) => {
    const { s } = await authorize(req, "orders:read");
    return returns.listReturns(pool, s, page.extend({ status: z.string().optional(), orderId: z.string().optional() }).parse(req.query));
  });
  app.get("/v1/admin/returns/:id", async (req) => {
    const { s } = await authorize(req, "orders:read");
    return returns.getReturn(pool, s, param(req, "id"));
  });
  app.post("/v1/admin/orders/:id/returns", async (req) => {
    const { s, actor } = await authorize(req, "returns:write");
    return returns.requestReturn(pool, s, param(req, "id"), returns.returnInput.parse(req.body), actor);
  });
  app.post("/v1/admin/returns/:id/decision", async (req) => {
    const { s, actor } = await authorize(req, "returns:write");
    const b = z
      .object({ decision: z.enum(["approved", "rejected"]), note })
      .strict()
      .parse(req.body);
    return returns.decideReturn(pool, s, param(req, "id"), b.decision, b.note, actor);
  });
  app.post("/v1/admin/returns/:id/receive", async (req) => {
    const { s, actor } = await authorize(req, "returns:write");
    const b = z
      .object({ restock: z.array(z.string()).max(100).default([]), note })
      .strict()
      .parse(req.body ?? {});
    return returns.receiveReturn(pool, s, param(req, "id"), b.restock, b.note, actor);
  });
  app.post("/v1/admin/returns/:id/refund", async (req) => {
    const { s, actor } = await authorize(req, "refunds:write");
    const { amount } = z
      .object({ amount: z.number().int().min(0).optional() })
      .strict()
      .parse(req.body ?? {});
    return returns.refundReturn(pool, payments, s, param(req, "id"), amount, actor);
  });

  // ---- Payments and refunds ----
  app.get("/v1/admin/payments", async (req) => {
    const { s } = await authorize(req, "payments:read");
    return payment.listPayments(
      pool,
      s,
      page
        .extend({ status: z.string().optional(), provider: z.string().optional(), search: z.string().max(200).optional() })
        .parse(req.query),
    );
  });
  app.get("/v1/admin/payments/:id", async (req) => {
    const { s } = await authorize(req, "payments:read");
    return payment.getPayment(pool, s, param(req, "id"));
  });
  app.post("/v1/admin/payments/:id/sync", async (req) => {
    const { s } = await authorize(req, "payments:write");
    const p = await payment.getPayment(pool, s, param(req, "id"));
    if (p.provider !== "gift_card" && p.providerRef) await payments.sync(p.provider, p.providerRef);
    return payment.getPayment(pool, s, p.id);
  });
  const refundFields = { amount: z.number().int().positive(), reason: z.string().trim().max(500).optional() };
  app.post("/v1/admin/payments/:id/refunds", async (req) => {
    const { s, actor } = await authorize(req, "refunds:write");
    const key = idempotencyKey(req);
    const b = z.object(refundFields).strict().parse(req.body);
    const result = await payments.refundPayment(s, param(req, "id"), b.amount, key, actor, b.reason);
    return { id: result.refunds[0]!.id, amount: result.amount, status: result.status, refunds: result.refunds };
  });
  app.post("/v1/admin/orders/:id/refunds", async (req) => {
    const { s, actor } = await authorize(req, "refunds:write");
    const key = idempotencyKey(req);
    const b = z
      .object({ ...refundFields, paymentId: z.string().optional() })
      .strict()
      .parse(req.body);
    return payments.refundOrder(s, param(req, "id"), { ...b, key }, actor);
  });
  app.get("/v1/admin/refunds", async (req) => {
    const { s } = await authorize(req, "payments:read");
    return payment.listRefunds(pool, s, page.extend({ status: z.enum(["pending", "succeeded", "failed"]).optional() }).parse(req.query));
  });
  app.get("/v1/admin/payment-events", async (req) => {
    const { s } = await authorize(req, "payments:read");
    return payment.listPaymentEvents(
      pool,
      s,
      page.extend({ status: z.enum(["received", "processed", "ignored", "failed"]).optional() }).parse(req.query),
    );
  });

  // ---- Bank transfers and refunds that staff send themselves ----
  app.get("/v1/admin/transfers", async (req) => {
    const { s } = await authorize(req, "payments:read");
    return payment.listTransfers(
      pool,
      s,
      page
        .extend({
          direction: z.enum(["in", "out"]).optional(),
          status: z.enum(["pending", "succeeded", "failed", "cancelled"]).optional(),
          search: z.string().trim().max(100).optional(),
        })
        .parse(req.query),
    );
  });
  const reference = z.string().trim().min(3).max(100);
  app.post("/v1/admin/transfers/:ref/confirm", async (req) => {
    const { s, actor } = await authorize(req, "payments:write");
    await payments.confirmTransfer(
      s,
      param(req, "ref"),
      z.object({ amount: z.number().int().positive(), bankReference: reference, note }).strict().parse(req.body),
      actor,
    );
    return { ok: true };
  });
  app.post("/v1/admin/transfers/:ref/reject", async (req) => {
    const { s, actor } = await authorize(req, "payments:write");
    await payments.rejectTransfer(
      s,
      param(req, "ref"),
      z
        .object({ note: z.string().trim().min(1).max(500) })
        .strict()
        .parse(req.body).note,
      actor,
    );
    return { ok: true };
  });
  app.post("/v1/admin/refunds/:id/payout", async (req) => {
    const { s, actor } = await authorize(req, "refunds:write");
    await payments.confirmPayout(
      s,
      param(req, "id"),
      z
        .object({ status: z.enum(["succeeded", "failed"]), bankReference: reference.optional(), note })
        .strict()
        .parse(req.body),
      actor,
    );
    return { ok: true };
  });

  // ---- Reconciliation with the provider ----
  app.get("/v1/admin/reconciliations", async (req) => {
    const { s } = await authorize(req, "payments:read");
    return reconciliationLog.listRuns(pool, s, page.parse(req.query));
  });
  app.post("/v1/admin/reconciliations", async (req) => {
    const { s, actor } = await authorize(req, "payments:write");
    const b = z
      .object({ provider: z.string().max(64), from: z.iso.datetime({ offset: true }), to: z.iso.datetime({ offset: true }) })
      .strict()
      .parse(req.body);
    return reconciliationLog.getRun(
      pool,
      s,
      await reconciliation.run(s, b.provider, { from: new Date(b.from), to: new Date(b.to) }, actor),
    );
  });
  app.get("/v1/admin/reconciliations/:id", async (req) => {
    const { s } = await authorize(req, "payments:read");
    return reconciliationLog.getRun(pool, s, param(req, "id"));
  });
  app.get("/v1/admin/reconciliation-issues", async (req) => {
    const { s } = await authorize(req, "payments:read");
    return reconciliationLog.listIssues(
      pool,
      s,
      page.extend({ status: z.enum(["open", "recovered", "resolved"]).optional() }).parse(req.query),
    );
  });
  app.post("/v1/admin/reconciliation-issues/:id/resolve", async (req) => {
    const { s, actor } = await authorize(req, "payments:write");
    await reconciliationLog.resolveIssue(
      pool,
      s,
      param(req, "id"),
      z
        .object({ note: z.string().trim().min(3).max(1000) })
        .strict()
        .parse(req.body).note,
      actor,
    );
    return { ok: true };
  });

  // ---- Gift cards ----
  app.get("/v1/admin/gift-cards", async (req) => {
    const { s } = await authorize(req, "gift_cards:read");
    return giftCards.listGiftCards(
      pool,
      s,
      page
        .extend({ status: z.enum(["inactive", "active", "disabled", "cancelled"]).optional(), search: z.string().max(100).optional() })
        .parse(req.query),
    );
  });
  app.post("/v1/admin/gift-cards", async (req) => {
    const { s, actor } = await authorize(req, "gift_cards:write");
    return giftCards.createGiftCards(pool, s, giftCards.giftCardInput.parse(req.body), actor);
  });
  app.get("/v1/admin/gift-cards/:id", async (req) => {
    const { s } = await authorize(req, "gift_cards:read");
    return giftCards.getGiftCard(pool, s, param(req, "id"));
  });
  app.patch("/v1/admin/gift-cards/:id", async (req) => {
    const { s, actor } = await authorize(req, "gift_cards:write");
    return giftCards.updateGiftCard(pool, s, param(req, "id"), giftCards.giftCardPatch.parse(req.body), actor);
  });
  app.post("/v1/admin/gift-cards/:id/adjust", async (req) => {
    const { s, actor } = await authorize(req, "gift_cards:write");
    const b = z
      .object({
        delta: z
          .number()
          .int()
          .min(-1_000_000_000)
          .max(1_000_000_000)
          .refine((n) => n !== 0, "Enter an amount"),
        note: z.string().trim().min(3).max(500),
      })
      .strict()
      .parse(req.body);
    return giftCards.adjustGiftCard(pool, s, param(req, "id"), { ...b, key: idempotencyKey(req) }, actor);
  });
  app.post("/v1/admin/gift-cards/:id/replace-code", async (req) => {
    const { s, actor } = await authorize(req, "gift_cards:write");
    return giftCards.replaceCode(pool, s, param(req, "id"), actor);
  });

  // ---- Customers ----
  app.get("/v1/admin/customers", async (req) => {
    const { s } = await authorize(req, "customers:read");
    return customers.listCustomers(pool, s, page.extend({ search: z.string().max(100).optional() }).parse(req.query));
  });
  app.get("/v1/admin/customers/:id", async (req) => {
    const { s, permissions } = await authorize(req, "customers:read");
    return {
      ...(await customers.getCustomer(pool, s, param(req, "id"))),
      recentOrders: permissions.includes("orders:read")
        ? await orders.listOrders(pool, s, { customerId: param(req, "id"), limit: 10, offset: 0 })
        : [],
    };
  });
  app.patch("/v1/admin/customers/:id", async (req) => {
    const { s, actor } = await authorize(req, "customers:write");
    const b = z
      .object({
        name: z.string().trim().min(1).max(200),
        disabled: z.boolean(),
        taxExempt: z.boolean(),
        metadata: z.record(z.string().max(100), z.string().max(1000)),
      })
      .partial()
      .strict()
      .parse(req.body);
    return customers.updateCustomer(pool, s, param(req, "id"), b, actor);
  });
  app.delete("/v1/admin/customers/:id", async (req) => {
    const { s, actor } = await authorize(req, "customers:write");
    await customers.erase(pool, s, param(req, "id"), actor);
    return { ok: true };
  });
  app.get("/v1/admin/customers/:id/export", async (req) => {
    const { s } = await authorize(req, "customers:write");
    await customers.getCustomer(pool, s, param(req, "id"));
    return customers.exportData(pool, s, param(req, "id"));
  });
  app.get("/v1/admin/carts/abandoned", async (req) => {
    const { s } = await authorize(req, "customers:read");
    const q = z
      .object({
        idleHours: z.coerce.number().int().min(1).max(720).default(24),
        limit: z.coerce.number().int().min(1).max(100).default(50),
      })
      .parse(req.query);
    return abandonedCarts(pool, s, q.idleHours, q.limit);
  });

  // ---- Analytics and reports ----
  app.get("/v1/admin/analytics", async (req) => {
    const { s } = await authorize(req, "analytics:read");
    const q = analyticsQuery.parse(req.query);
    return snapshot(pool, (c) => analytics(c, s, q));
  });
  app.get("/v1/admin/reports", async (req) => {
    const { permissions } = await authorize(req, "analytics:read");
    return reportList(permissions);
  });
  app.get("/v1/admin/reports/:name", async (req, reply) => {
    const { s, permissions } = await authorize(req, "analytics:read");
    assertMayRead(param(req, "name"), permissions);
    const q = reportQuery.parse(req.query);
    const data = await report(pool, s, param(req, "name"), q);
    if (q.format === "json") return data;
    const file = `${data.name}${data.range ? `-${data.range.from}-${data.range.to}` : ""}.csv`;
    return reply
      .type("text/csv; charset=utf-8")
      .header("content-disposition", `attachment; filename="${file}"`)
      .header("cache-control", "private, no-store")
      .send(toCsv(data));
  });
}
