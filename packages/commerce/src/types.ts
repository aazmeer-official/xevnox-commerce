export interface Variant { id: string; sku: string; title: string; options: Record<string, string>; price: number; available: number }
export interface Product { id: string; title: string; slug: string; description: string; category: string | null; images: string[]; status: "draft" | "active" | "archived"; variants: Variant[] }
export interface Page<T> { items: T[]; total: number; limit: number; offset: number }
export interface ProductQuery { category?: string; search?: string; sort?: "newest" | "title" | "price_asc" | "price_desc"; limit?: number; offset?: number }
export interface CartItem { id: string; variantId: string; sku: string; title: string; unitPrice: number; quantity: number; available: number }
export interface Cart { id: string; currency: string; items: CartItem[]; subtotal: number }
export interface Address { name: string; line1: string; line2?: string; city: string; region?: string; postalCode: string; country: string }
export interface Checkout {
  id: string; status: "pending" | "awaiting_payment" | "completed" | "expired" | "cancelled"; email: string; currency: string;
  subtotal: number; discount: number; shipping: number; tax: number; total: number; expiresAt: string;
  order: { id: string; number: number } | null;
}
export interface Payment { id: string; provider: string; providerRef: string; clientSecret: string; status: string }
export interface Customer { id: string; email: string; name: string }
export interface Order {
  id: string; number: number; email: string; currency: string; subtotal: number; discount: number; shipping: number; tax: number; total: number;
  status: "confirmed" | "processing" | "cancelled"; paymentStatus: "paid" | "partially_refunded" | "refunded";
  fulfillmentStatus: "unfulfilled" | "shipped" | "delivered"; trackingNumber: string | null; paymentId: string;
  shippingAddress: Address; createdAt: string; items: { variantId: string; title: string; sku: string; unitPrice: number; quantity: number }[];
}
