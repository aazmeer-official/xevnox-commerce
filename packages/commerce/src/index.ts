import { CommerceError, createHttp, type HttpOptions } from "./http.js";
import type { Address, Cart, Checkout, Customer, Order, Page, Payment, Product, ProductQuery } from "./types.js";

export * from "./types.js";
export { CommerceError };

export interface KeyValueStorage { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
export interface CommerceConfig extends Omit<HttpOptions, "apiKey"> {
  publicKey: string;
  /** Where cart, checkout and session tokens are kept. Defaults to localStorage, else memory. */
  storage?: KeyValueStorage;
}

function defaultStorage(): KeyValueStorage {
  try {
    const ls = (globalThis as any).localStorage as KeyValueStorage;
    ls.setItem("xevnox:probe", "1"); ls.removeItem("xevnox:probe");
    return ls;
  } catch {
    const map = new Map<string, string>();
    return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
  }
}

export function createCommerce(config: CommerceConfig) {
  if (!config.publicKey?.startsWith("pk_")) throw new CommerceError("CONFIG_ERROR", "publicKey must start with pk_. Never put a secret key in a storefront.", 0);
  const http = createHttp({ ...config, apiKey: config.publicKey });
  const storage = config.storage ?? defaultStorage();
  const key = (name: string) => `xevnox:${config.publicKey.slice(3, 11)}:${name}`;
  const load = <T>(name: string): T | null => JSON.parse(storage.getItem(key(name)) ?? "null");
  const save = (name: string, v: unknown) => storage.setItem(key(name), JSON.stringify(v));
  const forget = (name: string) => storage.removeItem(key(name));

  type Ref = { id: string; token: string };
  const session = (): Record<string, string> => {
    const t = load<string>("session");
    return t ? { "x-customer-token": t } : {};
  };
  let creating: Promise<Ref> | undefined;
  const newCart = async (): Promise<Ref> => {
    const r = await http<{ token: string; cart: Cart }>("/v1/carts", { method: "POST", headers: session() });
    const ref = { id: r.cart.id, token: r.token };
    save("cart", ref);
    return ref;
  };
  const cartRef = () => {
    const existing = load<Ref>("cart");
    if (existing) return Promise.resolve(existing);
    // Two parallel add() calls must share one cart.
    return (creating ??= newCart().finally(() => (creating = undefined)));
  };
  const cartCall = async (suffix: string, method = "GET", body?: unknown): Promise<Cart> => {
    const run = async () => {
      const ref = await cartRef();
      return http<Cart>(`/v1/carts/${ref.id}${suffix}`, { method, body, headers: { "x-cart-token": ref.token } });
    };
    try { return await run(); }
    catch (e) {
      // Expired or already ordered: start a fresh cart, except for item-specific operations.
      if (!(e instanceof CommerceError && e.code === "CART_NOT_FOUND") || suffix.startsWith("/items/")) throw e;
      forget("cart");
      return run();
    }
  };
  const checkoutRef = (id: string) => {
    const ref = load<Ref>("checkout");
    if (!ref || ref.id !== id) throw new CommerceError("CHECKOUT_NOT_FOUND", "This browser does not hold that checkout", 404);
    return { "x-checkout-token": ref.token };
  };
  const signIn = async (path: string, body: unknown) => {
    const r = await http<{ customer: Customer; token: string }>(path, { method: "POST", body });
    save("session", r.token);
    return r.customer;
  };

  return {
    products: {
      list: (query: ProductQuery = {}, signal?: AbortSignal) => http<Page<Product>>("/v1/products", { query, signal }),
      get: (idOrSlug: string, signal?: AbortSignal) => http<Product>(`/v1/products/${encodeURIComponent(idOrSlug)}`, { signal }),
    },
    categories: { list: () => http<string[]>("/v1/categories") },
    cart: {
      get: () => cartCall(""),
      /** id is a product id (single-variant products) or a variant id. */
      add: (id: string, quantity = 1) => cartCall("/items", "POST", { [id.startsWith("var_") ? "variantId" : "productId"]: id, quantity }),
      update: (itemId: string, input: { quantity: number }) => cartCall(`/items/${encodeURIComponent(itemId)}`, "PATCH", input),
      remove: (itemId: string) => cartCall(`/items/${encodeURIComponent(itemId)}`, "DELETE"),
      clear: () => cartCall("/items", "DELETE"),
    },
    shipping: { list: (country: string) => http<{ id: string; name: string; price: number; freeOver: number | null }[]>("/v1/shipping", { query: { country } }) },
    checkout: {
      async create(input: { email: string; shippingAddress: Address; billingAddress?: Address; shippingMethodId: string; couponCode?: string }) {
        const cart = await cartRef();
        const r = await http<{ token: string; checkout: Checkout }>("/v1/checkouts", { method: "POST", body: { cartId: cart.id, ...input },
          headers: { "x-cart-token": cart.token, ...session() } });
        save("checkout", { id: r.checkout.id, token: r.token });
        return r.checkout;
      },
      get: async (id: string) => http<Checkout>(`/v1/checkouts/${encodeURIComponent(id)}`, { headers: checkoutRef(id) }),
      cancel: async (id: string) => http<Checkout>(`/v1/checkouts/${encodeURIComponent(id)}/cancel`, { method: "POST", headers: checkoutRef(id) }),
    },
    payments: {
      create: async (input: { checkoutId: string; provider: string }) =>
        http<Payment>(`/v1/checkouts/${encodeURIComponent(input.checkoutId)}/payment`, { method: "POST", body: { provider: input.provider }, headers: checkoutRef(input.checkoutId) }),
      /** Asks the server to verify with the provider. Call after the provider's UI returns. */
      verify: async (checkoutId: string) =>
        http<Checkout>(`/v1/checkouts/${encodeURIComponent(checkoutId)}/sync`, { method: "POST", headers: checkoutRef(checkoutId) }),
      /** Development only: available when the server runs with mock payments. */
      mockComplete: async (checkoutId: string, outcome: "succeeded" | "failed" = "succeeded") =>
        http<{ ok: true }>(`/v1/checkouts/${encodeURIComponent(checkoutId)}/mock-pay`, { method: "POST", body: { outcome }, headers: checkoutRef(checkoutId) }),
    },
    auth: {
      register: (input: { email: string; password: string; name: string }) => signIn("/v1/auth/register", input),
      login: (input: { email: string; password: string }) => signIn("/v1/auth/login", input),
      requestPasswordReset: (email: string) => http<{ ok: true }>("/v1/auth/password-reset", { method: "POST", body: { email } }),
      resetPassword: (input: { token: string; password: string }) => http<{ ok: true }>("/v1/auth/password-reset/confirm", { method: "POST", body: input }),
      verifyEmail: (token: string) => http<{ ok: true }>("/v1/auth/verify-email", { method: "POST", body: { token } }),
      async logout() {
        try { await http("/v1/auth/logout", { method: "POST", headers: session() }); }
        finally { forget("session"); forget("cart"); forget("checkout"); }
      },
    },
    customers: { me: () => http<Customer>("/v1/customers/me", { headers: session() }) },
    orders: {
      getMyOrders: (page: { limit?: number; offset?: number } = {}) => http<Order[]>("/v1/orders/mine", { query: page, headers: session() }),
      get: (id: string) => http<Order>(`/v1/orders/mine/${encodeURIComponent(id)}`, { headers: session() }),
    },
  };
}
export type Commerce = ReturnType<typeof createCommerce>;
