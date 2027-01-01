import "server-only"; // Importing this file from a client component is a build error.
import {
  type Category,
  type Collection,
  CommerceError,
  createCommerce,
  memoryStorage,
  type Page,
  type Product,
  type ProductQuery,
  type ProductReviews,
  type StoreInfo,
} from "@xevnox/commerce";
import { type Admin, createAdmin } from "@xevnox/commerce/admin";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

/** Cache tags, also used by the webhook handler to refresh exactly what changed. */
export const TAGS = { catalogue: "commerce:catalogue", product: (idOrSlug: string) => `commerce:product:${idOrSlug}` } as const;
export interface CacheOptions {
  /** Seconds before a cached result is refreshed in the background. Default 60. Use 0 to always fetch. */
  revalidate?: number;
}

function env(name: string, fallback?: string): string {
  const value = process.env[name] || (fallback && process.env[fallback]);
  if (!value) throw new CommerceError("CONFIG_ERROR", `Set ${name}${fallback ? ` or ${fallback}` : ""}`, 0);
  return value;
}
/** Next.js copies every NEXT_PUBLIC_ variable into the browser bundle, so a secret key there is already leaked. */
function assertNoPublicSecrets() {
  for (const [name, value] of Object.entries(process.env))
    if (name.startsWith("NEXT_PUBLIC_") && value?.startsWith("sk_"))
      throw new CommerceError("CONFIG_ERROR", `${name} contains a secret key. Rename it without NEXT_PUBLIC_ and rotate the key.`, 0);
}
const apiUrl = () => env("COMMERCE_API_URL", "NEXT_PUBLIC_COMMERCE_API_URL");

function client(tags: string[], { revalidate = 60 }: CacheOptions) {
  assertNoPublicSecrets();
  return createCommerce({
    apiUrl: apiUrl(),
    publicKey: env("NEXT_PUBLIC_COMMERCE_PUBLIC_KEY"),
    storage: memoryStorage(),
    fetch: (input, init) =>
      fetch(input, { ...init, ...(revalidate === 0 ? { cache: "no-store" as const } : { next: { revalidate, tags } }) }),
  });
}

/** For product listing and category pages. */
export const getProducts = (query: ProductQuery = {}, options: CacheOptions = {}): Promise<Page<Product>> =>
  client([TAGS.catalogue], options).products.list(query);
/** Returns null when the product does not exist or is not active. */
export async function getProduct(idOrSlug: string, options: CacheOptions = {}): Promise<Product | null> {
  try {
    return await client([TAGS.catalogue, TAGS.product(idOrSlug)], options).products.get(idOrSlug);
  } catch (e) {
    if (e instanceof CommerceError && e.code === "PRODUCT_NOT_FOUND") return null;
    throw e;
  }
}
/** Shows the nearest not-found page when there is no such product. */
export async function getProductOrNotFound(idOrSlug: string, options: CacheOptions = {}): Promise<Product> {
  return (await getProduct(idOrSlug, options)) ?? notFound();
}
export const getCategories = (options: CacheOptions = {}): Promise<Category[]> => client([TAGS.catalogue], options).categories.list();
export const getCollections = (options: CacheOptions = {}): Promise<Collection[]> => client([TAGS.catalogue], options).collections.list();
/** Returns null when the collection does not exist or is switched off. Its products: getProducts({ collection: slug }). */
export async function getCollection(idOrSlug: string, options: CacheOptions = {}): Promise<Omit<Collection, "products"> | null> {
  try {
    return await client([TAGS.catalogue], options).collections.get(idOrSlug);
  } catch (e) {
    if (e instanceof CommerceError && e.code === "NOT_FOUND") return null;
    throw e;
  }
}
export const getRelatedProducts = (idOrSlug: string, limit = 4, options: CacheOptions = {}): Promise<Product[]> =>
  client([TAGS.catalogue], options).products.related(idOrSlug, limit);
export const getReviews = (
  idOrSlug: string,
  page: { limit?: number; offset?: number } = {},
  options: CacheOptions = {},
): Promise<ProductReviews> => client([TAGS.catalogue, TAGS.product(idOrSlug)], options).products.reviews(idOrSlug, page);
export const getStore = (options: CacheOptions = {}): Promise<StoreInfo> => client([TAGS.catalogue], options).store.get();

/** For generateStaticParams on a [slug] route. */
export async function productParams(query: ProductQuery = { limit: 100 }): Promise<{ slug: string }[]> {
  return (await getProducts(query)).items.map(({ slug }) => ({ slug }));
}
/** For generateMetadata on a product page. */
export function productMetadata(product: Product): Metadata {
  const title = product.seoTitle || product.title;
  const description = product.seoDescription || product.description.slice(0, 160);
  return { title, description, openGraph: { title, description, images: product.images.slice(0, 1) } };
}
/** Full store access with COMMERCE_SECRET_KEY, for server actions and route handlers. Check who is asking before you use it. */
export function getAdmin(): Admin {
  assertNoPublicSecrets();
  return createAdmin({
    apiUrl: apiUrl(),
    secretKey: env("COMMERCE_SECRET_KEY"),
    fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }),
  });
}
