"use client";
import { formatMoney, type Quote, useCart, useCoupons, useQuote, useRemoveFromCart, useUpdateCartItem } from "@xevnox/commerce-next";
import Link from "next/link";

export function CartView() {
  const { cart, items, isLoading, isEmpty, error, refetch } = useCart();
  const update = useUpdateCartItem();
  const remove = useRemoveFromCart();
  const { quote } = useQuote();

  if (isLoading)
    return (
      <>
        <h1 className="page">Bag</h1>
        <p>Opening your bag</p>
      </>
    );
  if (error)
    return (
      <>
        <h1 className="page">Bag</h1>
        <p>{error.message}</p>
        <button type="button" className="button" onClick={refetch}>
          Try again
        </button>
      </>
    );
  if (!cart || isEmpty)
    return (
      <>
        <h1 className="page">Bag</h1>
        <p>
          Your bag is empty. <Link href="/shop">Find something for it</Link>
        </p>
      </>
    );
  const blocked = items.some((i) => !i.purchasable);
  return (
    <>
      <h1 className="page">Bag</h1>
      <div className="split">
        <ul className="lines">
          {items.map((i) => (
            <li key={i.id}>
              {i.image ? <img src={i.image} alt="" width={96} height={96} /> : <span className="weave small" aria-hidden="true" />}
              <div>
                <Link href={`/shop/${i.slug}`}>{i.title}</Link>
                <p>
                  {i.variantTitle !== "Default" && `${i.variantTitle}, `}
                  {formatMoney(i.unitPrice, cart.currency)}
                </p>
                <LineDetails metadata={i.metadata} />
                {!i.purchasable && (
                  <p className="problem">
                    {i.available ? `Only ${i.available} left. Lower the quantity to continue.` : "Sold out. Remove it to continue."}
                  </p>
                )}
              </div>
              <div className="quantity">
                <button type="button" aria-label={`One less ${i.title}`} onClick={() => update.mutate(i.id, i.quantity - 1)}>
                  -
                </button>
                <output aria-label={`Quantity of ${i.title}`}>{i.quantity}</output>
                <button type="button" aria-label={`One more ${i.title}`} onClick={() => update.mutate(i.id, i.quantity + 1)}>
                  +
                </button>
                <button type="button" className="text" onClick={() => remove.mutate(i.id)}>
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
        <aside>
          <CouponForm />
          <Totals quote={quote} currency={cart.currency} />
          {update.error && (
            <p className="problem" role="alert">
              {update.error.message}
            </p>
          )}
          {blocked ? (
            <p className="problem">Fix the items marked above first.</p>
          ) : (
            <Link className="button" href="/checkout">
              Go to checkout
            </Link>
          )}
        </aside>
      </div>
    </>
  );
}

const LABELS: Record<string, string> = { recipientName: "For", recipientEmail: "Sent to", message: "Message" };
/** What the customer entered for one line, for example who receives a gift card. */
export function LineDetails({ metadata }: { metadata: Record<string, string> | undefined }) {
  return Object.entries(metadata ?? {}).map(([k, v]) => (
    <p key={k} className="detail">
      {LABELS[k] ?? k}: {v}
    </p>
  ));
}

export function CouponForm() {
  const { code, apply, remove } = useCoupons();
  if (code)
    return (
      <p className="coupon">
        Code {code} is applied.{" "}
        <button type="button" className="text" onClick={remove}>
          Remove code
        </button>
      </p>
    );
  return (
    <form
      className="coupon"
      onSubmit={(e) => {
        e.preventDefault();
        void apply.mutate(String(new FormData(e.currentTarget).get("code")));
      }}
    >
      <label>
        Discount code <input name="code" autoComplete="off" />
      </label>
      <button type="submit" disabled={apply.isPending}>
        Apply
      </button>
      {apply.error && (
        <p className="problem" role="alert">
          {apply.error.message}
        </p>
      )}
    </form>
  );
}

export function Totals({ quote, currency, final = false }: { quote: Quote | undefined; currency: string; final?: boolean }) {
  if (!quote) return null;
  const row = (label: string, amount: number, key = label) => (
    <div key={key}>
      <dt>{label}</dt>
      <dd>{formatMoney(amount, currency)}</dd>
    </div>
  );
  const shipped = final && (quote.shipping > 0 || quote.discounts.some((d) => d.freeShipping));
  return (
    <dl className="totals">
      {row("Subtotal", quote.subtotal)}
      {quote.discounts.filter((d) => d.amount > 0).map((d) => row(d.label, -d.amount))}
      {shipped && row("Shipping", quote.shipping)}
      {final && quote.taxLines.map((t) => row(t.name, t.amount, `tax-${t.name}-${t.rateBps}`))}
      {final && quote.giftCards.length > 0 && row("Total", quote.total)}
      {final && quote.giftCards.map((c) => row(`Gift card ${c.hint}`, -c.amount, c.id))}
      {row(final ? (quote.giftCards.length ? "Left to pay" : "Total") : "Before shipping and tax", final ? quote.amountDue : quote.total)}
    </dl>
  );
}
