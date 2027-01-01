"use client";
import { useState } from "react";
import { Problem, useMoney } from "./bits";
import { type Product, useAddToCart } from "./commerce";
import { Link } from "./nav";

export function ProductGrid({ products }: { products: Product[] }) {
  const money = useMoney();
  if (!products.length) return <p>Nothing matches. Try another word or category.</p>;
  return (
    <ul className="grid">
      {products.map((p) => {
        const prices = p.variants.map((v) => v.price);
        const lowest = Math.min(...prices);
        return (
          <li key={p.id}>
            <Link href={`/products/${p.slug}`}>
              {p.images[0] && <img src={p.images[0]} alt="" />}
              <strong>{p.title}</strong>
              <span className="soft">
                {lowest < Math.max(...prices) && "from "}
                {money(lowest)}
                {p.variants.every((v) => v.available < 1) && ", sold out"}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function ProductView({ product }: { product: Product }) {
  const money = useMoney();
  const add = useAddToCart();
  const [chosen, setChosen] = useState(() => (product.variants.find((v) => v.available > 0) ?? product.variants[0])?.id);
  const [added, setAdded] = useState(false);
  const variant = product.variants.find((v) => v.id === chosen);
  return (
    <div className="columns">
      <div>{product.images[0] && <img src={product.images[0]} alt={product.title} />}</div>
      <div>
        <h1>{product.title}</h1>
        {variant && <p className="price">{money(variant.price)}</p>}
        <p>{product.description}</p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setAdded(!!variant && !!(await add.mutate(variant.id)));
          }}
        >
          {product.variants.length > 1 && (
            <fieldset>
              <legend>{Object.keys(product.variants[0]!.options).join(", ") || "Kind"}</legend>
              {product.variants.map((v) => (
                <label key={v.id}>
                  <input
                    type="radio"
                    name="variant"
                    checked={v.id === chosen}
                    disabled={v.available < 1}
                    onChange={() => setChosen(v.id)}
                  />
                  {v.title}
                  {v.available < 1 && ", sold out"}
                </label>
              ))}
            </fieldset>
          )}
          <button type="submit" disabled={!variant || variant.available < 1 || add.isPending}>
            {variant && variant.available > 0 ? "Add to cart" : "Sold out"}
          </button>
        </form>
        <p role="status">
          {added && (
            <>
              Added. <Link href="/cart">Go to the cart</Link>
            </>
          )}
        </p>
        <Problem error={add.error} />
      </div>
    </div>
  );
}
