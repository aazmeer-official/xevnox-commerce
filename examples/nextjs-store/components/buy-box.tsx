"use client";
import { formatMoney, type Product, useAddToCart, useProduct } from "@xevnox/commerce-next";
import Link from "next/link";
import { useState } from "react";
import { text } from "./address";

/** Who receives the gift card. Everything is optional: without an address the code goes to the buyer. */
const recipient = (form: FormData) =>
  Object.fromEntries(["recipientEmail", "recipientName", "message"].map((k) => [k, text(form, k)]).filter(([, v]) => v));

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
        const form = new FormData(e.currentTarget);
        setAdded(false);
        const metadata = product.kind === "gift_card" ? recipient(form) : undefined;
        if (variant && (await add.mutate(variant.id, 1, metadata))) setAdded(true);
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
      {product.kind === "gift_card" && (
        <div className="fields">
          <label className="wide">
            Send it to this email (empty: to me) <input name="recipientEmail" type="email" autoComplete="off" />
          </label>
          <label className="wide">
            Their name <input name="recipientName" maxLength={200} autoComplete="off" />
          </label>
          <label className="wide">
            A few words from you <textarea name="message" rows={2} maxLength={500} />
          </label>
        </div>
      )}
      <p className="stock">
        {!variant
          ? `Choose a ${optionName?.toLowerCase()}`
          : product.kind === "gift_card"
            ? "The code arrives by email right after the payment"
            : product.kind === "digital"
              ? "You can download it right after the payment"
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
