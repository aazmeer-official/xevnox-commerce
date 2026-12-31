"use client";
import {
  type Address,
  type Cart,
  type CartItem,
  type Category,
  type Checkout,
  type CheckoutInput,
  CommerceError,
  type Customer,
  type Destination,
  type Order,
  type Page,
  type Product,
  type ProductQuery,
  type Quote,
  type QuoteInput,
  type SavedAddress,
  type ShippingOption,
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

// ---- Catalogue ----
export function useProducts(
  query: ProductQuery = {},
  options?: QueryOptions<Page<Product>>,
): QueryResult<Page<Product>> & { products: Product[]; total: number; isEmpty: boolean } {
  const { client } = useContextValue();
  const q = useQuery(`products:${stable(query)}`, () => client.products.list(query), options);
  return { ...q, products: q.data?.items ?? [], total: q.data?.total ?? 0, isEmpty: q.data?.total === 0 };
}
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
export function useCategories(options?: QueryOptions<Category[]>): QueryResult<Category[]> & { categories: Category[] } {
  const { client } = useContextValue();
  const q = useQuery("categories", () => client.categories.list(), { staleTime: 300_000, ...options });
  return { ...q, categories: q.data ?? [] };
}

// ---- Cart ----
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
/** `mutate(productOrVariantId, quantity)` */
export const useAddToCart = (): Mutation<[productOrVariantId: string, quantity?: number], Cart> => {
  const { client } = useContextValue();
  return useCartMutation((id: string, quantity = 1) => client.cart.add(id, quantity));
};
/** `mutate(itemId, quantity)`. A quantity of 0 removes the item. */
export const useUpdateCartItem = (): Mutation<[itemId: string, quantity: number], Cart> => {
  const { client } = useContextValue();
  return useCartMutation((itemId: string, quantity: number) =>
    quantity <= 0 ? client.cart.remove(itemId) : client.cart.update(itemId, { quantity }),
  );
};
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

/** Totals with discount, shipping and tax for the current cart and applied coupon. Updates when the cart changes. */
export function useQuote(input: Omit<QuoteInput, "couponCode"> = {}): QueryResult<Quote> & { quote: Quote | undefined } {
  const { client, store } = useContextValue();
  const { cart } = useCart();
  const couponCode = useStored<string>(store, "coupon");
  const full = { ...input, couponCode };
  const q = useQuery(`quote:${cartSignature(cart)}:${stable(full)}`, () => client.cart.quote(full), { enabled: !!cart?.items.length });
  return { ...q, quote: q.data };
}
export function useShippingOptions(to: Destination | undefined): QueryResult<ShippingOption[]> & { options: ShippingOption[] } {
  const { client } = useContextValue();
  const { cart } = useCart();
  const q = useQuery(`shipping:${cartSignature(cart)}:${stable(to ?? {})}`, () => client.cart.shippingOptions(to!), {
    enabled: !!to?.country && !!cart?.items.length,
  });
  return { ...q, options: q.data ?? [] };
}

// ---- Checkout ----
export function useCheckout() {
  const { client, store } = useContextValue();
  // Only looked up on request: most pages have no open checkout.
  const checkout = useStored<Checkout | null>(store, "checkout") ?? undefined;
  const keep = (c: Checkout) => {
    store.set("checkout", c);
    if (c.status === "completed") for (const key of ["cart", "orders", "products", "product"]) store.invalidate(key);
    if (c.status === "completed") store.remove("coupon");
    return c;
  };
  const current = () =>
    store.get<Checkout | null>("checkout").data ??
    (() => {
      throw new CommerceError("CHECKOUT_NOT_FOUND", "Create a checkout first", 0);
    })();
  return {
    checkout,
    /** Reserves the stock. Uses the coupon from useCoupons unless you pass another one. */
    create: useMutation(async (input: CheckoutInput) =>
      keep(await client.checkout.create({ couponCode: store.get<string>("coupon").data, ...input })),
    ),
    /** Starts the payment. Give clientSecret to the provider's own form, then call verify. */
    pay: useMutation(async (provider: string) => client.payments.create({ checkoutId: current().id, provider })),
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
    for (const key of ["orders", "order", "addresses", "cart", "coupon", "checkout"]) store.remove(key);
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
    requestPasswordReset: useMutation((email: string) => client.auth.requestPasswordReset(email)),
    resetPassword: useMutation((input: { token: string; password: string }) => client.auth.resetPassword(input)),
    verifyEmail: useMutation(async (token: string) => {
      const r = await client.auth.verifyEmail(token);
      store.invalidate("customer");
      return r;
    }),
  };
}
export function useCustomer() {
  const { client, store } = useContextValue();
  const { customer, isSignedIn, isLoading } = useAuth();
  const saved = useQuery<SavedAddress[]>("addresses", () => client.customers.addresses.list(), { enabled: isSignedIn });
  const refresh = <T>(r: T) => {
    store.invalidate("addresses");
    return r;
  };
  return {
    customer,
    isLoading,
    addresses: saved.data ?? [],
    addressesError: saved.error,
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
    deleteAccount: useMutation(async (password: string) => {
      await client.customers.deleteAccount(password);
      for (const key of ["orders", "order", "addresses", "cart", "coupon", "checkout"]) store.remove(key);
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
export function useOrder(orderId: string | undefined): QueryResult<Order> & { order: Order | undefined } {
  const { client } = useContextValue();
  const auth = useAuth();
  const q = useQuery(`order:${orderId ?? ""}`, () => client.orders.get(orderId!), { enabled: auth.isSignedIn && !!orderId });
  return { ...q, order: q.data };
}
