export type ProductKind = "physical" | "digital" | "gift_card";
export interface Variant {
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
export interface Product {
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
export interface Page<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}
export interface ProductQuery {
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
export interface Category {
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
export interface Collection {
  id: string;
  slug: string;
  title: string;
  description: string;
  image: string | null;
  products: number;
}
export interface Review {
  id: string;
  author: string;
  rating: number;
  title: string;
  body: string;
  reply: string | null;
  createdAt: string;
}
export interface ProductReviews extends Page<Review> {
  average: number | null;
  distribution: Record<"1" | "2" | "3" | "4" | "5", number>;
}
export interface OwnReview extends Review {
  productId: string;
  productTitle: string;
  productSlug: string;
  status: "pending" | "approved" | "rejected";
}
/** A field the storefront has to show for a payment method, such as a wallet number. */
export interface PaymentField {
  name: string;
  label: string;
  pattern?: string;
}
export interface StoreInfo {
  name: string;
  currency: string;
  taxInclusive: boolean;
  returnWindowDays: number;
  paymentProviders: string[];
  paymentMethods: { name: string; fields: PaymentField[] }[];
}
export interface CartItem {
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
export interface Cart {
  id: string;
  currency: string;
  /** False when the cart holds only files and gift cards. Then no address and no shipping method are needed. */
  requiresShipping: boolean;
  items: CartItem[];
  subtotal: number;
}
export interface Address {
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
export interface SavedAddress {
  id: string;
  address: Address;
  isDefault: boolean;
}
export interface Destination {
  country: string;
  region?: string;
  city?: string;
  postalCode?: string;
}
export interface ShippingOption {
  id: string;
  name: string;
  price: number;
  freeOver: number | null;
}
export interface TaxLine {
  name: string;
  rateBps: number;
  taxable: number;
  amount: number;
  shipping?: boolean;
}
export interface AppliedDiscount {
  id?: string;
  label: string;
  amount: number;
  freeShipping?: boolean;
}
export interface QuoteInput extends Partial<Destination> {
  couponCode?: string;
  shippingMethodId?: string;
  email?: string;
  /** Gift card codes, and ids of cards the signed-in customer has saved. */
  giftCards?: string[];
  giftCardIds?: string[];
}
export interface Quote {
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
export interface CheckoutLine {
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
export interface Checkout {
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
export interface CheckoutInput {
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
/** null removes a value. Everything left out stays as it is. */
export type CheckoutPatch = {
  [K in keyof CheckoutInput]?:
    | CheckoutInput[K]
    | (K extends "shippingAddress" | "shippingMethodId" | "billingAddress" | "couponCode" | "note" ? null : never);
};
export type PaymentStatus = "pending" | "authorized" | "succeeded" | "cancelled" | "failed";
/** What the customer has to do next. Showing it proves nothing: always call payments.verify() afterwards. */
export type PaymentAction =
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
export interface Payment {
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
export interface GiftCard {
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
export interface GiftCardEntry {
  kind: "issue" | "hold" | "release" | "capture" | "refund" | "adjust" | "void";
  amount: number;
  balanceAfter: number;
  orderNumber: number | null;
  createdAt: string;
}
export interface Customer {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
}
export interface Shipment {
  id: string;
  status: "shipped" | "in_transit" | "delivered" | "returned";
  carrier: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface OrderItem {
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
export interface OrderPayment {
  id: string;
  provider: string;
  amount: number;
  status: PaymentStatus;
  giftCardHint: string | null;
  disputeStatus: "open" | "won" | "lost" | null;
}
export interface Order {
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
export interface Return {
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
export interface ReturnInput {
  items: { orderItemId: string; quantity: number }[];
  reason: string;
}
export interface Download {
  id: string;
  filename: string;
  size: number;
  remaining: number;
  expiresAt: string;
}
/** One order with everything the customer can do with it. */
export interface OrderDetails extends Order {
  returns: Return[];
  downloads: Download[];
}
/** What a guest sees through the link in the order email. */
export type TrackedOrder = Omit<OrderDetails, "customerId" | "paymentId" | "metadata">;
