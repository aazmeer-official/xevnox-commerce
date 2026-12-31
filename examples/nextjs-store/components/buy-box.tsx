"use client";
import { formatMoney, type Product, useAddToCart, useProduct } from "@xevnox/commerce-next";
import Link from "next/link";
import { useState } from "react";

export function BuyBox({ product: initial, currency }: { product: Product; currency: string }) {
  // Starts with what the server rendered, then keeps stock up to date in the browser.
  const { product = initial } = useProduct(initial.slug, { initialData: initial });
  const [chosen, setChosen] = useState(product.variants.length === 1 ? product.variants[0]!.id : "");
  const add = useAddToCart();
  const [added, setAdded] = useState(false);
  const variant = product.variants.find((v) => v.id === chosen);
  const from = Math.min(...product.variants.map((v) => v.price));
  const optionName = Object.keys(product.variants[0]?.options ?? {})[0];

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setAdded(false);
        if (variant && (await add.mutate(variant.id))) setAdded(true);
      }}
    >
      <p className="price">
        {formatMoney(variant?.price ?? from, currency)}{" "}
        {(variant ?? product.variants[0])?.compareAtPrice && (
          <s>{formatMoney((variant ?? product.variants[0]!).compareAtPrice!, currency)}</s>
        )}
      </p>
      {product.variants.length > 1 && (
        <fieldset>
          <legend>{optionName}</legend>
          {product.variants.map((v) => (
            <label key={v.id} className="choice">
              <input
                type="radio"
                name="variant"
                value={v.id}
                checked={chosen === v.id}
                disabled={v.available === 0}
                onChange={() => {
                  setChosen(v.id);
                  setAdded(false);
                  add.reset();
                }}
              />
              <span>{v.title}</span>
            </label>
          ))}
        </fieldset>
      )}
      <p className="stock">
        {!variant
          ? `Choose a ${optionName?.toLowerCase()}`
          : variant.available === 0
            ? "Sold out"
            : variant.available <= 3
              ? `Only ${variant.available} left`
              : "In stock"}
      </p>
      <button type="submit" className="button" disabled={!variant?.available || add.isPending}>
        {add.isPending ? "Adding" : "Add to bag"}
      </button>
      <p role="status">
        {add.error
          ? add.error.message
          : added && (
              <>
                Added. <Link href="/cart">Open the bag</Link>
              </>
            )}
      </p>
    </form>
  );
}
