import { getCategories, getCollection, getProducts, getStore } from "@xevnox/commerce-next/server";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { ProductPair } from "@/components/product-pair";

export const metadata: Metadata = { title: "Shop" };
const SORTS = { newest: "Newest", price_asc: "Lowest price", price_desc: "Highest price", rating: "Best rated" } as const;
type Query = { category?: string; collection?: string; search?: string; sort?: string };

export default async function Shop({ searchParams }: { searchParams: Promise<Query> }) {
  const { category, collection: slug, search, sort } = await searchParams;
  const order = sort && sort in SORTS ? (sort as keyof typeof SORTS) : undefined;
  const [products, categories, collection, { currency }] = await Promise.all([
    getProducts({ category, collection: slug, search: search?.slice(0, 100), sort: order, limit: 50 }),
    getCategories(),
    slug ? getCollection(slug) : null,
    getStore(),
  ]);
  /** The same page with one thing changed. */
  const href = (change: Query) =>
    `/shop?${new URLSearchParams(Object.entries({ category, collection: slug, search, sort: order, ...change }).filter((e): e is [string, string] => !!e[1]))}`;
  const everything = !category && !slug && !search;
  return (
    <>
      <h1 className="page">{search ? `Results for ${search}` : (collection?.title ?? category ?? "Everything")}</h1>
      {collection && <p className="measure">{collection.description}</p>}
      <div className="filters">
        <nav aria-label="Category">
          <Link
            href={href({ category: undefined, collection: undefined, search: undefined })}
            aria-current={everything ? "page" : undefined}
          >
            Everything
          </Link>
          {categories.map((c) => (
            <Link
              key={c.name}
              href={href({ category: c.name, collection: undefined, search: undefined })}
              aria-current={category === c.name ? "page" : undefined}
            >
              {c.name} ({c.products})
            </Link>
          ))}
        </nav>
        <nav aria-label="Sort">
          {Object.entries(SORTS).map(([key, label]) => (
            <Link
              key={key}
              href={href({ sort: key === "newest" ? undefined : key })}
              aria-current={(order ?? "newest") === key ? "page" : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
        <Form action="/shop" className="coupon" role="search">
          <label>
            Search <input name="search" type="search" defaultValue={search} />
          </label>
          <button type="submit">Find</button>
        </Form>
      </div>
      {products.items.length ? (
        <section className="pairs">
          {products.items.map((p) => (
            <ProductPair key={p.id} product={p} currency={currency} />
          ))}
        </section>
      ) : (
        <p>
          {search ? "No piece matches these words. " : "There is nothing in this category right now. "}
          <Link href="/shop">See everything</Link>
        </p>
      )}
    </>
  );
}
