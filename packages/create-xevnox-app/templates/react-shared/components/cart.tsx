"use client";
import { Problem, useMoney } from "./bits";
import { useCart, useRemoveFromCart, useUpdateCartItem } from "./commerce";
import { Link } from "./nav";

export function CartLink() {
  const { itemCount } = useCart();
  return <Link href="/cart">Cart ({itemCount})</Link>;
}

export function CartView() {
  const { items, subtotal, isEmpty, isLoading, error } = useCart();
  const update = useUpdateCartItem();
  const remove = useRemoveFromCart();
  const money = useMoney();
  if (isLoading) return <p>Loading</p>;
  if (isEmpty)
    return (
      <>
        <h1>Your cart is empty</h1>
        <Link href="/">See all products</Link>
      </>
    );
  return (
    <>
      <h1>Cart</h1>
      <Problem error={error ?? update.error ?? remove.error} />
      <table>
        <tbody>
          {items.map((i) => (
            <tr key={i.id}>
              <th scope="row">
                <Link href={`/products/${i.slug}`}>{i.title}</Link>
                {i.variantTitle !== "Default" && `, ${i.variantTitle}`}
                {!i.purchasable && <p role="alert">{i.available > 0 ? `Only ${i.available} left` : "Sold out"}</p>}
              </th>
              <td>
                <input
                  key={i.quantity}
                  type="number"
                  min={1}
                  defaultValue={i.quantity}
                  aria-label={`Quantity of ${i.title}`}
                  onBlur={async (e) => {
                    const field = e.target;
                    const quantity = Number(field.value);
                    // What the server refuses must not stay in the field as if it counted.
                    if (quantity !== i.quantity && !(await update.mutate(i.id, quantity))) field.value = String(i.quantity);
                  }}
                />
              </td>
              <td>
                <button type="button" className="quiet" aria-label={`Remove ${i.title}`} onClick={() => void remove.mutate(i.id)}>
                  Remove
                </button>
              </td>
              <td>{money(i.unitPrice * i.quantity)}</td>
            </tr>
          ))}
          <tr className="total">
            <th scope="row" colSpan={3}>
              Goods
            </th>
            <td>{money(subtotal)}</td>
          </tr>
        </tbody>
      </table>
      <p>Shipping and tax are added at the checkout.</p>
      <Link className="button" href="/checkout">
        Check out
      </Link>
    </>
  );
}
