import { CommerceError, createHttp, type HttpOptions } from "./http.js";
import type {
  Address,
  Cart,
  Category,
  Checkout,
  CheckoutInput,
  Customer,
  Destination,
  Order,
  Page,
  Payment,
  Product,
  ProductQuery,
  Quote,
  QuoteInput,
  SavedAddress,
  ShippingOption,
  StoreInfo,
} from "./types.js";

export { formatMoney, minorDigits } from "./money.js";
export * from "./types.js";
export { CommerceError };

export interface KeyValueStorage {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}
export interface CommerceConfig extends Omit<HttpOptions, "apiKey"> {
  publicKey: string;
  /** Where cart, checkout and session tokens are kept. Defaults to localStorage, else memory. */
  storage?: KeyValueStorage;
}

export function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}
function defaultStorage(): KeyValueStorage {
  // Outside a browser the storage must never be shared: on a server it would mix up visitors.
  if (typeof window === "undefined") return memoryStorage();
  try {
    const ls = window.localStorage;
    ls.setItem("xevnox:probe", "1");
    ls.removeItem("xevnox:probe");
    return ls;
  } catch {
    return memoryStorage();
  }
}

export function createCommerce(config: CommerceConfig) {
  if (!config.publicKey?.startsWith("pk_"))
    throw new CommerceError("CONFIG_ERROR", "publicKey must start with pk_. Never put a secret key in a storefront.", 0);
  const http = createHttp({ ...config, apiKey: config.publicKey });
  const storage = config.storage ?? defaultStorage();
  const key = (name: string) => `xevnox:${config.publicKey.slice(3, 11)}:${name}`;
  const load = <T>(name: string): T | null => {
    try {
      return JSON.parse(storage.getItem(key(name)) ?? "null");
    } catch {
      return null;
    }
  };
  const save = (name: string, v: unknown) => storage.setItem(key(name), JSON.stringify(v));
  const forget = (name: string) => storage.removeItem(key(name));
  const id = encodeURIComponent;

  /** A signed-in customer's cart needs no token: the session proves ownership. */
  type Ref = { id: string; token: string | null };
  const session = (): Record<string, string> => {
    const t = load<string>("session");
    return t ? { "x-customer-token": t } : {};
  };
  const cartHeaders = (ref: Ref) => ({ ...(ref.token && { "x-cart-token": ref.token }), ...session() });
  /** Drops a session the server no longer accepts, so the shop keeps working as a guest. */
  const withSession = async <T>(run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (e) {
      if (!(e instanceof CommerceError && e.code === "UNAUTHORIZED") || !load("session")) throw e;
      forget("session");
      return run();
    }
  };
  let creating: Promise<Ref> | undefined;
  const newCart = async (): Promise<Ref> => {
    const r = await withSession(() => http<{ token: string | null; cart: Cart }>("/v1/carts", { method: "POST", headers: session() }));
    const ref = { id: r.cart.id, token: r.token };
    save("cart", ref);
    return ref;
  };
  const cartRef = () => {
    const existing = load<Ref>("cart");
    if (existing) return Promise.resolve(existing);
    // Two parallel add() calls must share one cart.
    creating ??= newCart().finally(() => {
      creating = undefined;
    });
    return creating;
  };
  const cartCall = async <T = Cart>(suffix: string, method = "GET", body?: unknown): Promise<T> => {
    const run = () =>
      withSession(async () => {
        const ref = await cartRef();
        return http<T>(`/v1/carts/${ref.id}${suffix}`, { method, body, headers: cartHeaders(ref) });
      });
    try {
      return await run();
    } catch (e) {
      // Expired or already ordered: start a fresh cart, except for item-specific operations.
      if (!(e instanceof CommerceError && e.code === "CART_NOT_FOUND") || suffix.startsWith("/items/")) throw e;
      forget("cart");
      return run();
    }
  };
  const checkoutRef = (checkoutId: string) => {
    const ref = load<{ id: string; token: string }>("checkout");
    if (!ref || ref.id !== checkoutId) throw new CommerceError("CHECKOUT_NOT_FOUND", "This browser does not hold that checkout", 404);
    return { "x-checkout-token": ref.token };
  };
  /** An ordered cart no longer exists on the server, so stop asking for it. A newer cart is left alone. */
  const settled = (c: Checkout) => {
    const cartId = load<{ id: string; cartId?: string }>("checkout")?.cartId;
    if (c.status === "completed" && cartId && load<Ref>("cart")?.id === cartId) forget("cart");
    return c;
  };
  const cancelCheckout = async (checkoutId: string) =>
    http<Checkout>(`/v1/checkouts/${id(checkoutId)}/cancel`, { method: "POST", headers: checkoutRef(checkoutId) });

  const signIn = async (path: string, body: unknown) => {
    const r = await http<{ customer: Customer; token: string }>(path, { method: "POST", body });
    const guest = load<Ref>("cart");
    save("session", r.token);
    try {
      const merged = await http<{ cart: Cart | null }>("/v1/carts/merge", {
        method: "POST",
        body: guest?.token ? { cartId: guest.id } : {},
        headers: { ...session(), ...(guest?.token && { "x-cart-token": guest.token }) },
      });
      if (merged.cart) save("cart", { id: merged.cart.id, token: null });
      else forget("cart");
    } catch (e) {
      // The sign-in itself worked. The guest cart stays usable through its own token.
      if (!(e instanceof CommerceError)) throw e;
    }
    return r.customer;
  };
  const signOutLocally = () => {
    for (const name of ["session", "cart", "checkout"]) forget(name);
  };
  const me = "/v1/customers/me";

  return {
    store: { get: () => http<StoreInfo>("/v1/store") },
    products: {
      list: (query: ProductQuery = {}, signal?: AbortSignal) => http<Page<Product>>("/v1/products", { query, signal }),
      get: (idOrSlug: string, signal?: AbortSignal) => http<Product>(`/v1/products/${id(idOrSlug)}`, { signal }),
    },
    categories: { list: (signal?: AbortSignal) => http<Category[]>("/v1/categories", { signal }) },
    cart: {
      get: () => cartCall(""),
      /** The id is a product id (single-variant products) or a variant id. */
      add: (productOrVariantId: string, quantity = 1) =>
        cartCall("/items", "POST", { [productOrVariantId.startsWith("var_") ? "variantId" : "productId"]: productOrVariantId, quantity }),
      update: (itemId: string, input: { quantity: number }) => cartCall(`/items/${id(itemId)}`, "PATCH", input),
      remove: (itemId: string) => cartCall(`/items/${id(itemId)}`, "DELETE"),
      clear: () => cartCall("/items", "DELETE"),
      /** Full totals including discount, shipping and tax. Nothing is reserved. Throws INVALID_COUPON for a bad code. */
      quote: (input: QuoteInput = {}) => cartCall<Quote>("/quote", "POST", input),
      /** Shipping methods for this cart's weight and destination, including rates from shipping plugins. */
      shippingOptions: (to: Destination) => cartCall<ShippingOption[]>("/shipping", "POST", to),
    },
    shipping: { list: (country: string) => http<ShippingOption[]>("/v1/shipping", { query: { country } }) },
    checkout: {
      /** Reserves stock for 30 minutes. An unfinished checkout from this browser is cancelled first. */
      async create(input: CheckoutInput) {
        const open = load<{ id: string }>("checkout");
        if (open) {
          const old = await http<Checkout>(`/v1/checkouts/${id(open.id)}`, { headers: checkoutRef(open.id) }).catch(() => null);
          if (old && (old.status === "pending" || old.status === "awaiting_payment")) await cancelCheckout(open.id);
        }
        const cart = await cartRef();
        const r = await http<{ token: string; checkout: Checkout }>("/v1/checkouts", {
          method: "POST",
          body: { cartId: cart.id, ...input },
          headers: cartHeaders(cart),
        });
        save("checkout", { id: r.checkout.id, token: r.token, cartId: cart.id });
        return r.checkout;
      },
      get: async (checkoutId: string) =>
        settled(await http<Checkout>(`/v1/checkouts/${id(checkoutId)}`, { headers: checkoutRef(checkoutId) })),
      cancel: cancelCheckout,
      /** The last checkout made in this browser, for example after returning from a payment page. Null when there is none. */
      async current(): Promise<Checkout | null> {
        const ref = load<{ id: string }>("checkout");
        if (!ref) return null;
        try {
          return settled(await http<Checkout>(`/v1/checkouts/${id(ref.id)}`, { headers: checkoutRef(ref.id) }));
        } catch (e) {
          if (!(e instanceof CommerceError && e.code === "CHECKOUT_NOT_FOUND")) throw e;
          forget("checkout");
          return null;
        }
      },
    },
    payments: {
      create: async (input: { checkoutId: string; provider: string }) =>
        http<Payment>(`/v1/checkouts/${id(input.checkoutId)}/payment`, {
          method: "POST",
          body: { provider: input.provider },
          headers: checkoutRef(input.checkoutId),
        }),
      /** Asks the server to verify with the provider. Call after the provider's UI returns. */
      verify: async (checkoutId: string) =>
        settled(await http<Checkout>(`/v1/checkouts/${id(checkoutId)}/sync`, { method: "POST", headers: checkoutRef(checkoutId) })),
      /** Development only: available when the server runs with mock payments. */
      mockComplete: async (checkoutId: string, outcome: "succeeded" | "failed" = "succeeded") =>
        http<{ ok: true }>(`/v1/checkouts/${id(checkoutId)}/mock-pay`, {
          method: "POST",
          body: { outcome },
          headers: checkoutRef(checkoutId),
        }),
    },
    auth: {
      /** Registers or signs in, and moves the guest cart into the customer's cart. */
      register: (input: { email: string; password: string; name: string }) => signIn("/v1/auth/register", input),
      login: (input: { email: string; password: string }) => signIn("/v1/auth/login", input),
      /** True when this browser holds a session. The server may still reject it if it has expired. */
      isSignedIn: () => load("session") !== null,
      requestPasswordReset: (email: string) => http<{ ok: true }>("/v1/auth/password-reset", { method: "POST", body: { email } }),
      resetPassword: (input: { token: string; password: string }) =>
        http<{ ok: true }>("/v1/auth/password-reset/confirm", { method: "POST", body: input }),
      verifyEmail: (token: string) => http<{ ok: true }>("/v1/auth/verify-email", { method: "POST", body: { token } }),
      async logout() {
        try {
          await http("/v1/auth/logout", { method: "POST", headers: session() });
        } finally {
          signOutLocally();
        }
      },
    },
    customers: {
      me: (signal?: AbortSignal) => http<Customer>(me, { headers: session(), signal }),
      /** Changing the password needs currentPassword and signs out other devices. */
      update: (input: { name?: string; currentPassword?: string; newPassword?: string }) =>
        http<Customer>(me, { method: "PATCH", body: input, headers: session() }),
      async deleteAccount(password: string) {
        const r = await http<{ ok: true }>(`${me}/delete`, { method: "POST", body: { password }, headers: session() });
        signOutLocally();
        return r;
      },
      addresses: {
        list: () => http<SavedAddress[]>(`${me}/addresses`, { headers: session() }),
        create: (input: { address: Address; isDefault?: boolean }) =>
          http<SavedAddress>(`${me}/addresses`, { method: "POST", body: input, headers: session() }),
        update: (addressId: string, input: { address: Address; isDefault?: boolean }) =>
          http<SavedAddress>(`${me}/addresses/${id(addressId)}`, { method: "PUT", body: input, headers: session() }),
        remove: (addressId: string) => http<{ ok: true }>(`${me}/addresses/${id(addressId)}`, { method: "DELETE", headers: session() }),
      },
    },
    orders: {
      getMyOrders: (page: { limit?: number; offset?: number } = {}, signal?: AbortSignal) =>
        http<Order[]>("/v1/orders/mine", { query: page, headers: session(), signal }),
      get: (orderId: string, signal?: AbortSignal) => http<Order>(`/v1/orders/mine/${id(orderId)}`, { headers: session(), signal }),
    },
  };
}
export type Commerce = ReturnType<typeof createCommerce>;
