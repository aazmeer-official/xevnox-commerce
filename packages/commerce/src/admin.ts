import { CommerceError, createHttp, type HttpOptions } from "./http.js";
import type { Order, Page, Product, ProductQuery } from "./types.js";

export interface NewProduct {
  title: string; slug: string; description?: string; category?: string | null; images?: string[]; status?: Product["status"];
  variants: { sku: string; title: string; options?: Record<string, string>; price: number; stock?: number }[];
}
export function createAdmin(config: Omit<HttpOptions, "apiKey"> & { secretKey: string }) {
  if (typeof (globalThis as any).window !== "undefined") throw new CommerceError("CONFIG_ERROR", "createAdmin is server-only", 0);
  const http = createHttp({ ...config, apiKey: config.secretKey });
  const id = encodeURIComponent;
  return {
    products: {
      list: (query: ProductQuery = {}) => http<Page<Product>>("/v1/admin/products", { query }),
      create: (body: NewProduct) => http<Product>("/v1/admin/products", { method: "POST", body }),
      update: (productId: string, body: Partial<Omit<NewProduct, "variants">>) => http<Product>(`/v1/admin/products/${id(productId)}`, { method: "PATCH", body }),
    },
    inventory: { adjust: (variantId: string, body: { delta: number; reason: string }) => http(`/v1/admin/inventory/${id(variantId)}`, { method: "POST", body }) },
    discounts: {
      create: (body: { code: string; type: "percent" | "fixed" | "free_shipping"; value: number; minSubtotal?: number; maxDiscount?: number; usageLimit?: number; expiresAt?: string }) =>
        http<{ id: string }>("/v1/admin/coupons", { method: "POST", body }),
    },
    shipping: { create: (body: { name: string; country: string; price: number; freeOver?: number }) => http<{ id: string }>("/v1/admin/shipping-methods", { method: "POST", body }) },
    taxes: { set: (body: { country: string; rateBps: number }) => http("/v1/admin/tax-rates", { method: "PUT", body }) },
    orders: {
      list: (page: { limit?: number; offset?: number } = {}) => http<Order[]>("/v1/admin/orders", { query: page }),
      get: (orderId: string) => http<Order>(`/v1/admin/orders/${id(orderId)}`),
      update: (orderId: string, body: { status?: "processing" | "cancelled"; fulfillmentStatus?: "shipped" | "delivered"; trackingNumber?: string }) =>
        http<Order>(`/v1/admin/orders/${id(orderId)}`, { method: "PATCH", body }),
    },
    payments: {
      refund: (paymentId: string, body: { amount: number }, idempotencyKey: string) =>
        http<{ id: string; amount: number; status: string }>(`/v1/admin/payments/${id(paymentId)}/refunds`, { method: "POST", body, headers: { "idempotency-key": idempotencyKey } }),
    },
  };
}
