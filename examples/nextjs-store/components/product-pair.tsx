import { formatMoney, type Product } from "@xevnox/commerce-next";
import Link from "next/link";

/** A garment next to its cloth. */
export function ProductPair({ product, currency }: { product: Product; currency: string }) {
  const price = Math.min(...product.variants.map((v) => v.price));
  const before = product.variants.find((v) => v.price === price)?.compareAtPrice;
  const soldOut = product.variants.every((v) => v.available === 0);
  return (
    <Link className="pair" href={`/shop/${product.slug}`}>
      <img src={product.images[0]} alt="" width={800} height={800} />
      {product.images[1] && <img src={product.images[1]} alt="" width={800} height={800} />}
      <h2>{product.title}</h2>
      <p>
        {soldOut ? (
          "Sold out"
        ) : (
          <>
            {formatMoney(price, currency)} {before && <s>{formatMoney(before, currency)}</s>}
          </>
        )}
      </p>
    </Link>
  );
}
