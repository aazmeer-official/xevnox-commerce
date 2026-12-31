import { getProduct, getProductOrNotFound, getStore, productMetadata } from "@xevnox/commerce-next/server";
import type { Metadata } from "next";
import { connection } from "next/server";
import { BuyBox } from "@/components/buy-box";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const product = await getProduct((await params).slug);
  return product ? productMetadata(product) : {};
}

export default async function ProductPage({ params }: Props) {
  await connection();
  const { slug } = await params;
  const [product, { currency }] = await Promise.all([getProductOrNotFound(slug), getStore()]);
  return (
    <article className="product">
      <div className="gallery">
        {product.images.map((src, i) => (
          <img key={src} src={src} alt={i === 0 ? product.title : `The cloth of the ${product.title}, close up`} width={800} height={800} />
        ))}
      </div>
      <div className="details">
        <h1>{product.title}</h1>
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
  );
}
