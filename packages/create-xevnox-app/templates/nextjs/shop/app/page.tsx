import { getCategories, getProducts } from "@xevnox/commerce-next/server";
import Form from "next/form";
import Link from "next/link";
import { ProductGrid } from "@/components/products";

/** Rendered on the server and kept for a minute. Show more than 50 products with limit and offset. */
export default async function Home({ searchParams }: { searchParams: Promise<{ category?: string; search?: string }> }) {
  const { category, search } = await searchParams;
  const [products, categories] = await Promise.all([getProducts({ category, search: search?.slice(0, 100), limit: 50 }), getCategories()]);
  return (
    <>
      <h1>{search ? `Results for ${search}` : (category ?? "All products")}</h1>
      <div className="filters">
        <Link href="/" aria-current={!category && !search ? "page" : undefined}>
          All
        </Link>
        {categories.map((c) => (
          <Link key={c.id} href={`/?category=${encodeURIComponent(c.name)}`} aria-current={c.name === category ? "page" : undefined}>
            {c.name}
          </Link>
        ))}
        <Form action="/" role="search">
          <input name="search" type="search" aria-label="Search products" placeholder="Search" defaultValue={search} />
          <button type="submit" className="quiet">
            Search
          </button>
        </Form>
      </div>
      <ProductGrid products={products.items} />
    </>
  );
}
