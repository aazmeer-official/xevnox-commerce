import { CommerceError, createHttp, type HttpOptions, randomKey } from "./http.js";
import type {
  Address,
  Cart,
  Category,
  Checkout,
  CheckoutInput,
  CheckoutPatch,
  Collection,
  Customer,
  Destination,
  GiftCard,
  GiftCardEntry,
  Order,
  OrderDetails,
  OwnReview,
  Page,
  Payment,
  PaymentAction,
  Product,
  ProductQuery,
  ProductReviews,
  Quote,
  QuoteInput,
  Return,
  ReturnInput,
  SavedAddress,
  ShippingOption,
  StoreInfo,
  TrackedOrder,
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

/** TypeScript lets a whole address pass where only a destination is asked for. The server would refuse the other fields. */
const DESTINATION = ["country", "region", "city", "postalCode"] as const;
const QUOTE = [...DESTINATION, "couponCode", "shippingMethodId", "email", "giftCards", "giftCardIds"] as const;
const pick = <T extends object>(from: T, keys: readonly (keyof T)[]) =>
  Object.fromEntries(keys.filter((k) => from[k] !== undefined).map((k) => [k, from[k]]));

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
  let submitting: { input: string; result: Promise<Checkout> } | undefined;
  const submit = async (input: CheckoutInput): Promise<Checkout> => {
    const cart = await cartRef();
    const r = await http<{ token: string; checkout: Checkout }>("/v1/checkouts", {
      method: "POST",
      body: { ...input, cartId: cart.id, replaceOpen: true },
      headers: { ...cartHeaders(cart), "idempotency-key": randomKey() },
      repeatable: true,
    });
    save("checkout", { id: r.checkout.id, token: r.token, cartId: cart.id });
    return r.checkout;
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

  const giftCardBalance = (code: string) => http<GiftCard>("/v1/gift-cards/balance", { method: "POST", body: { code } });

  return {
    store: {
      /** Name, currency, payment methods with the fields each one asks for, and how long goods may be returned. */
      get: () => http<StoreInfo>("/v1/store"),
    },
    products: {
      /** Active products with search, filters, sorting and pages. Without `sort` the newest come first. */
      list: (query: ProductQuery = {}, signal?: AbortSignal) => http<Page<Product>>("/v1/products", { query, signal }),
      /** One active product by its id or slug. Throws PRODUCT_NOT_FOUND for drafts too. */
      get: (idOrSlug: string, signal?: AbortSignal) => http<Product>(`/v1/products/${id(idOrSlug)}`, { signal }),
      /** Products that share collections, the category or tags with this one. */
      related: (idOrSlug: string, limit = 4, signal?: AbortSignal) =>
        http<Product[]>(`/v1/products/${id(idOrSlug)}/related`, { query: { limit }, signal }),
      /** Approved reviews with the average rating. */
      reviews: (idOrSlug: string, page: { limit?: number; offset?: number } = {}, signal?: AbortSignal) =>
        http<ProductReviews>(`/v1/products/${id(idOrSlug)}/reviews`, { query: page, signal }),
      /** For signed-in customers who received the product. Writing again replaces the earlier review. */
      review: (idOrSlug: string, input: { rating: number; title?: string; body?: string }) =>
        http<OwnReview>(`/v1/products/${id(idOrSlug)}/review`, { method: "PUT", body: input, headers: session() }),
      /** Takes back the customer's own review. */
      removeReview: (idOrSlug: string) =>
        http<{ ok: true }>(`/v1/products/${id(idOrSlug)}/review`, { method: "DELETE", headers: session() }),
    },
    categories: {
      /** All categories that have something to show. `parentId` makes them a tree. */
      list: (signal?: AbortSignal) => http<Category[]>("/v1/categories", { signal }),
    },
    collections: {
      /** Collections that staff put together by hand, in their order. */
      list: (signal?: AbortSignal) => http<Collection[]>("/v1/collections", { signal }),
      /** One collection. Its products come from `products.list({ collection: slug })`. */
      get: (idOrSlug: string, signal?: AbortSignal) => http<Omit<Collection, "products">>(`/v1/collections/${id(idOrSlug)}`, { signal }),
    },
    giftCards: {
      /** Throws GIFT_CARD_INVALID for a code that cannot be used. Wrong codes are limited per visitor. */
      balance: giftCardBalance,
      /**
       * For the checkout: the card if it can pay for something now. Otherwise it fails with GIFT_CARD_EXPIRED, GIFT_CARD_EMPTY or GIFT_CARD_INVALID.
       * Money held by a checkout that is still open counts, because that may be the customer's own.
       */
      async check(code: string): Promise<GiftCard> {
        const card = await giftCardBalance(code);
        if (card.status === "expired") throw new CommerceError("GIFT_CARD_EXPIRED", "This gift card has expired", 0);
        if (card.balance + card.held === 0)
          throw new CommerceError("GIFT_CARD_EMPTY", `The gift card ending in ${card.hint} has no balance left`, 0);
        return card;
      },
    },
    cart: {
      /** The cart of this browser or this signed-in customer, with current prices. Creates an empty one when there is none. */
      get: () => cartCall(""),
      /**
       * The id is a product id (single-variant products) or a variant id. metadata keeps details of this line, such as an engraving.
       * For gift cards it may hold recipientEmail, recipientName and message.
       */
      add: (productOrVariantId: string, quantity = 1, metadata?: Record<string, string>) =>
        cartCall("/items", "POST", {
          [productOrVariantId.startsWith("var_") ? "variantId" : "productId"]: productOrVariantId,
          quantity,
          metadata,
        }),
      /** Sets the quantity of one line. Use the id of the line, not of the product. */
      update: (itemId: string, input: { quantity: number }) => cartCall(`/items/${id(itemId)}`, "PATCH", input),
      /** Removes one line. */
      remove: (itemId: string) => cartCall(`/items/${id(itemId)}`, "DELETE"),
      /** Empties the cart. */
      clear: () => cartCall("/items", "DELETE"),
      /** Full totals including discount, shipping, tax and gift cards. Nothing is reserved. Throws INVALID_COUPON or GIFT_CARD_INVALID for a bad code. */
      quote: (input: QuoteInput = {}) => cartCall<Quote>("/quote", "POST", pick(input, QUOTE)),
      /** Shipping methods for this cart's weight and destination, including rates from shipping plugins. */
      shippingOptions: (to: Destination) => cartCall<ShippingOption[]>("/shipping", "POST", pick(to, DESTINATION)),
    },
    shipping: {
      /** Shipping methods for a country, without a cart. For this cart's weight and address use `cart.shippingOptions`. */
      list: (country: string) => http<ShippingOption[]>("/v1/shipping", { query: { country } }),
    },
    checkout: {
      /**
       * Reserves stock and gift card amounts for 30 minutes. An unfinished checkout of the same cart is cancelled first, also one from another device.
       * Calling it twice at once, for example by a double click, creates one checkout.
       */
      create(input: CheckoutInput): Promise<Checkout> {
        const same = JSON.stringify(input);
        if (submitting?.input === same) return submitting.result;
        const result = submit(input).finally(() => {
          if (submitting?.result === result) submitting = undefined;
        });
        submitting = { input: same, result };
        return result;
      },
      /** Changes an open checkout until a payment is started. Prices, stock and gift cards are worked out again. */
      update: async (checkoutId: string, patch: CheckoutPatch) => {
        const cart = load<Ref>("cart");
        return http<Checkout>(`/v1/checkouts/${id(checkoutId)}`, {
          method: "PATCH",
          body: patch,
          headers: { ...checkoutRef(checkoutId), ...(cart ? cartHeaders(cart) : session()) },
        });
      },
      /** A checkout that was made in this browser, as the server sees it now. It changes nothing. */
      get: async (checkoutId: string) =>
        settled(await http<Checkout>(`/v1/checkouts/${id(checkoutId)}`, { headers: checkoutRef(checkoutId) })),
      /** Ends an open checkout and gives its stock and gift card money back. */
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
      /**
       * Starts the payment of whatever gift cards did not cover. details holds the fields the method asks for (see store.get().paymentMethods).
       * Calling it again with the same provider continues the same payment.
       */
      create: async (input: { checkoutId: string; provider: string; details?: Record<string, string> }) =>
        http<Payment>(`/v1/checkouts/${id(input.checkoutId)}/payment`, {
          method: "POST",
          body: { provider: input.provider, details: input.details },
          headers: checkoutRef(input.checkoutId),
        }),
      /** In a browser: opens the provider's page for actions of type "redirect" and "form". Returns false for anything you have to show yourself. */
      follow: (action: PaymentAction | null): boolean => {
        if (!action || action.type === "instructions") return false;
        if (action.type === "redirect") {
          window.location.assign(action.url);
          return true;
        }
        const form = document.createElement("form");
        form.method = "POST";
        form.action = action.url;
        for (const [name, value] of Object.entries(action.fields)) {
          const input = document.createElement("input");
          input.type = "hidden";
          input.name = name;
          input.value = value;
          form.append(input);
        }
        document.body.append(form);
        form.submit();
        return true;
      },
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
      /** Creates an account, signs in, and moves the guest cart into the customer's cart. */
      register: (input: { email: string; password: string; name: string }) => signIn("/v1/auth/register", input),
      /** Signs in, and moves the guest cart into the customer's cart. */
      login: (input: { email: string; password: string }) => signIn("/v1/auth/login", input),
      /** True when this browser holds a session. The server may still reject it if it has expired. */
      isSignedIn: () => load("session") !== null,
      /** Sends a link by email. The answer is the same whether the account exists or not. */
      requestPasswordReset: (email: string) => http<{ ok: true }>("/v1/auth/password-reset", { method: "POST", body: { email } }),
      /** Sets a new password with the token from the email: {storefrontUrl}/reset-password?token=... */
      resetPassword: (input: { token: string; password: string }) =>
        http<{ ok: true }>("/v1/auth/password-reset/confirm", { method: "POST", body: input }),
      /** Confirms the address with the token from the email: {storefrontUrl}/verify-email?token=... Call it after a click, not when the page loads. */
      verifyEmail: (token: string) => http<{ ok: true }>("/v1/auth/verify-email", { method: "POST", body: { token } }),
      /** Sends the email that confirms the address once more. */
      resendVerification: () => http<{ ok: true }>("/v1/auth/verify-email/resend", { method: "POST", headers: session() }),
      /** Ends this session. The browser forgets session, cart and checkout even when the server cannot be reached. */
      async logout() {
        try {
          await http("/v1/auth/logout", { method: "POST", headers: session() });
        } finally {
          signOutLocally();
        }
      },
      /** Ends every session of this customer, also on other devices. */
      async logoutEverywhere() {
        await http("/v1/auth/logout-everywhere", { method: "POST", headers: session() });
        signOutLocally();
      },
    },
    customers: {
      /** The signed-in customer. Throws UNAUTHORIZED when nobody is signed in. */
      me: (signal?: AbortSignal) => http<Customer>(me, { headers: session(), signal }),
      /** Changing the password needs currentPassword and signs out other devices. */
      update: (input: { name?: string; currentPassword?: string; newPassword?: string }) =>
        http<Customer>(me, { method: "PATCH", body: input, headers: session() }),
      /** Deletes the account for good and signs out. Refused while an order is still open. */
      async deleteAccount(password: string) {
        const r = await http<{ ok: true }>(`${me}/delete`, { method: "POST", body: { password }, headers: session() });
        signOutLocally();
        return r;
      },
      addresses: {
        /** Saved addresses of the customer. */
        list: () => http<SavedAddress[]>(`${me}/addresses`, { headers: session() }),
        /** Saves an address. */
        create: (input: { address: Address; isDefault?: boolean }) =>
          http<SavedAddress>(`${me}/addresses`, { method: "POST", body: input, headers: session() }),
        /** Replaces a saved address. Past orders keep the address they were sent to. */
        update: (addressId: string, input: { address: Address; isDefault?: boolean }) =>
          http<SavedAddress>(`${me}/addresses/${id(addressId)}`, { method: "PUT", body: input, headers: session() }),
        /** Removes a saved address. */
        remove: (addressId: string) => http<{ ok: true }>(`${me}/addresses/${id(addressId)}`, { method: "DELETE", headers: session() }),
      },
      giftCards: {
        /** Gift cards saved in the account, with their balance and the last four characters of the code. */
        list: () => http<GiftCard[]>(`${me}/gift-cards`, { headers: session() }),
        /** Saves a card to the account, so its code is not needed again. */
        add: (code: string) => http<GiftCard>(`${me}/gift-cards`, { method: "POST", body: { code }, headers: session() }),
        /** One saved card with everything that was paid with it. */
        get: (giftCardId: string) =>
          http<GiftCard & { entries: GiftCardEntry[] }>(`${me}/gift-cards/${id(giftCardId)}`, { headers: session() }),
      },
      /** Everything this customer wrote, also reviews that are not approved yet. */
      reviews: () => http<OwnReview[]>(`${me}/reviews`, { headers: session() }),
      /** Everything the store holds about this customer. */
      exportData: () => http<Record<string, unknown>>(`${me}/export`, { headers: session() }),
    },
    orders: {
      /** Orders of the signed-in customer, newest first. */
      getMyOrders: (page: { limit?: number; offset?: number } = {}, signal?: AbortSignal) =>
        http<Order[]>("/v1/orders/mine", { query: page, headers: session(), signal }),
      /** One order with its shipment, returns and downloads. */
      get: (orderId: string, signal?: AbortSignal) => http<OrderDetails>(`/v1/orders/mine/${id(orderId)}`, { headers: session(), signal }),
      /** A printable page as HTML text. Show it in a new window or an iframe. */
      invoice: (orderId: string) => http<string>(`/v1/orders/mine/${id(orderId)}/invoice`, { headers: session(), as: "text" }),
      /** Counts as one of the allowed downloads. */
      download: (orderId: string, fileId: string) =>
        http<Blob>(`/v1/orders/mine/${id(orderId)}/downloads/${id(fileId)}`, { headers: session(), as: "blob" }),
      /** Asks to send items back. Staff decide about it. */
      requestReturn: (orderId: string, input: ReturnInput) =>
        http<Return>(`/v1/orders/mine/${id(orderId)}/returns`, { method: "POST", body: input, headers: session() }),
      /** Withdraws a return that nobody has received yet. */
      cancelReturn: (orderId: string, returnId: string) =>
        http<Return>(`/v1/orders/mine/${id(orderId)}/returns/${id(returnId)}/cancel`, { method: "POST", headers: session() }),
    },
    /** The same without an account. The token is in the link of every order email: {storefrontUrl}/track?token=... */
    guestOrders: {
      /** The order that belongs to the token. */
      get: (token: string, signal?: AbortSignal) => http<TrackedOrder>("/v1/orders/track", { headers: { "x-order-token": token }, signal }),
      /** A printable page as HTML text. */
      invoice: (token: string) => http<string>("/v1/orders/track/invoice", { headers: { "x-order-token": token }, as: "text" }),
      /** A file that was bought. Counts as one of the allowed downloads. */
      download: (token: string, fileId: string) =>
        http<Blob>(`/v1/orders/track/downloads/${id(fileId)}`, { headers: { "x-order-token": token }, as: "blob" }),
      /** Asks to send items back. Staff decide about it. */
      requestReturn: (token: string, input: ReturnInput) =>
        http<Return>("/v1/orders/track/returns", { method: "POST", body: input, headers: { "x-order-token": token } }),
    },
  };
}
export type Commerce = ReturnType<typeof createCommerce>;
