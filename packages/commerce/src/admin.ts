import { CommerceError, createHttp, type HttpOptions } from "./http.js";
import type { Order, Page, Product, ProductQuery, Variant } from "./types.js";

export interface AdminVariant extends Variant {
  active: boolean;
  onHand: number;
  reserved: number;
}
export interface AdminProduct extends Omit<Product, "variants"> {
  variants: AdminVariant[];
}
export interface NewVariant {
  sku: string;
  title: string;
  options?: Record<string, string>;
  price: number;
  compareAtPrice?: number | null;
  weightGrams?: number;
  stock?: number;
}
export interface NewProduct {
  title: string;
  slug: string;
  description?: string;
  category?: string | null;
  tags?: string[];
  attributes?: Record<string, string>;
  images?: string[];
  status?: Product["status"];
  variants: NewVariant[];
}
export interface NewDiscount {
  /** Either a code customers type in, or automatic: true with a title. */
  code?: string;
  title?: string;
  automatic?: boolean;
  type: "percent" | "fixed" | "free_shipping";
  value?: number;
  minSubtotal?: number;
  maxDiscount?: number;
  usageLimit?: number;
  perCustomerLimit?: number;
  startsAt?: string;
  expiresAt?: string;
  category?: string;
  tag?: string;
}
export type EventType =
  | "order.created"
  | "order.paid"
  | "order.cancelled"
  | "order.refunded"
  | "order.shipped"
  | "order.delivered"
  | "product.created"
  | "product.updated"
  | "inventory.updated"
  | "coupon.created";
export interface WebhookDelivery {
  id: string;
  endpointId: string;
  eventId: string;
  type: EventType;
  status: "pending" | "delivered" | "failed";
  attempts: number;
  createdAt: string;
  deliveredAt: string | null;
  nextAttemptAt: string | null;
  log: { attempt: number; status: number | null; error: string | null; durationMs: number; at: string }[];
}
export interface Analytics {
  range: { from: string; to: string; timezone: string };
  currency: string;
  /** gross counts orders placed in the range, refunded counts refunds made in the range, net is the difference. */
  totals: {
    orders: number;
    gross: number;
    refunded: number;
    net: number;
    averageOrderValue: number;
    discounts: number;
    tax: number;
    shipping: number;
    cancelledOrders: number;
    newCustomers: number;
  };
  series: { date: string; orders: number; gross: number; refunded: number; net: number }[];
  orderStatus: {
    status: Order["status"];
    paymentStatus: Order["paymentStatus"];
    fulfillmentStatus: Order["fulfillmentStatus"];
    count: number;
  }[];
  bestSellers: { productId: string; title: string; units: number; revenue: number }[];
  coupons: { label: string; automatic: boolean; orders: number; discount: number }[];
  refunds: { amount: number; count: number; pending: number; failed: number };
  lowStock: { variantId: string; title: string; variantTitle: string; sku: string; available: number }[];
  lowStockThreshold: number;
}

/** Full access to one store. For servers and scripts only: the secret key must never reach a browser. */
export function createAdmin(config: Omit<HttpOptions, "apiKey"> & { secretKey: string }) {
  if (typeof window !== "undefined") throw new CommerceError("CONFIG_ERROR", "createAdmin is server-only", 0);
  if (!config.secretKey?.startsWith("sk_")) throw new CommerceError("CONFIG_ERROR", "secretKey must start with sk_", 0);
  const http = createHttp({ ...config, apiKey: config.secretKey });
  const id = encodeURIComponent;
  type Paging = { limit?: number; offset?: number };
  return {
    products: {
      list: (query: ProductQuery & { status?: Product["status"] } = {}) => http<Page<AdminProduct>>("/v1/admin/products", { query }),
      get: (idOrSlug: string) => http<AdminProduct>(`/v1/admin/products/${id(idOrSlug)}`),
      create: (body: NewProduct) => http<AdminProduct>("/v1/admin/products", { method: "POST", body }),
      update: (productId: string, body: Partial<Omit<NewProduct, "variants">>) =>
        http<AdminProduct>(`/v1/admin/products/${id(productId)}`, { method: "PATCH", body }),
      addVariant: (productId: string, body: NewVariant) =>
        http<AdminProduct>(`/v1/admin/products/${id(productId)}/variants`, { method: "POST", body }),
      /** Set active: false to stop selling a variant. Variants are kept because past orders refer to them. */
      updateVariant: (variantId: string, body: Partial<Omit<NewVariant, "stock">> & { active?: boolean }) =>
        http<AdminProduct>(`/v1/admin/variants/${id(variantId)}`, { method: "PATCH", body }),
    },
    media: {
      /** Uploads a PNG, JPEG, GIF or WebP image (up to 5 MB) and returns its URL for product images. */
      upload: (image: Uint8Array | Blob) =>
        http<{ url: string }>("/v1/admin/media", { method: "POST", raw: image, headers: { "content-type": "image/*" } }),
    },
    inventory: {
      adjust: (variantId: string, body: { delta: number; reason: string }) =>
        http<{ variantId: string; onHand: number; reserved: number; available: number }>(`/v1/admin/inventory/${id(variantId)}`, {
          method: "POST",
          body,
        }),
      history: (variantId: string, page: Paging = {}) =>
        http<{ delta: number; reason: string; reference: string | null; createdAt: string }[]>(`/v1/admin/inventory/${id(variantId)}`, {
          query: page,
        }),
    },
    discounts: {
      list: () => http<(NewDiscount & { id: string; active: boolean; used: number })[]>("/v1/admin/coupons"),
      create: (body: NewDiscount) => http<{ id: string }>("/v1/admin/coupons", { method: "POST", body }),
      update: (discountId: string, body: { active?: boolean; expiresAt?: string | null }) =>
        http<{ ok: true }>(`/v1/admin/coupons/${id(discountId)}`, { method: "PATCH", body }),
    },
    shipping: {
      /** The customer pays price plus pricePerKg for every started kilogram. */
      create: (body: { name: string; country: string; price: number; pricePerKg?: number; maxWeightGrams?: number; freeOver?: number }) =>
        http<{ id: string }>("/v1/admin/shipping-methods", { method: "POST", body }),
    },
    taxes: { set: (body: { country: string; rateBps: number }) => http<{ ok: true }>("/v1/admin/tax-rates", { method: "PUT", body }) },
    settings: {
      update: (body: { name?: string; storefrontUrl?: string; timezone?: string; lowStockThreshold?: number }) =>
        http<{ ok: true }>("/v1/admin/settings", { method: "PATCH", body }),
    },
    orders: {
      list: (query: Paging & { status?: Order["status"] } = {}) => http<Order[]>("/v1/admin/orders", { query }),
      get: (orderId: string) => http<Order>(`/v1/admin/orders/${id(orderId)}`),
      /** Status "cancelled" refunds whatever is left and returns the stock. */
      update: (
        orderId: string,
        body: { status?: "processing" | "cancelled"; fulfillmentStatus?: "shipped" | "delivered"; trackingNumber?: string },
      ) => http<Order>(`/v1/admin/orders/${id(orderId)}`, { method: "PATCH", body }),
      ship: (orderId: string, body: { carrier?: string; trackingNumber?: string; trackingUrl?: string } = {}) =>
        http<Order>(`/v1/admin/orders/${id(orderId)}/shipment`, { method: "POST", body }),
      updateShipment: (
        orderId: string,
        body: { status?: "in_transit" | "delivered" | "returned"; carrier?: string; trackingNumber?: string; trackingUrl?: string },
      ) => http<Order>(`/v1/admin/orders/${id(orderId)}/shipment`, { method: "PATCH", body }),
    },
    payments: {
      refund: (paymentId: string, body: { amount: number }, idempotencyKey: string) =>
        http<{ id: string; amount: number; status: "pending" | "succeeded" | "failed" }>(`/v1/admin/payments/${id(paymentId)}/refunds`, {
          method: "POST",
          body,
          headers: { "idempotency-key": idempotencyKey },
        }),
    },
    customers: {
      list: (query: Paging & { search?: string } = {}) =>
        http<{ id: string; email: string; name: string; emailVerified: boolean; createdAt: string; orders: number }[]>(
          "/v1/admin/customers",
          { query },
        ),
      abandonedCarts: (query: { idleHours?: number; limit?: number } = {}) =>
        http<
          {
            id: string;
            email: string;
            name: string;
            updatedAt: string;
            subtotal: number;
            items: { sku: string; title: string; quantity: number; unitPrice: number }[];
          }[]
        >("/v1/admin/carts/abandoned", { query }),
    },
    analytics: {
      get: (query: { from?: string; to?: string; timezone?: string } = {}) => http<Analytics>("/v1/admin/analytics", { query }),
    },
    webhooks: {
      list: () =>
        http<{
          endpoints: { id: string; url: string; events: EventType[]; active: boolean; createdAt: string }[];
          eventTypes: EventType[];
        }>("/v1/admin/webhooks"),
      /** The secret is returned only here. Store it and verify every request with verifyWebhook(). */
      create: (body: { url: string; events: EventType[] }) =>
        http<{ id: string; url: string; events: EventType[]; secret: string }>("/v1/admin/webhooks", { method: "POST", body }),
      update: (webhookId: string, body: { active: boolean }) =>
        http<{ ok: true }>(`/v1/admin/webhooks/${id(webhookId)}`, { method: "PATCH", body }),
      remove: (webhookId: string) => http<{ ok: true }>(`/v1/admin/webhooks/${id(webhookId)}`, { method: "DELETE" }),
      deliveries: (query: Paging & { endpointId?: string; status?: WebhookDelivery["status"] } = {}) =>
        http<WebhookDelivery[]>("/v1/admin/webhook-deliveries", { query }),
      replay: (deliveryId: string) => http<{ ok: true }>(`/v1/admin/webhook-deliveries/${id(deliveryId)}/replay`, { method: "POST" }),
    },
  };
}
export type Admin = ReturnType<typeof createAdmin>;
