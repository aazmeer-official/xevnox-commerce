import { formatMoney, useCart, useRemoveFromCart, useUpdateCartItem } from "@xevnox/commerce-react";
import { go } from "./app";

export function CartPage() {
  const { cart, items, isLoading, isEmpty, subtotal, clear, error } = useCart();
  const update = useUpdateCartItem();
  const remove = useRemoveFromCart();
  if (isLoading) return <p>Loading</p>;
  if (!cart) return <p role="alert">{error?.message}</p>;
  if (isEmpty)
    return (
      <>
        <h1>Your cart is empty</h1>
        <p>
          <a href="#/">See all equipment</a>
        </p>
      </>
    );
  const problem = update.error ?? remove.error ?? clear.error;
  return (
    <>
      <h1>Cart</h1>
      <table className="range cartlist">
        <thead>
          <tr>
            <th scope="col" colSpan={2}>
              Equipment
            </th>
            <th scope="col">Quantity</th>
            <th scope="col" className="num">
              Price
            </th>
            <th scope="col">
              <span className="hidden">Remove</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.id}>
              <td className="shot">
                {i.image ? <img src={i.image} alt="" width={96} height={96} /> : <span className="dial small" aria-hidden="true" />}
              </td>
              <th scope="row">
                <a href={`#/product/${i.slug}`}>{i.title}</a>
                {i.variantTitle !== "Default" && <small>{i.variantTitle}</small>}
                {Object.entries(i.metadata).map(([k, v]) => (
                  <small key={k}>{k === "recipientEmail" ? `Goes to ${v}` : v}</small>
                ))}
                {!i.purchasable && <small className="stock none">Only {i.available} available</small>}
              </th>
              <td data-label="Quantity">
                <select
                  aria-label={`Quantity of ${i.title}`}
                  value={i.quantity}
                  onChange={(e) => update.mutate(i.id, Number(e.target.value))}
                >
                  {Array.from({ length: Math.max(i.quantity, Math.min(i.available, 20)) }, (_, n) => (
                    <option key={n + 1}>{n + 1}</option>
                  ))}
                </select>
              </td>
              <td className="num">{formatMoney(i.unitPrice * i.quantity, cart.currency)}</td>
              <td>
                <button type="button" className="plain" onClick={() => remove.mutate(i.id)}>
                  Remove
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {problem && <p role="alert">{problem.message}</p>}
      <p className="price">Subtotal {formatMoney(subtotal, cart.currency)}</p>
      <p>
        <button type="button" disabled={items.some((i) => !i.purchasable)} onClick={() => go("/checkout")}>
          Check out
        </button>{" "}
        <button type="button" className="plain" onClick={() => clear.mutate()}>
          Empty the cart
        </button>
      </p>
    </>
  );
}
