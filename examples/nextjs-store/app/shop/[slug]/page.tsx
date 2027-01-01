import { getProduct, getProductOrNotFound, getRelatedProducts, getStore, productMetadata } from "@xevnox/commerce-next/server";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Stars } from "@/components/bits";
import { BuyBox } from "@/components/buy-box";
import { ProductPair } from "@/components/product-pair";
import { Reviews } from "@/components/reviews";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const product = await getProduct((await params).slug);
  return product ? productMetadata(product) : {};
}

export default async function ProductPage({ params }: Props) {
  await connection();
  const { slug } = await params;
  const product = await getProductOrNotFound(slug);
  const [{ currency }, related] = await Promise.all([getStore(), getRelatedProducts(slug, 2)]);
  return (
    <>
      <article className="product">
        <div className="gallery">
          {product.images.map((src, i) => (
            <img
              key={src}
              src={src}
              alt={i === 0 ? product.title : `The cloth of the ${product.title}, close up`}
              width={800}
              height={800}
            />
          ))}
          {!product.images.length && <span className="weave" aria-hidden="true" />}
        </div>
        <div className="details">
          <h1>{product.title}</h1>
          {product.rating.average !== null && (
            <a href="#reviews">
              <Stars value={product.rating.average} count={product.rating.count} />
            </a>
          )}
          <p>{product.description}</p>
          <BuyBox product={product} currency={currency} />
          <table>
            <tbody>
              {Object.entries(product.attributes).map(([name, value]) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  <td>{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>
      {product.kind !== "gift_card" && (
        <div id="reviews">
          <Reviews slug={product.slug} />
        </div>
      )}
      {related.length > 0 && (
        <section aria-label="Goes with it">
          <h2>From the same cloth</h2>
          <div className="pairs">
            {related.map((p) => (
              <ProductPair key={p.id} product={p} currency={currency} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}
