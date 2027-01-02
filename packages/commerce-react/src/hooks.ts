"use client";
import {
  type Address,
  type Cart,
  type CartItem,
  type Category,
  type Checkout,
  type CheckoutInput,
  type CheckoutPatch,
  type Collection,
  CommerceError,
  type Customer,
  type Destination,
  type GiftCard,
  type Order,
  type OrderDetails,
  type OwnReview,
  type Page,
  type Payment,
  type Product,
  type ProductQuery,
  type ProductReviews,
  type Quote,
  type QuoteInput,
  type Return,
  type ReturnInput,
  type SavedAddress,
  type ShippingOption,
  type StoreInfo,
  type TrackedOrder,
} from "@xevnox/commerce";
import { useSyncExternalStore } from "react";
import { useContextValue } from "./provider.js";
import { type Mutation, type QueryOptions, type QueryResult, useMutation, useQuery } from "./query.js";
import type { QueryStore } from "./store.js";

/** Key order and undefined values must not create separate cache entries. */
const stable = (o: object) =>
  JSON.stringify(
    Object.entries(o)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );

/** Currency, payment methods with the fields they need, and the return window. */
export function useStore(options?: QueryOptions<StoreInfo>): QueryResult<StoreInfo> & { info: StoreInfo | undefined } {
  const { client } = useContextValue();
  const q = useQuery("store", () => client.store.get(), { staleTime: 300_000, ...options });
  return { ...q, info: q.data };
}

// ---- Catalogue ----
/** Products with search, filters and pages. Takes the same query as `commerce.products.list`. */
export function useProducts(
  query: ProductQuery = {},
  options?: QueryOptions<Page<Product>>,
): QueryResult<Page<Product>> & { products: Product[]; total: number; isEmpty: boolean } {
  const { client } = useContextValue();
  const q = useQuery(`products:${stable(query)}`, () => client.products.list(query), options);
  return { ...q, products: q.data?.items ?? [], total: q.data?.total ?? 0, isEmpty: q.data?.total === 0 };
}
/** One product by id or slug. `notFound` is true when there is none, so you can show the right page. */
export function useProduct(
  idOrSlug: string | undefined,
  options: QueryOptions<Product> = {},
): QueryResult<Product> & { product: Product | undefined; notFound: boolean } {
  const { client } = useContextValue();
  const q = useQuery(`product:${idOrSlug ?? ""}`, () => client.products.get(idOrSlug!), {
    ...options,
    enabled: !!idOrSlug && options.enabled !== false,
  });
  return { ...q, product: q.data, notFound: q.error?.code === "PRODUCT_NOT_FOUND" };
}
/** All categories. `parentId` makes them a tree. */
export function useCategories(options?: QueryOptions<Category[]>): QueryResult<Category[]> & { categories: Category[] } {
  const { client } = useContextValue();
  const q = useQuery("categories", () => client.categories.list(), { staleTime: 300_000, ...options });
  return { ...q, categories: q.data ?? [] };
}
/** Show the products of one with `useProducts({ collection: slug })`. */
export function useCollections(options?: QueryOptions<Collection[]>): QueryResult<Collection[]> & { collections: Collection[] } {
  const { client } = useContextValue();
  const q = useQuery("collections", () => client.collections.list(), { staleTime: 300_000, ...options });
  return { ...q, collections: q.data ?? [] };
}
/** Products that share collections, the category or tags with this one. */
export function useRelatedProducts(
  idOrSlug: string | undefined,
  limit = 4,
  options: QueryOptions<Product[]> = {},
): QueryResult<Product[]> & { products: Product[] } {
  const { client } = useContextValue();
  const q = useQuery(`related:${idOrSlug ?? ""}:${limit}`, () => client.products.related(idOrSlug!, limit), {
    staleTime: 300_000,
    ...options,
    enabled: !!idOrSlug && options.enabled !== false,
  });
  return { ...q, products: q.data ?? [] };
}
/** Approved reviews of a product. Customers who received it can write one. Depending on the store it appears only after staff approve it. */
export function useReviews(
  idOrSlug: string | undefined,
  page: { limit?: number; offset?: number } = {},
): QueryResult<ProductReviews> & {
  reviews: ProductReviews | undefined;
  submit: Mutation<[input: { rating: number; title?: string; body?: string }], OwnReview>;
  remove: Mutation<[], { ok: true }>;
} {
  const { client, store } = useContextValue();
  const key = `reviews:${idOrSlug ?? ""}`;
  const q = useQuery(`${key}:${stable(page)}`, () => client.products.reviews(idOrSlug!, page), { enabled: !!idOrSlug });
  const changed = <T>(result: T) => {
    for (const k of [key, "my-reviews", "products", "product"]) store.invalidate(k);
    return result;
  };
  return {
    ...q,
    reviews: q.data,
    submit: useMutation(async (input: { rating: number; title?: string; body?: string }) =>
      changed(await client.products.review(idOrSlug!, input)),
    ),
    remove: useMutation(async () => changed(await client.products.removeReview(idOrSlug!))),
  };
}

// ---- Cart ----
/** The cart, shared by all components. A change in one of them shows up everywhere. */
export function useCart(): QueryResult<Cart> & {
  cart: Cart | undefined;
  items: CartItem[];
  itemCount: number;
  subtotal: number;
  isEmpty: boolean;
  clear: Mutation<[], Cart>;
} {
  const { client, store } = useContextValue();
  const q = useQuery("cart", () => store.enqueue(() => client.cart.get()));
  const items = q.data?.items ?? [];
  return {
    ...q,
    cart: q.data,
    items,
    itemCount: items.reduce((n, i) => n + i.quantity, 0),
    subtotal: q.data?.subtotal ?? 0,
    isEmpty: !!q.data && items.length === 0,
    clear: useCartMutation(() => client.cart.clear()),
  };
}
function useCartMutation<A extends unknown[]>(run: (...args: A) => Promise<Cart>): Mutation<A, Cart> {
  const { store } = useContextValue();
  return useMutation((...args: A) =>
    store.enqueue(async () => {
      try {
        const cart = await run(...args);
        store.set("cart", cart);
        return cart;
      } catch (e) {
        // Stock or prices may have moved, so show the customer the current cart.
        if (e instanceof CommerceError && ["INSUFFICIENT_STOCK", "INVALID_PRODUCT_VARIANT", "NOT_FOUND"].includes(e.code))
          store.invalidate("cart");
        throw e;
      }
    }),
  );
}
/** `mutate(productOrVariantId, quantity, metadata)`. metadata keeps details of the line, such as an engraving or who receives a gift card. */
export const useAddToCart = (): Mutation<[productOrVariantId: string, quantity?: number, metadata?: Record<string, string>], Cart> => {
  const { client } = useContextValue();
  return useCartMutation((id: string, quantity = 1, metadata?: Record<string, string>) => client.cart.add(id, quantity, metadata));
};
/** `mutate(itemId, quantity)`. A quantity of 0 removes the item. */
export const useUpdateCartItem = (): Mutation<[itemId: string, quantity: number], Cart> => {
  const { client } = useContextValue();
  return useCartMutation((itemId: string, quantity: number) =>
    quantity <= 0 ? client.cart.remove(itemId) : client.cart.update(itemId, { quantity }),
  );
};
/** `mutate(itemId)` removes one line. */
export const useRemoveFromCart = (): Mutation<[itemId: string], Cart> => {
  const { client } = useContextValue();
  return useCartMutation((itemId: string) => client.cart.remove(itemId));
};

// ---- Coupon, shipping and totals ----
const useStored = <T>(store: QueryStore, key: string): T | undefined =>
  useSyncExternalStore(
    (l) => store.subscribe(key, l),
    () => store.get<T>(key).data,
    () => store.get<T>(key).data,
  );

/** Checks a coupon with the server and remembers it for useQuote and useCheckout. */
export function useCoupons(): { code: string | undefined; apply: Mutation<[code: string], Quote>; remove(): void } {
  const { client, store } = useContextValue();
  const code = useStored<string>(store, "coupon");
  const apply = useMutation(async (input: string) => {
    const couponCode = input.trim().toUpperCase();
    if (!couponCode) throw new CommerceError("INVALID_COUPON", "Enter a coupon code", 0);
    const quote = await client.cart.quote({ couponCode });
    store.set("coupon", couponCode);
    return quote;
  });
  return {
    code,
    apply,
    remove: () => {
      store.remove("coupon");
      apply.reset();
    },
  };
}
const cartSignature = (cart: Cart | undefined) => (cart?.items ?? []).map((i) => `${i.variantId}x${i.quantity}`).join(",");

interface AppliedCards {
  /** Codes the customer typed. They are worth money, so they are kept in memory only and never written to the browser's storage. */
  codes: string[];
  /** Cards saved in the customer's account. */
  ids: string[];
}
const NO_CARDS: AppliedCards = { codes: [], ids: [] };
/** Gift cards the customer wants to pay with. useQuote shows what each of them covers, useCheckout uses them. */
export function useGiftCards() {
  const { client, store } = useContextValue();
  const auth = useAuth();
  const applied = useStored<AppliedCards>(store, "gift-cards") ?? NO_CARDS;
  const saved = useQuery<GiftCard[]>("saved-gift-cards", () => client.customers.giftCards.list(), { enabled: auth.isSignedIn });
  const change = (next: Partial<AppliedCards>) =>
    store.set<AppliedCards>("gift-cards", { ...(store.get<AppliedCards>("gift-cards").data ?? NO_CARDS), ...next });
  return {
    applied,
    /** Cards in the customer's account. Empty for guests. */
    saved: saved.data ?? [],
    /** Takes a code only when the server says that it can pay for something now. */
    apply: useMutation(async (input: string) => {
      const code = input.trim();
      const card = await client.giftCards.check(code);
      const now = store.get<AppliedCards>("gift-cards").data ?? NO_CARDS;
      if (!now.codes.some((c) => c.slice(-4).toUpperCase() === card.hint)) change({ codes: [...now.codes, code] });
      return card;
    }),
    toggleSaved: (id: string) => change({ ids: applied.ids.includes(id) ? applied.ids.filter((i) => i !== id) : [...applied.ids, id] }),
    /** Takes a typed code away again, by its last four characters. */
    remove: (hint: string) => change({ codes: applied.codes.filter((c) => c.slice(-4).toUpperCase() !== hint.toUpperCase()) }),
    clear: () => store.remove("gift-cards"),
    /** Stores a card in the customer's account, so the code is not needed again. */
    save: useMutation(async (code: string) => {
      const card = await client.customers.giftCards.add(code);
      store.invalidate("saved-gift-cards");
      return card;
    }),
  };
}
const cardInput = (cards: AppliedCards = NO_CARDS) => ({
  giftCards: cards.codes.length ? cards.codes : undefined,
  giftCardIds: cards.ids.length ? cards.ids : undefined,
});

/** Totals with discount, shipping, tax and gift cards for the current cart. Updates when the cart, the coupon or the gift cards change. */
export function useQuote(
  input: Omit<QuoteInput, "couponCode" | "giftCards" | "giftCardIds"> = {},
): QueryResult<Quote> & { quote: Quote | undefined } {
  const { client, store } = useContextValue();
  const { cart } = useCart();
  const couponCode = useStored<string>(store, "coupon");
  const full = { ...input, couponCode, ...cardInput(useStored<AppliedCards>(store, "gift-cards")) };
  const q = useQuery(`quote:${cartSignature(cart)}:${stable(full)}`, () => client.cart.quote(full), { enabled: !!cart?.items.length });
  return { ...q, quote: q.data };
}
/** Shipping methods for this cart and destination. Waits until a country is known. */
export function useShippingOptions(to: Destination | undefined): QueryResult<ShippingOption[]> & { options: ShippingOption[] } {
  const { client } = useContextValue();
  const { cart } = useCart();
  const q = useQuery(`shipping:${cartSignature(cart)}:${stable(to ?? {})}`, () => client.cart.shippingOptions(to!), {
    enabled: !!to?.country && !!cart?.items.length,
  });
  return { ...q, options: q.data ?? [] };
}

// ---- Checkout ----
/** The whole way from cart to order: `create`, then `pay`, `follow` the payment and `verify` it. `resume` continues after a reload. */
export function useCheckout() {
  const { client, store } = useContextValue();
  // Only looked up on request: most pages have no open checkout.
  const checkout = useStored<Checkout | null>(store, "checkout") ?? undefined;
  const payment = useStored<Payment>(store, "payment");
  const keep = (c: Checkout) => {
    store.set("checkout", c);
    // When a checkout ends, stock, coupon uses and gift cards have moved. A total worked out before that must not be shown again.
    if (c.status !== "pending" && c.status !== "awaiting_payment") for (const key of ["payment", "quote"]) store.remove(key);
    if (c.status === "completed") {
      for (const key of ["cart", "orders", "products", "product", "saved-gift-cards"]) store.invalidate(key);
      for (const key of ["coupon", "gift-cards"]) store.remove(key);
    }
    return c;
  };
  const current = () =>
    store.get<Checkout | null>("checkout").data ??
    (() => {
      throw new CommerceError("CHECKOUT_NOT_FOUND", "Create a checkout first", 0);
    })();
  return {
    checkout,
    /** The payment that was started last. payment.action says what the customer has to do next. */
    payment,
    /** Reserves the stock. Uses the coupon from useCoupons and the cards from useGiftCards unless you pass others. */
    create: useMutation(async (input: CheckoutInput) => {
      store.remove("payment");
      return keep(
        await client.checkout.create({
          couponCode: store.get<string>("coupon").data,
          ...cardInput(store.get<AppliedCards>("gift-cards").data),
          ...input,
        }),
      );
    }),
    /** Changes the open checkout, for example the shipping method, until a payment was started. */
    update: useMutation(async (patch: CheckoutPatch) => keep(await client.checkout.update(current().id, patch))),
    /**
     * Starts the payment of checkout.amountDue. details holds the fields the method asks for, see useStore().info.paymentMethods.
     * Give clientSecret to the provider's own form or pass payment.action to follow(), then call verify.
     */
    pay: useMutation(async (provider: string, details?: Record<string, string>) => {
      const started = await client.payments.create({ checkoutId: current().id, provider, details });
      store.set("payment", started);
      return started;
    }),
    /** Opens the provider's page when the payment needs one. Returns false when there is something to show instead. */
    follow: client.payments.follow,
    /** Asks the server whether the provider has really been paid. The order exists once status is "completed". */
    verify: useMutation(async () => keep(await client.payments.verify(current().id))),
    cancel: useMutation(async () => keep(await client.checkout.cancel(current().id))),
    /** Loads the last checkout of this browser, for example on the page the provider redirects back to. */
    resume: useMutation(async () => {
      const c = await client.checkout.current();
      return c ? keep(c) : null;
    }),
  };
}

// ---- Customer ----
/** Everything that belongs to one person. Forgotten at sign-in and sign-out, so the next person at this device sees none of it. */
const PERSONAL = [
  "orders",
  "order",
  "addresses",
  "cart",
  "coupon",
  "checkout",
  "payment",
  "gift-cards",
  "saved-gift-cards",
  "my-reviews",
  "guest-order",
];
/** Who is signed in, and everything about signing in: register, log in and out, forgotten passwords, confirming the email. */
export function useAuth() {
  const { client, store } = useContextValue();
  const q = useQuery<Customer | null>("customer", async () => {
    if (!client.auth.isSignedIn()) return null;
    try {
      return await client.customers.me();
    } catch (e) {
      if (e instanceof CommerceError && e.code === "UNAUTHORIZED") return null;
      throw e;
    }
  });
  const forget = () => {
    for (const key of PERSONAL) store.remove(key);
  };
  const signedIn = (customer: Customer) => {
    forget();
    store.set<Customer | null>("customer", customer);
    return customer;
  };
  return {
    customer: q.data ?? undefined,
    isSignedIn: !!q.data,
    isLoading: q.isLoading,
    login: useMutation(async (input: { email: string; password: string }) => signedIn(await store.enqueue(() => client.auth.login(input)))),
    register: useMutation(async (input: { email: string; password: string; name: string }) =>
      signedIn(await store.enqueue(() => client.auth.register(input))),
    ),
    logout: useMutation(async () => {
      try {
        await store.enqueue(() => client.auth.logout());
      } finally {
        forget();
        store.set<Customer | null>("customer", null);
      }
    }),
    /** Ends every session of this customer, also on other devices. */
    logoutEverywhere: useMutation(async () => {
      await store.enqueue(() => client.auth.logoutEverywhere());
      forget();
      store.set<Customer | null>("customer", null);
    }),
    resendVerification: useMutation(() => client.auth.resendVerification()),
    requestPasswordReset: useMutation((email: string) => client.auth.requestPasswordReset(email)),
    resetPassword: useMutation((input: { token: string; password: string }) => client.auth.resetPassword(input)),
    verifyEmail: useMutation(async (token: string) => {
      const r = await client.auth.verifyEmail(token);
      store.invalidate("customer");
      return r;
    }),
  };
}
/** The signed-in customer with saved addresses and reviews, and the actions to change them. */
export function useCustomer() {
  const { client, store } = useContextValue();
  const { customer, isSignedIn, isLoading } = useAuth();
  const saved = useQuery<SavedAddress[]>("addresses", () => client.customers.addresses.list(), { enabled: isSignedIn });
  const reviews = useQuery<OwnReview[]>("my-reviews", () => client.customers.reviews(), { enabled: isSignedIn });
  const refresh = <T>(r: T) => {
    store.invalidate("addresses");
    return r;
  };
  return {
    customer,
    isLoading,
    addresses: saved.data ?? [],
    addressesError: saved.error,
    /** Everything this customer wrote, also reviews that are not approved yet. */
    reviews: reviews.data ?? [],
    update: useMutation(async (input: { name?: string; currentPassword?: string; newPassword?: string }) => {
      const c = await client.customers.update(input);
      store.set<Customer | null>("customer", c);
      return c;
    }),
    saveAddress: useMutation(async (input: { id?: string; address: Address; isDefault?: boolean }) => {
      const { id, ...body } = input;
      return refresh(await (id ? client.customers.addresses.update(id, body) : client.customers.addresses.create(body)));
    }),
    removeAddress: useMutation(async (addressId: string) => refresh(await client.customers.addresses.remove(addressId))),
    /** All data the store holds about this customer. */
    exportData: useMutation(() => client.customers.exportData()),
    deleteAccount: useMutation(async (password: string) => {
      await client.customers.deleteAccount(password);
      for (const key of PERSONAL) store.remove(key);
      store.set<Customer | null>("customer", null);
    }),
  };
}
/** Orders of the signed-in customer. Stays empty, without a request, for guests. */
export function useOrders(page: { limit?: number; offset?: number } = {}): QueryResult<Order[]> & { orders: Order[]; isEmpty: boolean } {
  const { client } = useContextValue();
  const auth = useAuth();
  const q = useQuery(`orders:${stable(page)}`, () => client.orders.getMyOrders(page), { enabled: auth.isSignedIn });
  return { ...q, isLoading: q.isLoading || auth.isLoading, orders: q.data ?? [], isEmpty: q.data?.length === 0 };
}
/** What a customer can do with an order. Files and invoices come back as data: open or save them in your event handler. */
function useOrderActions(
  key: string,
  calls: {
    requestReturn(input: ReturnInput): Promise<Return>;
    download(fileId: string): Promise<Blob>;
    invoice(): Promise<string>;
  },
) {
  const { store } = useContextValue();
  return {
    requestReturn: useMutation(async (input: ReturnInput) => {
      const result = await calls.requestReturn(input);
      store.invalidate(key);
      return result;
    }),
    /** Counts as one of the allowed downloads. */
    download: useMutation(async (fileId: string) => {
      const file = await calls.download(fileId);
      store.invalidate(key);
      return file;
    }),
    /** The invoice as an HTML page. */
    invoice: useMutation(() => calls.invoice()),
  };
}
/** One order of the signed-in customer, with its returns and downloads. */
export function useOrder(orderId: string | undefined) {
  const { client, store } = useContextValue();
  const auth = useAuth();
  const key = `order:${orderId ?? ""}`;
  const q = useQuery<OrderDetails>(key, () => client.orders.get(orderId!), { enabled: auth.isSignedIn && !!orderId });
  return {
    ...q,
    isLoading: q.isLoading || auth.isLoading,
    order: q.data,
    ...useOrderActions(key, {
      requestReturn: (input) => client.orders.requestReturn(orderId!, input),
      download: (fileId) => client.orders.download(orderId!, fileId),
      invoice: () => client.orders.invoice(orderId!),
    }),
    cancelReturn: useMutation(async (returnId: string) => {
      const result = await client.orders.cancelReturn(orderId!, returnId);
      store.invalidate(key);
      return result;
    }),
  };
}
/** An order without an account. The token is in the link of every order email: /track?token=... */
export function useGuestOrder(token: string | undefined) {
  const { client } = useContextValue();
  const key = `guest-order:${token ?? ""}`;
  const q = useQuery<TrackedOrder>(key, () => client.guestOrders.get(token!), { enabled: !!token });
  return {
    ...q,
    order: q.data,
    ...useOrderActions(key, {
      requestReturn: (input) => client.guestOrders.requestReturn(token!, input),
      download: (fileId) => client.guestOrders.download(token!, fileId),
      invoice: () => client.guestOrders.invoice(token!),
    }),
  };
}
