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
  it("asks again when something changes while it is still asking", async () => {
    // Found by an assistant that built a shop: verify() and then resume() after a payment left the old number in the cart.
    let sold = false;
    const storage = memoryStorage();
    const done = () => ({
      id: "chk_1",
      status: sold ? "completed" : "awaiting_payment",
      order: sold ? { id: "ord_1", number: 1 } : null,
      lines: [],
    });
    storage.setItem("xevnox:test_123:checkout", JSON.stringify({ id: "chk_1", token: "t" }));
    const t = setup(
      {
        "POST /v1/carts": () => ({ token: "t", cart: cartWith(2) }),
        "GET /v1/carts/cart_1": async () => {
          const now = cartWith(sold ? 0 : 2);
          await delay(30);
          return now;
        },
        "POST /v1/checkouts/chk_1/sync": () => {
          sold = true;
          return done();
        },
        "GET /v1/checkouts/chk_1": done,
      },
      storage,
    );
    const { result } = renderHook(() => ({ cart: h.useCart(), checkout: h.useCheckout() }), { wrapper: t.wrapper });
    await waitFor(() => expect(result.current.cart.itemCount).toBe(2));
    await act(async () => {
      await result.current.checkout.resume.mutateAsync();
      await result.current.checkout.verify.mutateAsync();
      await result.current.checkout.resume.mutateAsync();
    });
    await waitFor(() => expect(result.current.cart.itemCount).toBe(0), { timeout: 1000 });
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

describe("gift cards and payment", () => {
  const open = { id: "chk_1", status: "pending", total: 100, amountDue: 60, order: null };
  const base = {
    "POST /v1/carts": () => ({ token: "t", cart: cartWith(1) }),
    "GET /v1/carts/cart_1": () => cartWith(1),
    "POST /v1/gift-cards/balance": (b: { code: string }) =>
      b.code.startsWith("GOOD")
        ? { id: `gft_${b.code}`, hint: b.code.slice(-4), balance: b.code.endsWith("ZERO") ? 0 : 40, held: 0, status: "active" }
        : { error: { code: "GIFT_CARD_INVALID", message: "This gift card cannot be used" }, status: 400 },
    "POST /v1/carts/cart_1/quote": (b: { giftCards?: string[] }) => {
      if (b.giftCards) quotes++;
      return { total: 100, amountDue: 100 - 40 * (b.giftCards?.length ?? 0) };
    },
  };
  let quotes = 0;
  it("adds checked cards to quote and checkout, never stores a code in the browser, and forgets them after the order", async () => {
    const bodies: any[] = [];
    const storage = memoryStorage();
    const written: string[] = [];
    const spied = {
      ...storage,
      setItem: (k: string, v: string) => {
        written.push(v);
        storage.setItem(k, v);
      },
    };
    const t = setup(
      {
        ...base,
        "POST /v1/checkouts": (b) => {
          bodies.push(b);
          return { token: "ct", checkout: open };
        },
        "POST /v1/checkouts/chk_1/payment": (b) => {
          bodies.push(b);
          return { id: "pay_1", status: "pending", action: { type: "instructions", reference: "BT-1", details: [] } };
        },
        "POST /v1/checkouts/chk_1/sync": () => ({ ...open, status: "completed", order: { id: "ord_1", number: 7 } }),
      },
      spied,
    );
    const { result } = renderHook(() => ({ cards: h.useGiftCards(), quote: h.useQuote(), checkout: h.useCheckout() }), {
      wrapper: t.wrapper,
    });
    await act(async () => {
      await result.current.cards.apply.mutate("wrong");
    });
    expect([result.current.cards.applied.codes, result.current.cards.apply.error?.code]).toEqual([[], "GIFT_CARD_INVALID"]);
    await act(async () => {
      await result.current.cards.apply.mutate("GOOD-ZERO");
    });
    expect([result.current.cards.applied.codes, result.current.cards.apply.error?.code]).toEqual([[], "GIFT_CARD_EMPTY"]);
    await act(async () => {
      await result.current.cards.apply.mutate(" GOOD-AAAA ");
      await result.current.cards.apply.mutate("GOOD-AAAA"); // The same card twice counts once.
    });
    await waitFor(() => expect(result.current.quote.quote?.amountDue).toBe(60));
    act(() => result.current.cards.remove("aaaa"));
    await waitFor(() => expect(result.current.quote.quote?.amountDue).toBe(100));
    await act(async () => {
      await result.current.cards.apply.mutate("GOOD-BBBB");
    });
    await act(async () => {
      await result.current.checkout.create.mutate({ email: "a@b.co" });
    });
    expect(bodies[0]).toMatchObject({ giftCards: ["GOOD-BBBB"] });
    await act(async () => {
      await result.current.checkout.pay.mutate("jazzcash", { mobileNumber: "03001234567" });
    });
    expect(bodies[1]).toEqual({ provider: "jazzcash", details: { mobileNumber: "03001234567" } });
    expect(result.current.checkout.payment?.action).toMatchObject({ type: "instructions" });
    expect(result.current.checkout.follow(result.current.checkout.payment!.action)).toBe(false);
    await act(async () => {
      await result.current.checkout.verify.mutate();
    });
    expect(result.current.checkout.payment).toBeUndefined();
    // The same cart and card later must ask the server again: the card is worth less now.
    expect(quotes).toBeGreaterThan(0);
    const before = quotes;
    await act(async () => {
      await result.current.cards.apply.mutate("GOOD-BBBB");
    });
    await waitFor(() => expect(quotes).toBeGreaterThan(before));
    act(() => result.current.cards.clear());
    expect(result.current.cards.applied).toEqual({ codes: [], ids: [] });
    expect(written.join()).not.toContain("GOOD");
  });
});

describe("orders and reviews", () => {
  it("refreshes an order after a return and a review list after a review, for guests by link too", async () => {
    const storage = memoryStorage();
    storage.setItem("xevnox:test_123:session", JSON.stringify("s"));
    let returns = 0;
    const order = () => ({ id: "ord_1", number: 1, returns: Array.from({ length: returns }, () => ({ id: "ret_1" })) });
    const t = setup(
      {
        "GET /v1/customers/me": () => ({ id: "cus_1" }),
        "GET /v1/orders/mine/ord_1": order,
        "POST /v1/orders/mine/ord_1/returns": () => {
          returns++;
          return { id: "ret_1" };
        },
        "GET /v1/orders/track": order,
        "GET /v1/products/mug/reviews": (_b, call) => ({ items: [], total: call - 1, average: null }),
        "PUT /v1/products/mug/review": (b) => ({ ...b, status: "approved" }),
      },
      storage,
    );
    const { result } = renderHook(() => ({ order: h.useOrder("ord_1"), guest: h.useGuestOrder("link"), reviews: h.useReviews("mug") }), {
      wrapper: t.wrapper,
    });
    await waitFor(() => expect(result.current.order.order?.returns).toEqual([]));
    await waitFor(() => expect(result.current.guest.order?.number).toBe(1));
    await act(async () => {
      await result.current.order.requestReturn.mutate({ items: [{ orderItemId: "i", quantity: 1 }], reason: "Too small" });
      await result.current.reviews.submit.mutate({ rating: 5 });
    });
    await waitFor(() => expect(result.current.order.order?.returns).toHaveLength(1));
    await waitFor(() => expect(result.current.reviews.reviews?.total).toBe(1));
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
