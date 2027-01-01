// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { type Cart, createCommerce, memoryStorage, type Product } from "@xevnox/commerce";
import * as h from "@xevnox/commerce-react";
import { type ReactNode, StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(cleanup);
const product = (slug: string) => ({ id: `prod_${slug}`, slug, title: slug, variants: [] }) as unknown as Product;
const cartWith = (quantity: number): Cart => ({
  id: "cart_1",
  currency: "usd",
  requiresShipping: true,
  subtotal: quantity * 100,
  items: quantity ? [{ id: "item_1", variantId: "var_1", quantity } as Cart["items"][number]] : [],
});

/** The real SDK on top of a scripted fetch, so hooks are tested against real client behaviour. */
function setup(routes: Record<string, (body: any, call: number) => unknown>, storage = memoryStorage()) {
  const calls: string[] = [];
  const fetchStub = (async (url: URL, init: RequestInit) => {
    const name = `${init.method} ${url.pathname}`;
    calls.push(name + url.search);
    const handler = routes[name];
    if (!handler) return Response.json({ error: { code: "NOT_FOUND", message: name } }, { status: 404 });
    const result = (await handler(
      init.body ? JSON.parse(init.body as string) : undefined,
      calls.filter((c) => c.startsWith(name)).length,
    )) as any;
    return result?.error ? Response.json(result, { status: result.status ?? 400 }) : Response.json(result);
  }) as unknown as typeof fetch;
  const client = createCommerce({ apiUrl: "http://api.test", publicKey: "pk_test_12345678", storage, fetch: fetchStub, retries: 0 });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <StrictMode>
      <h.CommerceProvider client={client}>{children}</h.CommerceProvider>
    </StrictMode>
  );
  return { client, calls, wrapper, count: (name: string) => calls.filter((c) => c.startsWith(name)).length };
}
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("CommerceProvider", () => {
  it("explains wrong setup", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => renderHook(() => h.useCart())).toThrow("Wrap your app in <CommerceProvider>");
    expect(() => renderToString(<h.CommerceProvider />)).toThrow("either config or client");
    expect(() => renderToString(<h.CommerceProvider config={{ apiUrl: "nope", publicKey: "pk_x" }} />)).toThrow("apiUrl");
    expect(() => renderToString(<h.CommerceProvider config={{ apiUrl: "http://a.test", publicKey: "sk_secret" }} />)).toThrow(
      "Never put a secret key",
    );
    log.mockRestore();
  });
});

describe("queries", () => {
  it("shares one request between components and strict-mode remounts, and treats equal queries as equal", async () => {
    const t = setup({ "GET /v1/products": () => ({ items: [product("a")], total: 1, limit: 20, offset: 0 }) });
    const { result } = renderHook(
      () => [h.useProducts({ limit: 5, tag: "x" }), h.useProducts({ tag: "x", limit: 5, search: undefined })] as const,
      { wrapper: t.wrapper },
    );
    expect(result.current[0].isLoading).toBe(true);
    await waitFor(() => expect(result.current[1].products).toHaveLength(1));
    expect(result.current[0]).toMatchObject({ isLoading: false, isEmpty: false, total: 1 });
    expect(t.calls).toHaveLength(1);
  });
  it("uses server data without a request and shows it in the server render", async () => {
    const t = setup({ "GET /v1/products/a": () => product("fresh") });
    const Title = () => <b>{h.useProduct("a", { initialData: product("server") }).product?.title}</b>;
    expect(renderToString(t.wrapper({ children: <Title /> }))).toBe("<b>server</b>");
    const { result } = renderHook(() => h.useProduct("a", { initialData: product("server") }), { wrapper: t.wrapper });
    await act(() => delay(20));
    expect([result.current.product?.title, t.calls.length]).toEqual(["server", 0]);
  });
  it("keeps results apart when the id changes quickly", async () => {
    const t = setup({
      "GET /v1/products/slow": async () => {
        await delay(40);
        return product("slow");
      },
      "GET /v1/products/fast": () => product("fast"),
    });
    const { result, rerender } = renderHook(({ id }) => h.useProduct(id), { wrapper: t.wrapper, initialProps: { id: "slow" } });
    rerender({ id: "fast" });
    await waitFor(() => expect(result.current.product?.slug).toBe("fast"));
    await act(() => delay(60));
    expect(result.current.product?.slug).toBe("fast");
  });
  it("reports errors, not-found and recovers with refetch", async () => {
    const t = setup({
      "GET /v1/products/x": () => ({ error: { code: "PRODUCT_NOT_FOUND", message: "Product not found" }, status: 404 }),
      "GET /v1/categories": (_b, call) =>
        call === 1 ? { error: { code: "INTERNAL_ERROR", message: "down" }, status: 500 } : [{ name: "shoes", products: 2 }],
    });
    const { result } = renderHook(() => ({ p: h.useProduct("x"), c: h.useCategories() }), { wrapper: t.wrapper });
    await waitFor(() => expect(result.current.p.notFound && result.current.c.error?.code === "INTERNAL_ERROR").toBe(true));
    expect(result.current.c.isLoading).toBe(false);
    await act(() => result.current.c.refetch());
    expect(result.current.c).toMatchObject({ error: undefined, categories: [{ name: "shoes" }] });
  });
});

describe("cart", () => {
  const cartRoutes = (quantity: { value: number }) => ({
    "POST /v1/carts": () => ({ token: "t", cart: cartWith(0) }),
    "GET /v1/carts/cart_1": () => cartWith(quantity.value),
    "POST /v1/carts/cart_1/items": async (b: { quantity: number }, call: number) => {
      await delay(call === 1 ? 30 : 1);
      quantity.value += b.quantity;
      return cartWith(quantity.value);
    },
    "PATCH /v1/carts/cart_1/items/item_1": (b: { quantity: number }) => {
      quantity.value = b.quantity;
      return cartWith(quantity.value);
    },
    "DELETE /v1/carts/cart_1/items/item_1": () => {
      quantity.value = 0;
      return cartWith(0);
    },
  });
  it("updates every component and applies quick clicks in order", async () => {
    const t = setup(cartRoutes({ value: 0 }));
    const { result } = renderHook(
      () => ({
        badge: h.useCart(),
        page: h.useCart(),
        add: h.useAddToCart(),
        update: h.useUpdateCartItem(),
        remove: h.useRemoveFromCart(),
      }),
      { wrapper: t.wrapper },
    );
    await waitFor(() => expect(result.current.badge.isEmpty).toBe(true));
    await act(async () => {
      await Promise.all([result.current.add.mutate("var_1", 1), result.current.add.mutate("var_1", 2)]);
    });
    expect([result.current.badge.itemCount, result.current.page.subtotal]).toEqual([3, 300]);
    await act(async () => {
      await result.current.update.mutate("item_1", 5);
    });
    expect(result.current.badge.itemCount).toBe(5);
    await act(async () => {
      await result.current.update.mutate("item_1", 0);
    });
    expect(result.current.page.isEmpty).toBe(true);
    expect(t.count("DELETE")).toBe(1);
    expect(t.count("POST /v1/carts/cart_1/items")).toBe(2);
  });
  it("mutate reports failures in state, mutateAsync throws, and the cart refreshes", async () => {
    const t = setup({
      ...cartRoutes({ value: 1 }),
      "PATCH /v1/carts/cart_1/items/item_1": () => ({
        error: { code: "INSUFFICIENT_STOCK", message: "Not enough stock", details: { available: 1 } },
        status: 409,
      }),
    });
    const { result } = renderHook(() => ({ cart: h.useCart(), update: h.useUpdateCartItem() }), { wrapper: t.wrapper });
    await waitFor(() => expect(result.current.cart.itemCount).toBe(1));
    const before = t.count("GET /v1/carts");
    await act(async () => {
      expect(await result.current.update.mutate("item_1", 9)).toBeUndefined();
    });
    expect(result.current.update).toMatchObject({ isPending: false, error: { code: "INSUFFICIENT_STOCK", details: { available: 1 } } });
    await waitFor(() => expect(t.count("GET /v1/carts")).toBe(before + 1));
    await act(async () => {
      await expect(result.current.update.mutateAsync("item_1", 9)).rejects.toMatchObject({ status: 409 });
    });
    act(() => result.current.update.reset());
    expect(result.current.update.error).toBeUndefined();
  });
});

describe("coupon and checkout", () => {
  it("remembers a valid coupon, sends it to quote and checkout, and cleans up after the order", async () => {
    const bodies: Record<string, any> = {};
    const done = { id: "chk_1", status: "completed", total: 90, order: { id: "ord_1", number: 7 } };
    const t = setup({
      "POST /v1/carts": () => ({ token: "t", cart: cartWith(1) }),
      "GET /v1/carts/cart_1": () => cartWith(1),
      "POST /v1/carts/cart_1/quote": (b) => {
        bodies.quote = b;
        return b.couponCode === "BAD"
          ? { error: { code: "INVALID_COUPON", message: "Coupon not found" } }
          : { total: b.couponCode ? 90 : 100 };
      },
      "POST /v1/checkouts": (b) => {
        bodies.checkout = b;
        return { token: "ct", checkout: { ...done, status: "pending", order: null } };
      },
      "POST /v1/checkouts/chk_1/payment": () => ({ id: "pay_1", clientSecret: "s" }),
      "POST /v1/checkouts/chk_1/sync": () => done,
    });
    const { result } = renderHook(() => ({ coupon: h.useCoupons(), quote: h.useQuote(), checkout: h.useCheckout() }), {
      wrapper: t.wrapper,
    });
    await waitFor(() => expect(result.current.quote.quote?.total).toBe(100));
    await act(async () => {
      await result.current.checkout.pay.mutate("mock");
    });
    expect(result.current.checkout.pay.error?.message).toBe("Create a checkout first");
    await act(async () => {
      await result.current.coupon.apply.mutate("bad");
    });
    expect([result.current.coupon.code, result.current.coupon.apply.error?.code]).toEqual([undefined, "INVALID_COUPON"]);
    await act(async () => {
      await result.current.coupon.apply.mutate(" ten ");
    });
    expect(result.current.coupon.code).toBe("TEN");
    await waitFor(() => expect(result.current.quote.quote?.total).toBe(90));
    await act(async () => {
      await result.current.checkout.create.mutate({ email: "a@b.co", shippingMethodId: "s", shippingAddress: {} as never });
    });
    expect(bodies.checkout).toMatchObject({ couponCode: "TEN", cartId: "cart_1" });
    await act(async () => {
      await result.current.checkout.pay.mutate("mock");
      await result.current.checkout.verify.mutate();
    });
    expect(result.current.checkout.checkout?.order?.number).toBe(7);
    expect(result.current.coupon.code).toBeUndefined();
  });
});

describe("auth", () => {
  it("does not call the server for guests, loads account data after login and forgets it after logout", async () => {
    const t = setup({
      "POST /v1/auth/login": () => ({ token: "session", customer: { id: "cus_1", email: "a@b.co", name: "A" } }),
      "POST /v1/carts/merge": () => ({ cart: null }),
      "POST /v1/auth/logout": () => ({ ok: true }),
      "GET /v1/orders/mine": () => [{ id: "ord_1", number: 1 }],
      "GET /v1/customers/me/addresses": () => [],
      "GET /v1/customers/me": () => ({ id: "cus_1" }),
    });
    const { result } = renderHook(() => ({ auth: h.useAuth(), orders: h.useOrders(), customer: h.useCustomer() }), { wrapper: t.wrapper });
    await waitFor(() => expect(result.current.auth.isLoading).toBe(false));
    expect(t.calls).toEqual([]);
    await act(async () => {
      await result.current.auth.login.mutate({ email: "a@b.co", password: "x" });
    });
    await waitFor(() => expect(result.current.orders.orders).toHaveLength(1));
    expect(result.current.customer.customer?.name).toBe("A");
    await act(async () => {
      await result.current.auth.logout.mutate();
    });
    expect(result.current).toMatchObject({ auth: { isSignedIn: false }, orders: { orders: [] } });
  });
  it("treats an expired session as signed out", async () => {
    const storage = memoryStorage();
    storage.setItem("xevnox:test_123:session", JSON.stringify("old"));
    const t = setup({ "GET /v1/customers/me": () => ({ error: { code: "UNAUTHORIZED", message: "expired" }, status: 401 }) }, storage);
    const { result } = renderHook(() => h.useAuth(), { wrapper: t.wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(t.count("GET /v1/customers/me")).toBe(1);
    expect(result.current).toMatchObject({ isSignedIn: false, customer: undefined });
  });
});
