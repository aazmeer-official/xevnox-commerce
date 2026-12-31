import { formatMoney, type Product, useAddToCart, useProduct, useProducts } from "@xevnox/commerce-react";
import { useState } from "react";
import { go, useCurrency } from "./app";

const COLUMNS = ["Weight", "Connection", "Power"];
const stockOf = (p: Product) => p.variants.reduce((n, v) => n + v.available, 0);
function Stock({ count }: { count: number }) {
  return (
    <span className={count === 0 ? "stock none" : count <= 5 ? "stock low" : "stock"}>
      {count === 0 ? "Out of stock" : count <= 5 ? `${count} left` : "In stock"}
    </span>
  );
}

/** The whole range as one comparison table: the specifications are the storefront. */
export function RangePage({ category }: { category?: string }) {
  const [inStock, setInStock] = useState(false);
  const { products, isLoading, error, isEmpty, refetch } = useProducts({
    category,
    inStock: inStock || undefined,
    sort: "price_asc",
    limit: 50,
  });
  const currency = useCurrency();
  return (
    <>
      <div className="intro">
        <h1>{category ?? "Seven things that do one job each"}</h1>
        {!category && <p>Read across to compare. Every number here is measured, not rounded up.</p>}
        <label className="switch">
          <input type="checkbox" checked={inStock} onChange={(e) => setInStock(e.target.checked)} /> Only what is in stock
        </label>
      </div>
      {error ? (
        <p role="alert">
          {error.message}{" "}
          <button type="button" onClick={refetch}>
            Try again
          </button>
        </p>
      ) : isLoading ? (
        <p>Loading the range</p>
      ) : isEmpty ? (
        <p>Nothing here is in stock right now.</p>
      ) : (
        <table className="range">
          <thead>
            <tr>
              <th scope="col" colSpan={2}>
                Equipment
              </th>
              {COLUMNS.map((c) => (
                <th key={c} scope="col">
                  {c}
                </th>
              ))}
              <th scope="col">Stock</th>
              <th scope="col" className="num">
                Price
              </th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id} onClick={() => go(`/product/${p.slug}`)}>
                <td className="shot">
                  <img src={p.images[0]} alt="" width={96} height={96} />
                </td>
                <th scope="row">
                  <a href={`#/product/${p.slug}`} onClick={(e) => e.stopPropagation()}>
                    {p.title}
                  </a>
                </th>
                {COLUMNS.map((c) => (
                  <td key={c} data-label={c}>
                    {p.attributes[c] ?? "-"}
                  </td>
                ))}
                <td data-label="Stock">
                  <Stock count={stockOf(p)} />
                </td>
                <td className="num">{formatMoney(Math.min(...p.variants.map((v) => v.price)), currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

export function ProductPage({ slug }: { slug: string }) {
  const { product, isLoading, notFound, error } = useProduct(slug);
  if (isLoading) return <p>Loading</p>;
  if (notFound)
    return (
      <>
        <h1>We do not make that</h1>
        <p>
          <a href="#/">See all equipment</a>
        </p>
      </>
    );
  if (!product) return <p role="alert">{error?.message}</p>;
  return <Detail key={product.id} product={product} />;
}
function Detail({ product: p }: { product: Product }) {
  const currency = useCurrency();
  const add = useAddToCart();
  const [id, setId] = useState((p.variants.find((v) => v.available) ?? p.variants[0]!).id);
  const [quantity, setQuantity] = useState(1);
  const variant = p.variants.find((v) => v.id === id) ?? p.variants[0]!;
  const option = Object.keys(variant.options)[0];
  return (
    <article className="detail">
      <img src={p.images[0]} alt={p.title} width={800} height={800} />
      <div>
        <h1>{p.title}</h1>
        <p>{p.description}</p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (await add.mutate(variant.id, quantity)) go("/cart");
          }}
        >
          {p.variants.length > 1 && (
            <label>
              {option}
              <select value={variant.id} onChange={(e) => setId(e.target.value)}>
                {p.variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.title}, {formatMoney(v.price, currency)}
                    {v.available ? "" : " (out of stock)"}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Quantity
            <input
              type="number"
              min={1}
              max={Math.max(1, variant.available)}
              value={quantity}
              onChange={(e) => setQuantity(Number(e.target.value))}
            />
          </label>
          <p className="price">
            {formatMoney(variant.price * quantity, currency)}{" "}
            {variant.compareAtPrice && <s>{formatMoney(variant.compareAtPrice * quantity, currency)}</s>}
          </p>
          <Stock count={variant.available} />
          <button type="submit" disabled={!variant.available || add.isPending}>
            {variant.available ? "Add to cart" : "Out of stock"}
          </button>
          {add.error && <p role="alert">{add.error.message}</p>}
        </form>
        <table className="specs">
          <caption>Specifications</caption>
          <tbody>
            {Object.entries({ ...p.attributes, "Order code": variant.sku }).map(([k, v]) => (
              <tr key={k}>
                <th scope="row">{k}</th>
                <td>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
}
