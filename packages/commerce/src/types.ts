export interface Variant {
  id: string;
  sku: string;
  title: string;
  options: Record<string, string>;
  /** Integer minor units, for example cents. Format with formatMoney(). */
  price: number;
  compareAtPrice: number | null;
  weightGrams: number;
  available: number;
}
export interface Product {
  id: string;
  title: string;
  slug: string;
  description: string;
  category: string | null;
  tags: string[];
  attributes: Record<string, string>;
  images: string[];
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
  category?: string;
  tag?: string;
  search?: string;
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  sort?: "newest" | "title" | "price_asc" | "price_desc";
  limit?: number;
  offset?: number;
}
export interface Category {
  name: string;
  products: number;
}
export interface StoreInfo {
  name: string;
  currency: string;
  taxInclusive: boolean;
  paymentProviders: string[];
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
  unitPrice: number;
  quantity: number;
  available: number;
  /** False when the item was archived or there is less stock than the quantity in the cart. */
  purchasable: boolean;
}
export interface Cart {
  id: string;
  currency: string;
  items: CartItem[];
  subtotal: number;
}
export interface Address {
  name: string;
  line1: string;
  line2?: string;
  city: string;
  region?: string;
  postalCode: string;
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
export interface QuoteInput extends Partial<Destination> {
  couponCode?: string;
  shippingMethodId?: string;
  email?: string;
}
export interface Quote {
  currency: string;
  subtotal: number;
  discount: number;
  shipping: number;
  tax: number;
  total: number;
  taxInclusive: boolean;
  discountLabel: string | null;
  /** False when an automatic promotion was better than the entered coupon. Discounts never stack. */
  couponApplied: boolean;
}
export interface Checkout {
  id: string;
  status: "pending" | "awaiting_payment" | "completed" | "expired" | "cancelled";
  email: string;
  currency: string;
  lines: { variantId: string; sku: string; title: string; unitPrice: number; quantity: number }[];
  subtotal: number;
  discount: number;
  discountLabel: string | null;
  shipping: number;
  shippingLabel: string | null;
  tax: number;
  total: number;
  shippingAddress: Address;
  expiresAt: string;
  order: { id: string; number: number } | null;
}
export interface CheckoutInput {
  email: string;
  shippingAddress: Address;
  billingAddress?: Address;
  shippingMethodId: string;
  couponCode?: string;
  /** The total you showed the customer. The server refuses with PRICE_CHANGED if the real total differs. */
  expectedTotal?: number;
}
export interface Payment {
  id: string;
  provider: string;
  providerRef: string;
  clientSecret: string;
  status: "pending" | "succeeded" | "cancelled" | "failed";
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
export interface Order {
  id: string;
  number: number;
  email: string;
  currency: string;
  subtotal: number;
  discount: number;
  discountLabel: string | null;
  shipping: number;
  shippingLabel: string | null;
  tax: number;
  total: number;
  refunded: number;
  status: "confirmed" | "processing" | "cancelling" | "cancelled";
  paymentStatus: "paid" | "partially_refunded" | "refunded";
  fulfillmentStatus: "unfulfilled" | "shipped" | "delivered";
  trackingNumber: string | null;
  shipment: Shipment | null;
  paymentId: string;
  customerId: string | null;
  shippingAddress: Address;
  billingAddress: Address;
  createdAt: string;
  items: { variantId: string; title: string; sku: string; unitPrice: number; quantity: number }[];
}
