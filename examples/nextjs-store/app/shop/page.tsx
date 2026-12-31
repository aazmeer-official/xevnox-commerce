import { getCategories, getProducts, getStore } from "@xevnox/commerce-next/server";
import type { Metadata } from "next";
import Link from "next/link";
import { ProductPair } from "@/components/product-pair";

export const metadata: Metadata = { title: "Shop" };
const SORTS = { newest: "Newest", price_asc: "Lowest price", price_desc: "Highest price" } as const;

export default async function Shop({ searchParams }: { searchParams: Promise<{ category?: string; sort?: string }> }) {
  const { category, sort } = await searchParams;
  const order = sort && sort in SORTS ? (sort as keyof typeof SORTS) : "newest";
  const [products, categories, { currency }] = await Promise.all([
    getProducts({ category, sort: order, limit: 50 }),
    getCategories(),
    getStore(),
  ]);
  const href = (c?: string, s: string = order) =>
    `/shop?${new URLSearchParams({ ...(c && { category: c }), ...(s !== "newest" && { sort: s }) })}`;
  return (
    <>
      <h1 className="page">{category ?? "Everything"}</h1>
      <div className="filters">
        <nav aria-label="Category">
          <Link href={href()} aria-current={!category ? "page" : undefined}>
            Everything
          </Link>
          {categories.map((c) => (
            <Link key={c.name} href={href(c.name)} aria-current={category === c.name ? "page" : undefined}>
              {c.name} ({c.products})
            </Link>
          ))}
        </nav>
        <nav aria-label="Sort">
          {Object.entries(SORTS).map(([key, label]) => (
            <Link key={key} href={href(category, key)} aria-current={order === key ? "page" : undefined}>
              {label}
            </Link>
          ))}
        </nav>
      </div>
      {products.items.length ? (
        <section className="pairs">
          {products.items.map((p) => (
            <ProductPair key={p.id} product={p} currency={currency} />
          ))}
        </section>
      ) : (
        <p>
          There is nothing in this category right now. <Link href="/shop">See everything</Link>
        </p>
      )}
    </>
  );
}
