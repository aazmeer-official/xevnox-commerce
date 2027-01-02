<!-- Made by scripts/reference.mjs from the comments in the source. Change them there. -->
# Types

All of them can be imported, for example `import type { Cart } from "@xevnox/commerce"`.

## Shop

### Address

```typescript
interface Address {
  name: string;
  line1: string;
  line2?: string;
  city: string;
  region?: string;
  /** Leave it out where there is none. */
  postalCode?: string;
  country: string;
  phone?: string;
}
```

### AppliedDiscount

```typescript
interface AppliedDiscount {
  id?: string;
  label: string;
  amount: number;
  freeShipping?: boolean;
}
```

### Cart

```typescript
interface Cart {
  id: string;
  currency: string;
  /** False when the cart holds only files and gift cards. Then no address and no shipping method are needed. */
  requiresShipping: boolean;
  items: CartItem[];
  subtotal: number;
}
```

### CartItem

```typescript
interface CartItem {
  id: string;
  variantId: string;
  productId: string;
  slug: string;
  image: string | null;
  sku: string;
  title: string;
  variantTitle: string;
  kind: ProductKind;
  /** What the customer entered for this line, for example an engraving or the recipient of a gift card. */
  metadata: Record<string, string>;
  unitPrice: number;
  quantity: number;
  available: number;
  /** False when the item was archived or there is less stock than the quantity in the cart. */
  purchasable: boolean;
}
```

### Category

```typescript
interface Category {
  id: string;
  /** What products and discounts name, and what the filter "category" takes. */
  name: string;
  /** The category above this one. */
  parentId: string | null;
  description: string;
  image: string | null;
  position: number;
  /** Products directly in this category. */
  products: number;
  /** These and everything in the categories below. This is how many useProducts({ category }) finds. */
  totalProducts: number;
}
```

### Checkout

```typescript
interface Checkout {
  id: string;
  status: "pending" | "awaiting_payment" | "completed" | "expired" | "cancelled";
  email: string;
  currency: string;
  requiresShipping: boolean;
  lines: CheckoutLine[];
  subtotal: number;
  discount: number;
  discounts: AppliedDiscount[];
  discountLabel: string | null;
  couponCode: string | null;
  shipping: number;
  shippingLabel: string | null;
  shippingMethodId: string | null;
  tax: number;
  taxLines: TaxLine[];
  total: number;
  /** Amounts that are set aside on gift cards for this checkout. */
  giftCards: { id: string; hint: string; amount: number }[];
  /** What is left to pay with another method. */
  amountDue: number;
  /** The latest payment that is not a gift card. */
  payment: { id: string; provider: string; status: PaymentStatus; amount: number; failure: string | null } | null;
  shippingAddress: Address | null;
  billingAddress: Address | null;
  note: string | null;
  metadata: Record<string, string>;
  expiresAt: string;
  /** amountDue is the cash that the courier collects. 0 when the order is paid. */
  order: { id: string; number: number; amountDue: number } | null;
}
```

### CheckoutInput

```typescript
interface CheckoutInput {
  email: string;
  /** Needed when the cart has something to ship. */
  shippingAddress?: Address;
  shippingMethodId?: string;
  billingAddress?: Address;
  /** Where the customer lives. Needed for files when there is neither a shipping nor a billing address, because it decides the tax. */
  country?: string;
  region?: string;
  couponCode?: string;
  giftCards?: string[];
  giftCardIds?: string[];
  note?: string;
  metadata?: Record<string, string>;
  /** The total you showed the customer. The server refuses with PRICE_CHANGED if the real total differs. */
  expectedTotal?: number;
}
```

### CheckoutLine

```typescript
interface CheckoutLine {
  variantId: string;
  productId?: string;
  sku: string;
  title: string;
  kind: ProductKind;
  unitPrice: number;
  quantity: number;
  discount?: number;
  tax?: number;
  metadata?: Record<string, string>;
}
```

### CheckoutPatch

null removes a value. Everything left out stays as it is.

```typescript
type CheckoutPatch = {
  [K in keyof CheckoutInput]?:
    | CheckoutInput[K]
    | (K extends "shippingAddress" | "shippingMethodId" | "billingAddress" | "couponCode" | "note" ? null : never);
};
```

### Collection

```typescript
interface Collection {
  id: string;
  slug: string;
  title: string;
  description: string;
  image: string | null;
  products: number;
}
```

### Customer

```typescript
interface Customer {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
}
```

### Destination

```typescript
interface Destination {
  country: string;
  region?: string;
  city?: string;
  postalCode?: string;
}
```

### Download

```typescript
interface Download {
  id: string;
  filename: string;
  size: number;
  remaining: number;
  expiresAt: string;
}
```

### GiftCard

```typescript
interface GiftCard {
  id: string;
  /** The last four characters of the code. */
  hint: string;
  currency: string;
  balance: number;
  /** Set aside for checkouts that are not paid yet. It comes back to the balance when they are given up. */
  held: number;
  initialAmount: number;
  status: "active" | "disabled" | "expired" | "inactive";
  expiresAt: string | null;
}
```

### GiftCardEntry

```typescript
interface GiftCardEntry {
  kind: "issue" | "hold" | "release" | "capture" | "refund" | "adjust" | "void";
  amount: number;
  balanceAfter: number;
  orderNumber: number | null;
  createdAt: string;
}
```

### Order

```typescript
interface Order {
  id: string;
  number: number;
  email: string;
  currency: string;
  subtotal: number;
  discount: number;
  discounts: AppliedDiscount[];
  discountLabel: string | null;
  shipping: number;
  shippingLabel: string | null;
  tax: number;
  taxLines: { name: string; rateBps?: number; taxable?: number; amount: number; shipping?: boolean }[];
  total: number;
  refunded: number;
  /** Refunds that were started but are not confirmed yet. */
  refundPending: number;
  /** "cancelling" means the refund is running. The order is cancelled once the money is on its way back. */
  status: "confirmed" | "processing" | "cancelling" | "cancelled";
  /** "pending" is cash on delivery that nobody has received yet, "cancelled" cash that never came. */
  paymentStatus: "pending" | "paid" | "partially_refunded" | "refunded" | "cancelled";
  /** What is still to pay in cash when the parcel arrives. 0 for orders that were paid at once. */
  amountDue: number;
  fulfillmentStatus: "unfulfilled" | "shipped" | "delivered";
  requiresShipping: boolean;
  trackingNumber: string | null;
  shipment: Shipment | null;
  /** The first payment in payments. null for orders that cost nothing. */
  paymentId: string | null;
  payments: OrderPayment[];
  customerId: string | null;
  shippingAddress: Address | null;
  billingAddress: Address | null;
  note: string | null;
  metadata: Record<string, string>;
  createdAt: string;
  items: OrderItem[];
}
```

### OrderDetails

One order with everything the customer can do with it.

```typescript
interface OrderDetails extends Order {
  returns: Return[];
  downloads: Download[];
}
```

### OrderItem

```typescript
interface OrderItem {
  id: string;
  productId: string | null;
  variantId: string;
  title: string;
  sku: string;
  unitPrice: number;
  quantity: number;
  /** This line's share of the order's discount and tax. */
  discount: number;
  tax: number;
  requiresShipping: boolean;
  metadata: Record<string, string>;
}
```

### OrderPayment

```typescript
interface OrderPayment {
  id: string;
  provider: string;
  amount: number;
  status: PaymentStatus;
  giftCardHint: string | null;
  disputeStatus: "open" | "won" | "lost" | null;
}
```

### OwnReview

```typescript
interface OwnReview extends Review {
  productId: string;
  productTitle: string;
  productSlug: string;
  status: "pending" | "approved" | "rejected";
}
```

### Page

```typescript
interface Page<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}
```

### Payment

```typescript
interface Payment {
  /** null when nothing was left to pay and the order exists already. */
  id: string | null;
  provider: string;
  providerRef: string;
  clientSecret: string;
  /** "pending" with the provider "cash_on_delivery" means: the order is placed, and the courier collects the money. */
  status: "pending" | "succeeded" | "cancelled" | "failed";
  amount: number;
  currency: string;
  action: PaymentAction | null;
  /** Why the payment failed, in words the customer may see. */
  failure: string | null;
}
```

### PaymentAction

What the customer has to do next. Showing it proves nothing: always call payments.verify() afterwards.

```typescript
type PaymentAction =
  | { type: "redirect"; url: string }
  | { type: "form"; url: string; fields: Record<string, string> }
  | {
      type: "instructions";
      reference: string;
      amount: number;
      currency: string;
      details: { label: string; value: string }[];
      expiresAt: string | null;
    };
```

### PaymentField

A field the storefront has to show for a payment method, such as a wallet number.

```typescript
interface PaymentField {
  name: string;
  label: string;
  pattern?: string;
}
```

### PaymentStatus

```typescript
type PaymentStatus = "pending" | "authorized" | "succeeded" | "cancelled" | "failed";
```

### Product

```typescript
interface Product {
  id: string;
  title: string;
  slug: string;
  description: string;
  kind: ProductKind;
  category: string | null;
  tags: string[];
  attributes: Record<string, string>;
  images: string[];
  featured: boolean;
  seoTitle: string | null;
  seoDescription: string | null;
  /** Approved reviews only. average is null without reviews. */
  rating: { average: number | null; count: number };
  status: "draft" | "active" | "archived";
  createdAt: string;
  variants: Variant[];
}
```

### ProductKind

```typescript
type ProductKind = "physical" | "digital" | "gift_card";
```

### ProductQuery

```typescript
interface ProductQuery {
  /** Name of a category. Products of the categories below it are found too. */
  category?: string;
  /** Slug or id of a collection. */
  collection?: string;
  tag?: string;
  kind?: ProductKind;
  search?: string;
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  featured?: boolean;
  /** Inside a collection the default is "manual": the order chosen by the store. */
  sort?: "newest" | "title" | "price_asc" | "price_desc" | "rating" | "manual";
  limit?: number;
  offset?: number;
}
```

### ProductReviews

```typescript
interface ProductReviews extends Page<Review> {
  average: number | null;
  distribution: Record<"1" | "2" | "3" | "4" | "5", number>;
}
```

### Quote

```typescript
interface Quote {
  currency: string;
  subtotal: number;
  discount: number;
  shipping: number;
  tax: number;
  total: number;
  taxInclusive: boolean;
  discounts: AppliedDiscount[];
  taxLines: TaxLine[];
  discountLabel: string | null;
  /** False when another promotion was better than the entered coupon. */
  couponApplied: boolean;
  /** What each gift card would pay. Gift cards are money: they change amountDue, never total. */
  giftCards: { id: string; hint: string; balance: number; amount: number }[];
  amountDue: number;
}
```

### QuoteInput

```typescript
interface QuoteInput extends Partial<Destination> {
  couponCode?: string;
  shippingMethodId?: string;
  email?: string;
  /** Gift card codes, and ids of cards the signed-in customer has saved. */
  giftCards?: string[];
  giftCardIds?: string[];
}
```

### Return

```typescript
interface Return {
  id: string;
  number: number;
  status: "requested" | "approved" | "rejected" | "cancelled" | "received" | "refunded";
  reason: string;
  staffNote: string | null;
  refundAmount: number | null;
  orderId: string;
  orderNumber: number;
  email: string;
  currency: string;
  createdAt: string;
  updatedAt: string;
  items: { orderItemId: string; title: string; sku: string; quantity: number; unitPrice: number; restocked: boolean }[];
}
```

### ReturnInput

```typescript
interface ReturnInput {
  items: { orderItemId: string; quantity: number }[];
  reason: string;
}
```

### Review

```typescript
interface Review {
  id: string;
  author: string;
  rating: number;
  title: string;
  body: string;
  reply: string | null;
  createdAt: string;
}
```

### SavedAddress

```typescript
interface SavedAddress {
  id: string;
  address: Address;
  isDefault: boolean;
}
```

### Shipment

```typescript
interface Shipment {
  id: string;
  status: "shipped" | "in_transit" | "delivered" | "returned";
  carrier: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  createdAt: string;
  updatedAt: string;
}
```

### ShippingOption

```typescript
interface ShippingOption {
  id: string;
  name: string;
  price: number;
  freeOver: number | null;
}
```

### StoreInfo

```typescript
interface StoreInfo {
  name: string;
  currency: string;
  taxInclusive: boolean;
  returnWindowDays: number;
  paymentProviders: string[];
  paymentMethods: { name: string; fields: PaymentField[] }[];
}
```

### TaxLine

```typescript
interface TaxLine {
  name: string;
  rateBps: number;
  taxable: number;
  amount: number;
  shipping?: boolean;
}
```

### TrackedOrder

What a guest sees through the link in the order email.

```typescript
type TrackedOrder = Omit<OrderDetails, "customerId" | "paymentId" | "metadata">;
```

### Variant

```typescript
interface Variant {
  id: string;
  sku: string;
  title: string;
  options: Record<string, string>;
  /** Integer minor units, for example cents. Format with formatMoney(). */
  price: number;
  compareAtPrice: number | null;
  weightGrams: number;
  barcode: string | null;
  available: number;
}
```

## Your own servers

### AdminCustomer

```typescript
interface AdminCustomer extends Customer {
  disabled: boolean;
  taxExempt: boolean;
  orders: number;
  createdAt: string;
}
```

### AdminCustomerDetails

```typescript
type AdminCustomerDetails = AdminCustomer & {
  totalSpent: number;
  metadata: Record<string, string>;
  addresses: SavedAddress[];
  recentOrders: Order[];
};
```

### AdminGiftCard

```typescript
interface AdminGiftCard {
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
```

### AdminGiftCardDetails

```typescript
interface AdminGiftCardDetails extends AdminGiftCard {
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
```

### AdminProduct

```typescript
interface AdminProduct extends Omit<Product, "variants"> {
  taxClass: string;
  metadata: Record<string, string>;
  variants: AdminVariant[];
}
```

### AdminReturn

suggestedRefund is what the items cost after discounts and with tax, or what is left to refund.

```typescript
type AdminReturn = Return & { suggestedRefund: number };
```

### AdminReview

```typescript
interface AdminReview extends OwnReview {}
```

### AdminVariant

```typescript
interface AdminVariant extends Variant {
  active: boolean;
  onHand: number;
  reserved: number;
  lengthMm: number | null;
  widthMm: number | null;
  heightMm: number | null;
  files: { id: string; filename: string; size: number }[];
}
```

### Analytics

```typescript
interface Analytics {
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
```

### BankDetails

```typescript
interface BankDetails {
  bankName: string;
  accountTitle: string;
  iban: string;
  instructions?: string;
  /** How long the goods stay reserved while the store waits for the money. */
  holdHours?: number;
}
```

### CashRules

```typescript
interface CashRules {
  /** The most that a courier should collect for one order, in minor units. */
  maxAmount?: number;
  /** Only parcels to these countries. Without it, everywhere the store ships to. */
  countries?: string[];
  /** Unpaid orders that one email address or phone number may have at a time. 3 when left out. */
  maxOpenOrders?: number;
}
```

### Discount

```typescript
interface Discount extends Omit<NewDiscount, "code" | "title"> {
  id: string;
  /** null for automatic promotions, which have a title instead. */
  code: string | null;
  title: string | null;
  active: boolean;
  used: number;
}
```

### EmailRecord

```typescript
interface EmailRecord {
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
```

### EventType

```typescript
type EventType =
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
```

### InstalledPlugin

```typescript
interface InstalledPlugin {
  name: string;
  version: string;
  description: string;
  permissions: string[];
  provides: string[];
  enabled: boolean;
}
```

### Location

```typescript
interface Location {
  id: string;
  name: string;
  address: Record<string, string>;
  /** Sales are taken from the location with the lowest number first. */
  priority: number;
  active: boolean;
  units: number;
}
```

### NewCategory

```typescript
interface NewCategory {
  name: string;
  parentId?: string | null;
  description?: string;
  image?: string | null;
  position?: number;
}
```

### NewCollection

```typescript
interface NewCollection {
  title: string;
  slug: string;
  description?: string;
  image?: string | null;
  active?: boolean;
  position?: number;
}
```

### NewDiscount

```typescript
interface NewDiscount {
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
```

### NewGiftCard

```typescript
interface NewGiftCard {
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
```

### NewProduct

```typescript
interface NewProduct {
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
```

### NewVariant

```typescript
interface NewVariant {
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
```

### PaymentDetails

```typescript
interface PaymentDetails extends Omit<PaymentRecord, "email" | "giftCardHint" | "orderNumber" | "refunded"> {
  checkoutId: string;
  updatedAt: string;
  refunds: RefundRecord[];
  events: PaymentEvent[];
  history: { actor: string; action: string; data: Record<string, unknown>; createdAt: string }[];
}
```

### PaymentEvent

```typescript
interface PaymentEvent {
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
```

### PaymentRecord

```typescript
interface PaymentRecord {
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
```

### ReconciliationIssue

```typescript
interface ReconciliationIssue {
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
```

### ReconciliationRun

```typescript
interface ReconciliationRun {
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
```

### RefundPart

```typescript
interface RefundPart {
  id: string;
  paymentId: string;
  provider: string;
  amount: number;
  status: RefundStatus;
  failure: string | null;
}
```

### RefundRecord

```typescript
interface RefundRecord {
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
```

### RefundResult

```typescript
interface RefundResult {
  key: string;
  amount: number;
  status: RefundStatus;
  refunds: RefundPart[];
}
```

### RefundStatus

```typescript
type RefundStatus = "pending" | "succeeded" | "failed";
```

### Report

```typescript
interface Report {
  name: string;
  title: string;
  currency: string;
  range: { from: string; to: string; timezone: string } | null;
  columns: { key: string; label: string; kind?: "money" }[];
  rows: Record<string, string | number | null>[];
  /** false when the report was cut off at 50,000 rows. Ask for a shorter period then. */
  complete: boolean;
}
```

### ReportName

```typescript
type ReportName =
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
```

### ReportQuery

```typescript
interface ReportQuery {
  from?: string;
  to?: string;
  timezone?: string;
  product?: string;
  category?: string;
}
```

### ShippingMethod

```typescript
interface ShippingMethod {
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
```

### ShippingZone

```typescript
interface ShippingZone {
  id: string;
  name: string;
  countries: string[];
  regions: string[];
  fallback: boolean;
}
```

### StoreSettings

```typescript
interface StoreSettings {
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
```

### TaxRate

```typescript
interface TaxRate {
  country: string;
  region?: string;
  taxClass?: string;
  name?: string;
  rateBps: number;
  appliesToShipping?: boolean;
}
```

### Transfer

```typescript
interface Transfer {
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
```

### WebhookDelivery

```typescript
interface WebhookDelivery {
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
```

### WebhookEndpoint

```typescript
interface WebhookEndpoint {
  id: string;
  url: string;
  events: EventType[];
  active: boolean;
  /** Deliveries in a row that were given up. At 10 the endpoint is turned off. */
  failures: number;
  previousSecretValidUntil: string | null;
  createdAt: string;
}
```

## Webhooks

### CommerceEvent

```typescript
interface CommerceEvent<T = Record<string, unknown>> {
  id: string;
  type: string;
  /** Date of the payload format. It changes only when a payload changes in a way that could break your code. */
  version: string;
  storeId: string;
  createdAt: string;
  data: T;
}
```

## React

### CommerceProviderProps

```typescript
interface CommerceProviderProps {
  children?: ReactNode;
  /** Used to create the client. Changing apiUrl or publicKey creates a new client with an empty cache. */
  config?: CommerceConfig;
  /** Or pass a client you created yourself. */
  client?: Commerce;
}
```

### Mutation

```typescript
interface Mutation<A extends unknown[], T> {
  /** For event handlers. Never rejects: resolves to undefined on failure, with the reason in error. */
  mutate(...args: A): Promise<T | undefined>;
  /** Rejects on failure, for use with try/catch. */
  mutateAsync(...args: A): Promise<T>;
  isPending: boolean;
  error: CommerceError | undefined;
  reset(): void;
}
```

### QueryOptions

```typescript
interface QueryOptions<T> {
  /** Data fetched on the server. Shown at once and not requested again until it is stale. */
  initialData?: T;
  /** How long a result is reused without a new request. Default 30 seconds. */
  staleTime?: number;
  /** Set false to wait, for example until an id is known. */
  enabled?: boolean;
}
```

### QueryResult

```typescript
interface QueryResult<T> {
  data: T | undefined;
  error: CommerceError | undefined;
  /** True until the first result or error arrives. */
  isLoading: boolean;
  /** True during any request, including background refreshes. */
  isFetching: boolean;
  refetch(): Promise<void>;
}
```
