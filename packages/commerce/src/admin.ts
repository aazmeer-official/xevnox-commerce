import { CommerceError, createHttp, type HttpOptions } from "./http.js";
import type {
  Category,
  Collection,
  Customer,
  Order,
  OrderPayment,
  OwnReview,
  Page,
  PaymentStatus,
  Product,
  ProductKind,
  ProductQuery,
  Return,
  ReturnInput,
  SavedAddress,
  Variant,
} from "./types.js";

// ---- Catalogue ----
export interface AdminVariant extends Variant {
  active: boolean;
  onHand: number;
  reserved: number;
  lengthMm: number | null;
  widthMm: number | null;
  heightMm: number | null;
  files: { id: string; filename: string; size: number }[];
}
export interface AdminProduct extends Omit<Product, "variants"> {
  taxClass: string;
  metadata: Record<string, string>;
  variants: AdminVariant[];
}
export interface NewVariant {
  sku: string;
  title: string;
  options?: Record<string, string>;
  price: number;
  compareAtPrice?: number | null;
  weightGrams?: number;
  barcode?: string | null;
  lengthMm?: number | null;
  widthMm?: number | null;
  heightMm?: number | null;
  stock?: number;
}
export interface NewProduct {
  title: string;
  slug: string;
  /** Cannot be changed later. digital products need files, and a gift_card variant is worth its price. */
  kind?: ProductKind;
  description?: string;
  category?: string | null;
  tags?: string[];
  attributes?: Record<string, string>;
  images?: string[];
  featured?: boolean;
  seoTitle?: string | null;
  seoDescription?: string | null;
  taxClass?: string;
  /** Visible to staff and in webhooks, never to shoppers. */
  metadata?: Record<string, string>;
  status?: Product["status"];
  variants: NewVariant[];
}
export interface NewCategory {
  name: string;
  parentId?: string | null;
  description?: string;
  image?: string | null;
  position?: number;
}
export interface NewCollection {
  title: string;
  slug: string;
  description?: string;
  image?: string | null;
  active?: boolean;
  position?: number;
}
export interface NewDiscount {
  /** Either a code customers type in, or automatic: true with a title. */
  code?: string;
  title?: string;
  automatic?: boolean;
  type: "percent" | "fixed" | "free_shipping";
  value?: number;
  minSubtotal?: number;
  maxDiscount?: number | null;
  usageLimit?: number | null;
  perCustomerLimit?: number | null;
  startsAt?: string | null;
  expiresAt?: string | null;
  /** When set, only matching products are discounted. All given conditions must match. */
  category?: string | null;
  tag?: string | null;
  productIds?: string[] | null;
  /** May be added to other combinable promotions. Everything else stands alone. */
  combinable?: boolean;
  active?: boolean;
}
export interface Location {
  id: string;
  name: string;
  address: Record<string, string>;
  /** Sales are taken from the location with the lowest number first. */
  priority: number;
  active: boolean;
  units: number;
}

// ---- Money ----
export type RefundStatus = "pending" | "succeeded" | "failed";
export interface RefundPart {
  id: string;
  paymentId: string;
  provider: string;
  amount: number;
  status: RefundStatus;
  failure: string | null;
}
export interface RefundResult {
  key: string;
  amount: number;
  status: RefundStatus;
  refunds: RefundPart[];
}
export interface RefundRecord {
  id: string;
  paymentId: string;
  provider: string;
  providerRef: string | null;
  amount: number;
  currency: string;
  status: RefundStatus;
  kind: "refund" | "chargeback";
  reason: string | null;
  failure: string | null;
  actor: string;
  orderId: string | null;
  orderNumber: number | null;
  createdAt: string;
  settledAt: string | null;
  /** True when staff have to send the money themselves. */
  needsPayout: boolean;
}
export interface PaymentRecord {
  id: string;
  provider: string;
  providerRef: string | null;
  amount: number;
  currency: string;
  status: PaymentStatus;
  failure: string | null;
  disputeStatus: OrderPayment["disputeStatus"];
  giftCardHint: string | null;
  email: string;
  orderId: string | null;
  orderNumber: number | null;
  refunded: number;
  createdAt: string;
}
export interface PaymentEvent {
  provider?: string;
  id: string;
  type: string;
  paymentId?: string | null;
  status: "received" | "processed" | "ignored" | "failed";
  attempts: number;
  /** How often the provider repeated this message. */
  duplicates: number;
  lastError: string | null;
  receivedAt: string;
  processedAt: string | null;
}
export interface PaymentDetails extends Omit<PaymentRecord, "email" | "giftCardHint" | "orderNumber" | "refunded"> {
  checkoutId: string;
  updatedAt: string;
  refunds: RefundRecord[];
  events: PaymentEvent[];
  history: { actor: string; action: string; data: Record<string, unknown>; createdAt: string }[];
}
export interface Transfer {
  ref: string;
  /** "in" is a customer's bank transfer, "out" a refund that staff send by hand. */
  direction: "in" | "out";
  amount: number;
  currency: string;
  status: "pending" | "succeeded" | "failed" | "cancelled";
  bankReference: string | null;
  note: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  createdAt: string;
  email: string | null;
  orderId: string | null;
  orderNumber: number | null;
  reservedUntil: string | null;
}
export interface ReconciliationIssue {
  id: string;
  runId: string;
  provider: string;
  kind: string;
  status: "recovered" | "open" | "resolved";
  message: string;
  paymentId: string | null;
  refundId: string | null;
  providerRef: string | null;
  ours: Record<string, unknown> | null;
  theirs: Record<string, unknown> | null;
  note: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt: string;
}
export interface ReconciliationRun {
  id: string;
  provider: string;
  from: string;
  to: string;
  status: "running" | "completed" | "failed";
  paymentsChecked: number;
  refundsChecked: number;
  open: number;
  recovered: number;
  error: string | null;
  startedBy: string;
  startedAt: string;
  finishedAt: string | null;
}
export interface AdminGiftCard {
  id: string;
  hint: string;
  currency: string;
  initialAmount: number;
  balance: number;
  status: "inactive" | "active" | "disabled" | "cancelled";
  expired: boolean | null;
  expiresAt: string | null;
  customerId: string | null;
  customerEmail: string | null;
  recipientEmail: string | null;
  recipientName: string | null;
  message: string | null;
  note: string | null;
  source: "staff" | "order" | "refund";
  orderId: string | null;
  createdBy: string;
  createdAt: string;
}
export interface AdminGiftCardDetails extends AdminGiftCard {
  entries: {
    kind: string;
    amount: number;
    balanceAfter: number;
    actor: string;
    note: string | null;
    orderId: string | null;
    orderNumber: number | null;
    createdAt: string;
  }[];
}
export interface NewGiftCard {
  amount: number;
  quantity?: number;
  /** false creates a card that has to be activated before it can be spent. */
  active?: boolean;
  /** Leave it out for the store's default, or pass null for a card that never expires. */
  expiresAt?: string | null;
  /** When set, the code is emailed to this address. */
  recipientEmail?: string;
  recipientName?: string;
  message?: string;
  note?: string;
}

// ---- Events ----
export type EventType =
  | "order.created"
  | "order.paid"
  | "order.updated"
  | "order.cancelled"
  | "order.refunded"
  | "order.shipped"
  | "order.delivered"
  | "payment.created"
  | "payment.succeeded"
  | "payment.failed"
  | "payment.refunded"
  | "payment.disputed"
  | "checkout.created"
  | "checkout.completed"
  | "cart.updated"
  | "product.created"
  | "product.updated"
  | "product.deleted"
  | "inventory.updated"
  | "inventory.low_stock"
  | "coupon.created"
  | "customer.created"
  | "customer.updated"
  | "customer.deleted"
  | "gift_card.created"
  | "gift_card.redeemed"
  | "gift_card.cancelled"
  | "return.requested"
  | "return.approved"
  | "return.rejected"
  | "return.received"
  | "return.refunded"
  | "review.created"
  | "review.approved";
export interface WebhookEndpoint {
  id: string;
  url: string;
  events: EventType[];
  active: boolean;
  /** Deliveries in a row that were given up. At 10 the endpoint is turned off. */
  failures: number;
  previousSecretValidUntil: string | null;
  createdAt: string;
}
export interface WebhookDelivery {
  id: string;
  endpointId: string;
  eventId: string;
  type: EventType | "webhook.test";
  status: "pending" | "delivered" | "failed";
  attempts: number;
  createdAt: string;
  deliveredAt: string | null;
  nextAttemptAt: string | null;
  log: { attempt: number; status: number | null; error: string | null; durationMs: number; at: string }[];
}

// ---- Numbers ----
export interface Analytics {
  range: { from: string; to: string; timezone: string };
  currency: string;
  /**
   * gross counts orders placed in the range, refunded counts refunds made in the range, uncollected is cash on delivery that never came.
   * net is gross without the other two. due is the part of it that couriers still have to collect.
   */
  totals: {
    orders: number;
    gross: number;
    refunded: number;
    uncollected: number;
    net: number;
    due: number;
    averageOrderValue: number;
    discounts: number;
    tax: number;
    shipping: number;
    cancelledOrders: number;
    newCustomers: number;
  };
  /** Checkouts that were started in the range. What happens before a checkout is not measured. */
  conversion: { started: number; reachedPayment: number; completed: number; percent: number | null };
  buyers: { total: number; returning: number; returningPercent: number | null };
  series: { date: string; orders: number; gross: number; refunded: number; uncollected: number; net: number }[];
  orderStatus: {
    status: Order["status"];
    paymentStatus: Order["paymentStatus"];
    fulfillmentStatus: Order["fulfillmentStatus"];
    count: number;
  }[];
  bestSellers: { productId: string; title: string; units: number; revenue: number }[];
  categories: { name: string; units: number; revenue: number }[];
  coupons: { label: string; automatic: boolean; orders: number; discount: number }[];
  paymentMethods: { method: string; payments: number; amount: number }[];
  refunds: { amount: number; count: number; pending: number; failed: number };
  shipments: { shipped: number; delivered: number; returned: number; hoursToShip: number | null; hoursToDeliver: number | null };
  returns: { requested: number; refunded: number; amount: number };
  lowStock: { variantId: string; title: string; variantTitle: string; sku: string; available: number }[];
  lowStockThreshold: number;
}
export interface Discount extends Omit<NewDiscount, "code" | "title"> {
  id: string;
  /** null for automatic promotions, which have a title instead. */
  code: string | null;
  title: string | null;
  active: boolean;
  used: number;
}
export interface EmailRecord {
  id: number;
  recipient: string;
  /** For example order_confirmed or password_reset. */
  template: string;
  status: "queued" | "sent" | "failed";
  attempts: number;
  lastError: string | null;
  /** null for emails from before this was kept. */
  createdAt: string | null;
  sentAt: string | null;
}
/** suggestedRefund is what the items cost after discounts and with tax, or what is left to refund. */
export type AdminReturn = Return & { suggestedRefund: number };
export type AdminCustomerDetails = AdminCustomer & {
  totalSpent: number;
  metadata: Record<string, string>;
  addresses: SavedAddress[];
  recentOrders: Order[];
};
export type ReportName =
  | "sales"
  | "orders"
  | "product-sales"
  | "products"
  | "categories"
  | "customers"
  | "payments"
  | "refunds"
  | "promotions"
  | "shipments"
  | "taxes"
  | "returns"
  | "inventory"
  | "gift-cards"
  | "reconciliation";
export interface ReportQuery {
  from?: string;
  to?: string;
  timezone?: string;
  product?: string;
  category?: string;
}
export interface Report {
  name: string;
  title: string;
  currency: string;
  range: { from: string; to: string; timezone: string } | null;
  columns: { key: string; label: string; kind?: "money" }[];
  rows: Record<string, string | number | null>[];
  /** false when the report was cut off at 50,000 rows. Ask for a shorter period then. */
  complete: boolean;
}

// ---- Settings ----
export interface BankDetails {
  bankName: string;
  accountTitle: string;
  iban: string;
  instructions?: string;
  /** How long the goods stay reserved while the store waits for the money. */
  holdHours?: number;
}
export interface CashRules {
  /** The most that a courier should collect for one order, in minor units. */
  maxAmount?: number;
  /** Only parcels to these countries. Without it, everywhere the store ships to. */
  countries?: string[];
  /** Unpaid orders that one email address or phone number may have at a time. 3 when left out. */
  maxOpenOrders?: number;
}
export interface StoreSettings {
  name: string;
  /** Once it is set, only a signed-in member of staff can change it: password reset links point there. */
  /** null until it is set. */
  storefrontUrl: string | null;
  timezone: string;
  lowStockThreshold: number;
  lowStockAlerts: boolean;
  /** Receives low stock, failed refund, dispute and return messages. */
  alertEmail: string | null;
  /** Where payment pages send the customer back to. */
  paymentReturnUrl: string | null;
  invoiceDetails: string;
  returnWindowDays: number;
  reviewsNeedApproval: boolean;
  giftCardValidDays: number | null;
}
export interface ShippingZone {
  id: string;
  name: string;
  countries: string[];
  regions: string[];
  fallback: boolean;
}
export interface ShippingMethod {
  id: string;
  name: string;
  zoneId: string;
  zone: string;
  country: string;
  price: number;
  pricePerKg: number;
  maxWeightGrams: number | null;
  freeOver: number | null;
  active: boolean;
}
export interface TaxRate {
  country: string;
  region?: string;
  taxClass?: string;
  name?: string;
  rateBps: number;
  appliesToShipping?: boolean;
}
export interface InstalledPlugin {
  name: string;
  version: string;
  description: string;
  permissions: string[];
  provides: string[];
  enabled: boolean;
}
export interface AdminCustomer extends Customer {
  disabled: boolean;
  taxExempt: boolean;
  orders: number;
  createdAt: string;
}
export interface AdminReview extends OwnReview {}

/** Full access to one store. For servers and scripts only: the secret key must never reach a browser. */
export function createAdmin(config: Omit<HttpOptions, "apiKey"> & { secretKey: string }) {
  if (typeof window !== "undefined") throw new CommerceError("CONFIG_ERROR", "createAdmin is server-only", 0);
  if (!config.secretKey?.startsWith("sk_")) throw new CommerceError("CONFIG_ERROR", "secretKey must start with sk_", 0);
  const http = createHttp({ ...config, apiKey: config.secretKey });
  const id = encodeURIComponent;
  type Paging = { limit?: number; offset?: number };
  type Ok = { ok: true };
  const post = <T>(path: string, body?: unknown, key?: string) =>
    http<T>(path, { method: "POST", body, ...(key && { headers: { "idempotency-key": key }, repeatable: true }) });
  const patch = <T>(path: string, body: unknown) => http<T>(path, { method: "PATCH", body });
  const put = <T>(path: string, body: unknown) => http<T>(path, { method: "PUT", body });
  const remove = (path: string, query?: object) => http<Ok>(path, { method: "DELETE", query });
  const upload = <T>(path: string, raw: Uint8Array | Blob, type: string, query?: object) =>
    http<T>(path, { method: "POST", raw, headers: { "content-type": type }, query });
  const admin = "/v1/admin";

  return {
    products: {
      /** Products of every status, with the same filters as the shop and `status`. */
      list: (query: ProductQuery & { status?: Product["status"] } = {}) => http<Page<AdminProduct>>(`${admin}/products`, { query }),
      /** One product of any status, with the stock and the files of its variants. */
      get: (idOrSlug: string) => http<AdminProduct>(`${admin}/products/${id(idOrSlug)}`),
      /** Creates a product with at least one variant. Without `status: "active"` it is a draft that nobody sees. */
      create: (body: NewProduct) => post<AdminProduct>(`${admin}/products`, body),
      /** Changes the given fields. Variants have methods of their own. */
      update: (productId: string, body: Partial<Omit<NewProduct, "variants" | "kind">>) =>
        patch<AdminProduct>(`${admin}/products/${id(productId)}`, body),
      /** Only for products nobody has ordered. Throws CONFLICT otherwise: set status "archived" instead. */
      remove: (productId: string) => remove(`${admin}/products/${id(productId)}`),
      /** Adds a variant, for example another size. */
      addVariant: (productId: string, body: NewVariant) => post<AdminProduct>(`${admin}/products/${id(productId)}/variants`, body),
      /** Set active: false to stop selling a variant. Variants are kept because past orders refer to them. */
      updateVariant: (variantId: string, body: Partial<Omit<NewVariant, "stock">> & { active?: boolean }) =>
        patch<AdminProduct>(`${admin}/variants/${id(variantId)}`, body),
      /** Adds a file (up to 50 MB) to a variant of a digital product. Buyers get their own download links. */
      addFile: (variantId: string, filename: string, file: Uint8Array | Blob) =>
        upload<{ id: string; filename: string; size: number }>(
          `${admin}/variants/${id(variantId)}/files`,
          file,
          "application/octet-stream",
          { filename },
        ),
      /** Removes a file. Customers who bought it can no longer download it. */
      removeFile: (fileId: string) => remove(`${admin}/files/${id(fileId)}`),
    },
    media: {
      /** Uploads a PNG, JPEG, GIF or WebP image (up to 5 MB) and returns its URL for product images. */
      upload: (image: Uint8Array | Blob) => upload<{ url: string }>(`${admin}/media`, image, "image/*"),
    },
    emails: {
      /** What was sent to whom. The contents are not kept. */
      list: (query: Paging & { status?: EmailRecord["status"]; search?: string } = {}) => http<EmailRecord[]>(`${admin}/emails`, { query }),
    },
    categories: {
      /** All of them, also empty ones. The counts include drafts. */
      list: () => http<Category[]>(`${admin}/categories`),
      /** Creates a category, with `parentId` below another one. */
      create: (body: NewCategory) => post<{ id: string }>(`${admin}/categories`, body),
      /** A new name reaches the products and discounts of the category by itself. */
      update: (categoryId: string, body: Partial<NewCategory>) => patch<Ok>(`${admin}/categories/${id(categoryId)}`, body),
      /** Only when no product, discount or other category uses it. */
      remove: (categoryId: string) => remove(`${admin}/categories/${id(categoryId)}`),
    },
    collections: {
      /** All collections, also inactive ones, with the ids of their products. */
      list: () => http<(Collection & { active: boolean; position: number; productIds: string[] })[]>(`${admin}/collections`),
      /** Creates an empty collection. Fill it with `setProducts`. */
      create: (body: NewCollection) => post<{ id: string }>(`${admin}/collections`, body),
      /** Changes the given fields of a collection. */
      update: (collectionId: string, body: Partial<NewCollection>) => patch<Ok>(`${admin}/collections/${id(collectionId)}`, body),
      /** Replaces all products of the collection. Their order here is their order in the shop. */
      setProducts: (collectionId: string, productIds: string[]) =>
        put<Ok>(`${admin}/collections/${id(collectionId)}/products`, { productIds }),
      /** Deletes the collection. Its products stay. */
      remove: (collectionId: string) => remove(`${admin}/collections/${id(collectionId)}`),
    },
    inventory: {
      /** Adds to the stock, or takes away with a negative `delta`. The reason is kept in the history. */
      adjust: (variantId: string, body: { delta: number; reason: string; locationId?: string }) =>
        post<{ variantId: string; productId: string; sku: string; onHand: number; reserved: number; available: number }>(
          `${admin}/inventory/${id(variantId)}`,
          body,
        ),
      /** Every change of the stock with its reason, newest first. */
      history: (variantId: string, query: Paging = {}) =>
        http<{ delta: number; reason: string; reference: string | null; location: string | null; createdAt: string }[]>(
          `${admin}/inventory/${id(variantId)}`,
          { query },
        ),
      /** How many are in each location. */
      levels: (variantId: string) =>
        http<{ locationId: string; name: string; onHand: number }[]>(`${admin}/inventory/${id(variantId)}/levels`),
      /** Moves stock from one location to another. */
      transfer: (body: { variantId: string; from: string; to: string; quantity: number }) =>
        post<{ locationId: string; name: string; onHand: number }[]>(`${admin}/inventory-transfers`, body),
    },
    locations: {
      /** The places where stock is kept. */
      list: () => http<Location[]>(`${admin}/locations`),
      /** Adds a location, for example a second warehouse. */
      create: (body: { name: string; address?: Record<string, string>; priority?: number; active?: boolean }) =>
        post<{ id: string }>(`${admin}/locations`, body),
      /** Changes the given fields of a location. */
      update: (locationId: string, body: { name?: string; address?: Record<string, string>; priority?: number; active?: boolean }) =>
        patch<Ok>(`${admin}/locations/${id(locationId)}`, body),
    },
    discounts: {
      /** All coupons and automatic promotions. */
      list: () => http<Discount[]>(`${admin}/coupons`),
      /** Creates a coupon with a `code`, or a promotion with `automatic: true` and a `title`. */
      create: (body: NewDiscount) => post<{ id: string }>(`${admin}/coupons`, body),
      /** Changes the given fields. Code and type stay as they are. */
      update: (discountId: string, body: Partial<Omit<NewDiscount, "code" | "automatic" | "type">>) =>
        patch<Ok>(`${admin}/coupons/${id(discountId)}`, body),
      /** Only for promotions that were never used. Throws CONFLICT otherwise: set active to false instead. */
      remove: (discountId: string) => remove(`${admin}/coupons/${id(discountId)}`),
    },
    reviews: {
      /** Reviews of every status. */
      list: (query: Paging & { status?: AdminReview["status"] } = {}) => http<AdminReview[]>(`${admin}/reviews`, { query }),
      /** Approves or rejects a review, or answers it in public with `reply`. */
      update: (reviewId: string, body: { status?: "approved" | "rejected"; reply?: string | null }) =>
        patch<AdminReview>(`${admin}/reviews/${id(reviewId)}`, body),
    },
    orders: {
      /** Orders, newest first. `search` looks at the order number, the tracking number, the email and the name. */
      list: (
        query: Paging & {
          status?: Order["status"];
          fulfillment?: Order["fulfillmentStatus"];
          payment?: Order["paymentStatus"];
          search?: string;
        } = {},
      ) => http<Order[]>(`${admin}/orders`, { query }),
      /** One order with its items, payments and shipment. */
      get: (orderId: string) => http<Order>(`${admin}/orders/${id(orderId)}`),
      /** Status "cancelled" refunds whatever was paid. A cash on delivery parcel that was refused can be cancelled once it is marked as returned. The order stays "cancelling" until the refund is confirmed, then its stock is returned. */
      update: (
        orderId: string,
        body: {
          status?: "processing" | "cancelled";
          fulfillmentStatus?: "shipped" | "delivered";
          trackingNumber?: string;
          reason?: string;
        },
      ) => patch<Order>(`${admin}/orders/${id(orderId)}`, body),
      /** Marks the order as shipped and emails the customer, with the tracking link if there is one. */
      ship: (orderId: string, body: { carrier?: string; trackingNumber?: string; trackingUrl?: string } = {}) =>
        post<Order>(`${admin}/orders/${id(orderId)}/shipment`, body),
      /** Reports what became of the parcel, or corrects the tracking details. */
      updateShipment: (
        orderId: string,
        body: { status?: "in_transit" | "delivered" | "returned"; carrier?: string; trackingNumber?: string; trackingUrl?: string },
      ) => patch<Order>(`${admin}/orders/${id(orderId)}/shipment`, body),
      /** Gives back part or all of an order. The provider payment is used first and gift cards after it, unless you name a payment. */
      refund: (orderId: string, body: { amount: number; reason?: string; paymentId?: string }, idempotencyKey: string) =>
        post<RefundResult>(`${admin}/orders/${id(orderId)}/refunds`, body, idempotencyKey),
      /** The cash of a cash on delivery order has arrived. `amount` must be what was due. Repeating it changes nothing. */
      collectCash: (orderId: string, body: { amount: number; reference?: string; note?: string }) =>
        post<Order>(`${admin}/orders/${id(orderId)}/cash`, body),
      /** A note for staff. Customers never see it. */
      addNote: (orderId: string, body: string) =>
        post<{ id: string; author: string; body: string; createdAt: string }>(`${admin}/orders/${id(orderId)}/notes`, { body }),
      /** Everything that happened to the order, and who did it. */
      timeline: (orderId: string) =>
        http<{ at: string; kind: string; actor: string; data: Record<string, unknown> }[]>(`${admin}/orders/${id(orderId)}/timeline`),
      /** A printable page as HTML text. */
      invoice: (orderId: string) => http<string>(`${admin}/orders/${id(orderId)}/invoice`, { as: "text" }),
    },
    returns: {
      /** Returns, newest first. */
      list: (query: Paging & { status?: Return["status"]; orderId?: string } = {}) => http<Return[]>(`${admin}/returns`, { query }),
      /** One return with the refund that is suggested for it. */
      get: (returnId: string) => http<AdminReturn>(`${admin}/returns/${id(returnId)}`),
      /** For a customer who asks by phone. Staff are not bound to the return window. */
      create: (orderId: string, body: ReturnInput) => post<AdminReturn>(`${admin}/orders/${id(orderId)}/returns`, body),
      /** Approves or rejects a return. The customer gets an email. */
      decide: (returnId: string, body: { decision: "approved" | "rejected"; note?: string }) =>
        post<AdminReturn>(`${admin}/returns/${id(returnId)}/decision`, body),
      /** restock lists the orderItemIds that can be sold again. */
      receive: (returnId: string, body: { restock?: string[]; note?: string } = {}) =>
        post<AdminReturn>(`${admin}/returns/${id(returnId)}/receive`, body),
      /**
       * Without an amount the customer gets what the items cost after discounts and with tax, or what is left to refund. Shipping is not included.
       * Zero closes the return without paying, for example when the order was refunded already. `refund` is null then.
       */
      refund: (returnId: string, body: { amount?: number } = {}) =>
        post<{ return: AdminReturn; refund: RefundResult | null; order: Order }>(`${admin}/returns/${id(returnId)}/refund`, body),
    },
    payments: {
      /** Payments of every provider. Gift cards that paid a part are in it too. */
      list: (query: Paging & { status?: PaymentStatus; provider?: string; search?: string } = {}) =>
        http<PaymentRecord[]>(`${admin}/payments`, { query }),
      /** One payment with its refunds and every message from the provider. */
      get: (paymentId: string) => http<PaymentDetails>(`${admin}/payments/${id(paymentId)}`),
      /** Asks the provider for the state of this payment right now. */
      sync: (paymentId: string) => post<PaymentDetails>(`${admin}/payments/${id(paymentId)}/sync`),
      /** Status "pending" means it is on its way. The server continues by itself and sends payment.refunded when it is done. */
      refund: (paymentId: string, body: { amount: number; reason?: string }, idempotencyKey: string) =>
        post<{ id: string; amount: number; status: RefundStatus; refunds: RefundPart[] }>(
          `${admin}/payments/${id(paymentId)}/refunds`,
          body,
          idempotencyKey,
        ),
      /** Messages from payment providers, and what became of them. */
      events: (query: Paging & { status?: PaymentEvent["status"] } = {}) => http<PaymentEvent[]>(`${admin}/payment-events`, { query }),
    },
    refunds: {
      /** Refunds of every provider. `status: "pending"` finds those that wait for the provider or for staff. */
      list: (query: Paging & { status?: RefundStatus } = {}) => http<RefundRecord[]>(`${admin}/refunds`, { query }),
      /** Records that staff sent the money by hand, or could not. For providers without a refund API. */
      payout: (refundId: string, body: { status: "succeeded" | "failed"; bankReference?: string; note?: string }) =>
        post<Ok>(`${admin}/refunds/${id(refundId)}/payout`, body),
    },
    transfers: {
      /** `search` looks at the reference, the bank's reference and the email. */
      list: (query: Paging & { direction?: Transfer["direction"]; status?: Transfer["status"]; search?: string } = {}) =>
        http<Transfer[]>(`${admin}/transfers`, { query }),
      /**
       * The money is on your account. The amount must be exactly the amount of the payment, and a bank reference works only once.
       * This also works after the checkout has ended. The order is then created if the goods are still there, otherwise the money goes back.
       */
      confirm: (ref: string, body: { amount: number; bankReference: string; note?: string }) =>
        post<Ok>(`${admin}/transfers/${id(ref)}/confirm`, body),
      /** The money did not come, or not as it should. The customer's checkout can end then. */
      reject: (ref: string, body: { note: string }) => post<Ok>(`${admin}/transfers/${id(ref)}/reject`, body),
    },
    reconciliation: {
      /** Past comparisons with the providers. */
      list: (query: Paging = {}) => http<ReconciliationRun[]>(`${admin}/reconciliations`, { query }),
      /** One comparison with every difference it found. */
      get: (runId: string) => http<ReconciliationRun & { issues: ReconciliationIssue[] }>(`${admin}/reconciliations/${id(runId)}`),
      /** Compares every payment and refund of the period with the provider. */
      run: (body: { provider: string; from: string; to: string }) =>
        post<ReconciliationRun & { issues: ReconciliationIssue[] }>(`${admin}/reconciliations`, body),
      /** Differences from all comparisons. `status: "open"` are those that nobody has settled. */
      issues: (query: Paging & { status?: ReconciliationIssue["status"] } = {}) =>
        http<ReconciliationIssue[]>(`${admin}/reconciliation-issues`, { query }),
      /** Marks a difference as settled, with a note about how. */
      resolve: (issueId: string, body: { note: string }) => post<Ok>(`${admin}/reconciliation-issues/${id(issueId)}/resolve`, body),
    },
    giftCards: {
      /** Gift cards with their balance. Codes are never shown, only their last four characters. */
      list: (query: Paging & { status?: AdminGiftCard["status"]; search?: string } = {}) =>
        http<AdminGiftCard[]>(`${admin}/gift-cards`, { query }),
      /** One card with its ledger. */
      get: (giftCardId: string) => http<AdminGiftCardDetails>(`${admin}/gift-cards/${id(giftCardId)}`),
      /** The codes are returned only here. The server keeps nothing but their hashes. */
      create: (body: NewGiftCard) =>
        post<{ id: string; code: string; hint: string; expiresAt: string | null }[]>(`${admin}/gift-cards`, body),
      /** "cancelled" removes the balance for good. "disabled" can be undone. */
      update: (giftCardId: string, body: { status?: "active" | "disabled" | "cancelled"; expiresAt?: string | null; note?: string }) =>
        patch<AdminGiftCardDetails>(`${admin}/gift-cards/${id(giftCardId)}`, body),
      /** Adds to the balance or takes from it. The note is kept in the ledger. */
      adjust: (giftCardId: string, body: { delta: number; note: string }, idempotencyKey: string) =>
        post<AdminGiftCardDetails>(`${admin}/gift-cards/${id(giftCardId)}/adjust`, body, idempotencyKey),
      /** For a lost or leaked code. The old one stops working at once. */
      replaceCode: (giftCardId: string) =>
        post<{ id: string; code: string; hint: string }>(`${admin}/gift-cards/${id(giftCardId)}/replace-code`),
    },
    customers: {
      /** Customers. `search` looks at the email and the name. */
      list: (query: Paging & { search?: string } = {}) => http<AdminCustomer[]>(`${admin}/customers`, { query }),
      /** recentOrders is empty for staff who may not read orders. */
      get: (customerId: string) => http<AdminCustomerDetails>(`${admin}/customers/${id(customerId)}`),
      /** disabled signs the customer out everywhere and stops new sign-ins. */
      update: (customerId: string, body: { name?: string; disabled?: boolean; taxExempt?: boolean; metadata?: Record<string, string> }) =>
        patch<Omit<AdminCustomerDetails, "recentOrders">>(`${admin}/customers/${id(customerId)}`, body),
      /** Deletes the account and removes personal data from past orders. */
      remove: (customerId: string) => remove(`${admin}/customers/${id(customerId)}`),
      /** Everything the store holds about this customer, for a request under privacy law. */
      exportData: (customerId: string) => http<Record<string, unknown>>(`${admin}/customers/${id(customerId)}/export`),
      /** Carts that signed-in customers left behind. */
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
        >(`${admin}/carts/abandoned`, { query }),
    },
    analytics: {
      /** Sales, conversion, best sellers and more for a period. */
      get: (query: { from?: string; to?: string; timezone?: string } = {}) => http<Analytics>(`${admin}/analytics`, { query }),
      /** Requests to the public API per day, for the last 90 days. */
      usage: () => http<{ day: string; requests: number }[]>(`${admin}/usage`),
    },
    reports: {
      /** The reports there are. */
      list: () => http<{ name: ReportName; title: string; dated: boolean; filtered: boolean }[]>(`${admin}/reports`),
      /** product (id or slug) and category work for the reports "product-sales" and "products". */
      get: (name: ReportName, query: ReportQuery = {}) => http<Report>(`${admin}/reports/${id(name)}`, { query }),
      /** The same as a CSV file. Amounts are decimal numbers, and cells that look like formulas are made harmless. */
      csv: (name: ReportName, query: ReportQuery = {}) =>
        http<string>(`${admin}/reports/${id(name)}`, { query: { ...query, format: "csv" }, as: "text" }),
    },
    settings: {
      /** Settings of the store with its shipping, taxes and plugins. */
      get: () =>
        http<{
          store: StoreSettings & {
            currency: string;
            status: string;
            taxInclusive: boolean;
            bankTransfer: BankDetails | null;
            cashOnDelivery: CashRules | null;
          };
          shippingZones: ShippingZone[];
          shippingMethods: ShippingMethod[];
          taxRates: Required<TaxRate>[];
          plugins: InstalledPlugin[];
          paymentProviders: string[];
        }>(`${admin}/settings`),
      /** Bank details are missing here on purpose: only a signed-in member of staff can change them. */
      update: (body: Partial<StoreSettings> & { cashOnDelivery?: CashRules | null }) => patch<Ok>(`${admin}/settings`, body),
    },
    shipping: {
      /** The customer pays price plus pricePerKg for every started kilogram. Give a zone, or one country ("*" for everywhere). */
      create: (body: {
        name: string;
        price: number;
        country?: string;
        zoneId?: string;
        pricePerKg?: number;
        maxWeightGrams?: number | null;
        freeOver?: number | null;
        active?: boolean;
      }) => post<{ id: string }>(`${admin}/shipping-methods`, body),
      /** Changes the given fields of a shipping method. */
      update: (
        methodId: string,
        body: {
          name?: string;
          zoneId?: string;
          price?: number;
          pricePerKg?: number;
          maxWeightGrams?: number | null;
          freeOver?: number | null;
          active?: boolean;
        },
      ) => patch<Ok>(`${admin}/shipping-methods/${id(methodId)}`, body),
      /** Deletes a shipping method. Past orders keep its name and price. */
      remove: (methodId: string) => remove(`${admin}/shipping-methods/${id(methodId)}`),
      /** regions narrows the countries down. A fallback zone counts only where no other zone matches. */
      createZone: (body: { name: string; countries: string[]; regions?: string[]; fallback?: boolean }) =>
        post<{ id: string }>(`${admin}/shipping-zones`, body),
      /** Changes the given fields of a zone. */
      updateZone: (zoneId: string, body: { name?: string; countries?: string[]; regions?: string[]; fallback?: boolean }) =>
        patch<Ok>(`${admin}/shipping-zones/${id(zoneId)}`, body),
      /** Deletes a zone. Throws CONFLICT while it still has shipping methods: delete or move those first. */
      removeZone: (zoneId: string) => remove(`${admin}/shipping-zones/${id(zoneId)}`),
    },
    taxes: {
      /** One rate per country, region and tax class. A rate for a region replaces the rate of its country. */
      set: (body: TaxRate) => put<Ok>(`${admin}/tax-rates`, body),
      /** Deletes one rate. */
      remove: (key: { country: string; region?: string; taxClass?: string }) => remove(`${admin}/tax-rates`, key),
    },
    plugins: {
      /** Plugins of this server, and whether this store uses them. */
      list: () => http<InstalledPlugin[]>(`${admin}/plugins`),
      /** Switches a plugin on or off for this store only. Payments that were already started are still finished. */
      setEnabled: (name: string, enabled: boolean) => patch<Ok>(`${admin}/plugins/${id(name)}`, { enabled }),
    },
    webhooks: {
      /** Endpoints of this store and the events they can ask for. */
      list: () => http<{ endpoints: WebhookEndpoint[]; eventTypes: EventType[]; version: string }>(`${admin}/webhooks`),
      /** The secret is returned only here. Store it and verify every request with verifyWebhook(). */
      create: (body: { url: string; events: EventType[] }) =>
        post<{ id: string; url: string; events: EventType[]; secret: string }>(`${admin}/webhooks`, body),
      /** Changes the address or the events, or switches the endpoint on and off. */
      update: (webhookId: string, body: { active?: boolean; url?: string; events?: EventType[] }) =>
        patch<Ok>(`${admin}/webhooks/${id(webhookId)}`, body),
      /** Returns a new secret. For 24 hours every request is signed with both, so no event is lost while you switch. */
      rotateSecret: (webhookId: string) =>
        post<{ id: string; secret: string; previousValidUntil: string }>(`${admin}/webhooks/${id(webhookId)}/rotate-secret`),
      /** Sends a harmless webhook.test event. */
      test: (webhookId: string) => post<{ deliveryId: string }>(`${admin}/webhooks/${id(webhookId)}/test`),
      /** Deletes the endpoint. Nothing more is sent to it. */
      remove: (webhookId: string) => remove(`${admin}/webhooks/${id(webhookId)}`),
      /** What was sent, with the last answer of your endpoint. */
      deliveries: (query: Paging & { endpointId?: string; status?: WebhookDelivery["status"] } = {}) =>
        http<WebhookDelivery[]>(`${admin}/webhook-deliveries`, { query }),
      /** Sends one delivery again. */
      replay: (deliveryId: string) => post<Ok>(`${admin}/webhook-deliveries/${id(deliveryId)}/replay`),
    },
    audit: {
      /** The activity log: who changed what, newest first. */
      list: (query: Paging & { action?: string; actor?: string; target?: string } = {}) =>
        http<{ id: number; actor: string; action: string; target: string; data: Record<string, unknown>; createdAt: string }[]>(
          `${admin}/audit`,
          { query },
        ),
    },
  };
}
export type Admin = ReturnType<typeof createAdmin>;
