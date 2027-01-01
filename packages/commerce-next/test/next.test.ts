import { signPayload } from "@xevnox/commerce-server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const revalidateTag = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ revalidateTag }));
const {
  getAdmin,
  getCollection,
  getCollections,
  getProduct,
  getProductOrNotFound,
  getProducts,
  getRelatedProducts,
  getReviews,
  productMetadata,
  TAGS,
} = await import("@xevnox/commerce-next/server");
const { createWebhookHandler } = await import("@xevnox/commerce-next/webhooks");

const calls: { url: string; init: any }[] = [];
beforeEach(() => {
  calls.length = 0;
  vi.stubEnv("NEXT_PUBLIC_COMMERCE_API_URL", "http://api.test");
  vi.stubEnv("NEXT_PUBLIC_COMMERCE_PUBLIC_KEY", "pk_test_1");
  vi.stubGlobal("fetch", async (url: URL, init: any) => {
    calls.push({ url: String(url), init });
    return url.pathname.endsWith("/missing")
      ? Response.json(
          { error: { code: url.pathname.includes("collections") ? "NOT_FOUND" : "PRODUCT_NOT_FOUND", message: "no" } },
          { status: 404 },
        )
      : Response.json({ items: [], total: 0 });
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  revalidateTag.mockClear();
});

describe("server helpers", () => {
  it("caches with tags, and can opt out", async () => {
    await getProducts({ category: "shoes" });
    expect(calls[0]).toMatchObject({
      url: "http://api.test/v1/products?category=shoes",
      init: { next: { revalidate: 60, tags: [TAGS.catalogue] }, headers: { "x-api-key": "pk_test_1" } },
    });
    await getProducts({}, { revalidate: 0 });
    expect(calls[1]!.init.cache).toBe("no-store");
  });
  it("turns a missing product into null or the not-found page", async () => {
    expect(await getProduct("missing")).toBeNull();
    await expect(getProductOrNotFound("missing")).rejects.toMatchObject({ digest: expect.stringContaining("404") });
  });
  it("loads collections, related products and reviews", async () => {
    expect(await getCollection("missing")).toBeNull();
    await getCollections();
    await getRelatedProducts("mug", 3);
    await getReviews("mug", { limit: 5 });
    expect(calls.slice(1).map((c) => c.url.replace("http://api.test", ""))).toEqual([
      "/v1/collections",
      "/v1/products/mug/related?limit=3",
      "/v1/products/mug/reviews?limit=5",
    ]);
  });
  it("prefers the private API address and names the variable that is missing", async () => {
    vi.stubEnv("COMMERCE_API_URL", "http://internal:4000");
    await getProducts();
    expect(calls[0]!.url).toContain("http://internal:4000/");
    vi.stubEnv("NEXT_PUBLIC_COMMERCE_PUBLIC_KEY", "");
    await expect(async () => getProducts()).rejects.toThrow("NEXT_PUBLIC_COMMERCE_PUBLIC_KEY");
    expect(() => getAdmin()).toThrow("COMMERCE_SECRET_KEY");
  });
  it("refuses to run when a secret key has a NEXT_PUBLIC_ name", () => {
    vi.stubEnv("NEXT_PUBLIC_OOPS", "sk_leaked");
    expect(() => getProducts()).toThrow(/NEXT_PUBLIC_OOPS contains a secret key/);
  });
  it("builds metadata", () => {
    expect(productMetadata({ title: "T", description: "x".repeat(300), images: ["a", "b"] } as any)).toMatchObject({
      title: "T",
      openGraph: { images: ["a"] },
    });
    const seo = productMetadata({ title: "T", seoTitle: "Better", seoDescription: "Short", description: "Long", images: [] } as any);
    expect(seo).toMatchObject({ title: "Better", description: "Short" });
  });
});

describe("webhook handler", () => {
  const secret = "whsec_next";
  const request = (type: string, signedWith = secret) => {
    const body = JSON.stringify({ id: "evt_1", type, data: {} });
    return new Request("http://shop.test/api/commerce", {
      method: "POST",
      body,
      headers: { "xevnox-signature": signPayload(signedWith, body, Math.floor(Date.now() / 1000)) },
    });
  };
  it("refreshes the catalogue for signed product events only", async () => {
    const onEvent = vi.fn();
    const POST = createWebhookHandler({ secret, onEvent });
    expect((await POST(request("product.updated", "whsec_other"))).status).toBe(401);
    expect(revalidateTag).not.toHaveBeenCalled();
    expect((await POST(request("order.paid"))).status).toBe(200);
    expect(revalidateTag).not.toHaveBeenCalled();
    expect((await POST(request("inventory.updated"))).status).toBe(200);
    expect(revalidateTag).toHaveBeenCalledWith(TAGS.catalogue, { expire: 0 });
    expect(onEvent).toHaveBeenCalledTimes(2);
  });
});
