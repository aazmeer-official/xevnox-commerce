import { formatMoney, type Product } from "@xevnox/commerce-next";
import Link from "next/link";

/** A garment next to its cloth. */
export function ProductPair({ product, currency }: { product: Product; currency: string }) {
  const price = Math.min(...product.variants.map((v) => v.price));
  const before = product.variants.find((v) => v.price === price)?.compareAtPrice;
  const soldOut = product.variants.every((v) => v.available === 0);
  return (
    <Link className="pair" href={`/shop/${product.slug}`}>
      {product.images[0] ? <img src={product.images[0]} alt="" width={800} height={800} /> : <span className="weave" aria-hidden="true" />}
      {product.images[1] ? (
        <img src={product.images[1]} alt="" width={800} height={800} />
      ) : (
        product.kind !== "physical" && (
          <span className="plate" aria-hidden="true">
            {product.kind === "gift_card" ? "You choose" : "You sew"}
          </span>
        )
      )}
      <h2>{product.title}</h2>
      <p>
        {soldOut ? (
          "Sold out"
        ) : (
          <>
            {product.kind === "gift_card" && "from "}
            {formatMoney(price, currency)} {before && <s>{formatMoney(before, currency)}</s>}
          </>
        )}
      </p>
    </Link>
  );
}
