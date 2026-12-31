import { getProducts, getStore } from "@xevnox/commerce-next/server";
import Link from "next/link";
import { connection } from "next/server";
import { ProductPair } from "@/components/product-pair";

export default async function Home() {
  await connection(); // Render per request; the catalogue itself still comes from the cache.
  const [{ items }, { currency }] = await Promise.all([getProducts({ limit: 6 }), getStore()]);
  return (
    <>
      <section className="loom" aria-label="Pick a cloth">
        {items.map((p) => (
          <Link key={p.id} href={`/shop/${p.slug}`} style={{ backgroundImage: `url(${p.images[1] ?? p.images[0]})` }}>
            <span>{p.title}</span>
          </Link>
        ))}
      </section>
      <div className="lead">
        <h1>Pick the cloth. The cut comes after.</h1>
        <p>
          Every piece starts as a length of fabric from a loom or a print table we have stood next to. Choose one above, or look at
          everything we have made from them.
        </p>
        <Link className="button" href="/shop">
          See all pieces
        </Link>
      </div>
      <section className="pairs">
        {items.slice(0, 2).map((p) => (
          <ProductPair key={p.id} product={p} currency={currency} />
        ))}
      </section>
    </>
  );
}
