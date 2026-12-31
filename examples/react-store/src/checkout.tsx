import { formatMoney, useCart, useCheckout, useCommerce, useCoupons, useQuote, useShippingOptions } from "@xevnox/commerce-react";
import { useEffect, useState } from "react";
import { go } from "./app";

/** Two steps on one page: where to, then how. Payment follows on its own page. */
export function CheckoutPage() {
  const { cart, isEmpty } = useCart();
  const [to, setTo] = useState({ email: "", name: "", line1: "", city: "", postalCode: "", country: "US" });
  const [step, setStep] = useState(1);
  const [method, setMethod] = useState("");
  const shipping = useShippingOptions(step === 2 ? { country: to.country, postalCode: to.postalCode } : undefined);
  const selected = shipping.options.find((o) => o.id === method) ?? shipping.options[0];
  const { quote, error: quoteError } = useQuote({ country: to.country, shippingMethodId: selected?.id });
  const coupon = useCoupons();
  const { create, pay } = useCheckout();
  if (isEmpty)
    return (
      <>
        <h1>Nothing to check out</h1>
        <p>
          <a href="#/">See all equipment</a>
        </p>
      </>
    );
  if (!cart) return <p>Loading</p>;
  const field = (name: keyof typeof to, label: string, props = {}) => (
    <label>
      {label}
      <input name={name} required value={to[name]} onChange={(e) => setTo({ ...to, [name]: e.target.value })} {...props} />
    </label>
  );
  const money = (v: number) => formatMoney(v, cart.currency);

  async function placeOrder() {
    if (!selected || !quote) return;
    const { email, ...shippingAddress } = to;
    if (
      (await create.mutate({ email, shippingAddress, shippingMethodId: selected.id, expectedTotal: quote.total })) &&
      (await pay.mutate("mock"))
    )
      go("/order");
  }
  return (
    <>
      <h1>Check out</h1>
      {step === 1 ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            setStep(2);
          }}
        >
          {field("email", "Email", { type: "email", autoComplete: "email" })}
          {field("name", "Full name", { autoComplete: "name" })}
          {field("line1", "Street address", { autoComplete: "address-line1" })}
          {field("city", "City", { autoComplete: "address-level2" })}
          {field("postalCode", "ZIP or postal code", { autoComplete: "postal-code" })}
          <label>
            Country
            <select value={to.country} onChange={(e) => setTo({ ...to, country: e.target.value })}>
              <option value="US">United States</option>
              <option value="CA">Canada</option>
              <option value="GB">United Kingdom</option>
              <option value="PK">Pakistan</option>
            </select>
          </label>
          <button type="submit">Choose shipping</button>
        </form>
      ) : (
        <div className="columns">
          <section>
            <p>
              To {to.name}, {to.line1}, {to.city} {to.postalCode}.{" "}
              <button type="button" className="plain" onClick={() => setStep(1)}>
                Change address
              </button>
            </p>
            <fieldset>
              <legend>Shipping</legend>
              {shipping.isLoading && <p>Working out the weight</p>}
              {shipping.options.map((o) => (
                <label key={o.id} className="switch">
                  <input type="radio" name="method" checked={selected?.id === o.id} onChange={() => setMethod(o.id)} /> {o.name}{" "}
                  <span>{money(o.price)}</span>
                </label>
              ))}
              {!shipping.isLoading && !shipping.options.length && <p role="alert">We cannot ship this cart to that country.</p>}
            </fieldset>
            <form
              className="inline"
              onSubmit={(e) => {
                e.preventDefault();
                void coupon.apply.mutate(String(new FormData(e.currentTarget).get("code")));
              }}
            >
              {coupon.code ? (
                <p>
                  Code {coupon.code} applied.{" "}
                  <button type="button" className="plain" onClick={coupon.remove}>
                    Remove code
                  </button>
                </p>
              ) : (
                <>
                  <label>
                    Discount code
                    <input name="code" />
                  </label>
                  <button type="submit" className="plain">
                    Apply
                  </button>
                </>
              )}
              {coupon.apply.error && <p role="alert">{coupon.apply.error.message}</p>}
            </form>
          </section>
          {quote && (
            <table className="specs">
              <caption>Total</caption>
              <tbody>
                <tr>
                  <th scope="row">Equipment</th>
                  <td>{money(quote.subtotal)}</td>
                </tr>
                {quote.discount > 0 && (
                  <tr>
                    <th scope="row">{quote.discountLabel}</th>
                    <td>{money(-quote.discount)}</td>
                  </tr>
                )}
                <tr>
                  <th scope="row">Shipping</th>
                  <td>{money(quote.shipping)}</td>
                </tr>
                <tr>
                  <th scope="row">Tax</th>
                  <td>{money(quote.tax)}</td>
                </tr>
                <tr className="sum">
                  <th scope="row">To pay</th>
                  <td>{money(quote.total)}</td>
                </tr>
              </tbody>
            </table>
          )}
          <div>
            <p>Demo payment: no card, no charge.</p>
            <button type="button" disabled={!selected || !quote || create.isPending || pay.isPending} onClick={placeOrder}>
              Place order
            </button>
            {(create.error ?? pay.error ?? quoteError) && <p role="alert">{(create.error ?? pay.error ?? quoteError)?.message}</p>}
          </div>
        </div>
      )}
    </>
  );
}

export function OrderPage() {
  const commerce = useCommerce();
  const { checkout, resume, verify } = useCheckout();
  const { mutateAsync: load } = resume;
  const [ready, setReady] = useState(false);
  useEffect(() => {
    load()
      .catch(() => null)
      .finally(() => setReady(true));
  }, [load]);
  if (!ready) return <p>Loading</p>;
  if (!checkout)
    return (
      <>
        <h1>No order yet</h1>
        <p>
          <a href="#/">See all equipment</a>
        </p>
      </>
    );
  const money = (v: number) => formatMoney(v, checkout.currency);
  if (!checkout.order && checkout.status !== "awaiting_payment")
    return (
      <>
        <h1>This checkout is {checkout.status}</h1>
        <p>
          <a href="#/cart">Back to the cart</a>
        </p>
      </>
    );
  if (!checkout.order)
    return (
      <>
        <h1>Demo payment of {money(checkout.total)}</h1>
        <p>This stands in for your payment provider. No money moves.</p>
        <button
          type="button"
          disabled={verify.isPending}
          onClick={async () => {
            await commerce.payments.mockComplete(checkout.id);
            await verify.mutate();
          }}
        >
          Approve payment
        </button>
        {verify.error && <p role="alert">{verify.error.message}</p>}
      </>
    );
  return (
    <>
      <h1>Order #{checkout.order.number} is confirmed</h1>
      <p>
        A receipt is on its way to {checkout.email}. {checkout.shippingLabel}.
      </p>
      <table className="specs">
        <caption>What you ordered</caption>
        <tbody>
          {checkout.lines.map((l) => (
            <tr key={l.variantId}>
              <th scope="row">
                {l.quantity} x {l.title}
              </th>
              <td>{money(l.unitPrice * l.quantity)}</td>
            </tr>
          ))}
          <tr className="sum">
            <th scope="row">Paid</th>
            <td>{money(checkout.total)}</td>
          </tr>
        </tbody>
      </table>
    </>
  );
}
