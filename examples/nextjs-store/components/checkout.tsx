"use client";
import { type Address, formatMoney, useCart, useCheckout, useCustomer, useQuote, useShippingOptions } from "@xevnox/commerce-next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CouponForm, Totals } from "./cart";

const COUNTRIES = { PK: "Pakistan", AE: "United Arab Emirates", GB: "United Kingdom", US: "United States" };

export function CheckoutView() {
  const { cart, isLoading, isEmpty } = useCart();
  const { customer, addresses, isLoading: customerLoading } = useCustomer();
  if (isLoading || customerLoading)
    return (
      <>
        <h1 className="page">Checkout</h1>
        <p>Loading</p>
      </>
    );
  if (!cart || isEmpty)
    return (
      <>
        <h1 className="page">Checkout</h1>
        <p>
          There is nothing to check out. <Link href="/shop">Go to the shop</Link>
        </p>
      </>
    );
  // The key fills the form in again once a saved address has loaded.
  return <Form key={addresses[0]?.id ?? "new"} currency={cart.currency} email={customer?.email} saved={addresses[0]?.address} />;
}

function Form({ currency, email, saved }: { currency: string; email?: string; saved?: Address }) {
  const router = useRouter();
  const [country, setCountry] = useState(saved?.country ?? "PK");
  const [method, setMethod] = useState("");
  const shipping = useShippingOptions({ country });
  const selected = shipping.options.find((o) => o.id === method) ?? shipping.options[0];
  const { quote, error: quoteError } = useQuote({ country, shippingMethodId: selected?.id });
  const checkout = useCheckout();
  const error = checkout.create.error ?? checkout.pay.error ?? quoteError;

  async function submit(form: FormData) {
    if (!selected || !quote) return;
    const text = (name: string) => String(form.get(name) ?? "").trim();
    const created = await checkout.create.mutate({
      email: text("email"),
      shippingMethodId: selected.id,
      expectedTotal: quote.total, // The server refuses if the total has changed since the customer saw it.
      shippingAddress: {
        name: text("name"),
        line1: text("line1"),
        city: text("city"),
        postalCode: text("postalCode"),
        country,
        ...(text("line2") && { line2: text("line2") }),
      },
    });
    if (created && (await checkout.pay.mutate("mock"))) router.push("/order");
  }
  return (
    <>
      <h1 className="page">Checkout</h1>
      <form
        className="split"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(new FormData(e.currentTarget));
        }}
      >
        <div className="fields">
          <label className="wide">
            Email <input name="email" type="email" required autoComplete="email" defaultValue={email} />
          </label>
          <label className="wide">
            Full name <input name="name" required autoComplete="name" defaultValue={saved?.name} />
          </label>
          <label className="wide">
            Street and house number <input name="line1" required autoComplete="address-line1" defaultValue={saved?.line1} />
          </label>
          <label className="wide">
            Flat or floor (optional) <input name="line2" autoComplete="address-line2" defaultValue={saved?.line2} />
          </label>
          <label>
            City <input name="city" required autoComplete="address-level2" defaultValue={saved?.city} />
          </label>
          <label>
            Postal code <input name="postalCode" required autoComplete="postal-code" defaultValue={saved?.postalCode} />
          </label>
          <label className="wide">
            Country
            <select
              name="country"
              value={country}
              onChange={(e) => {
                setCountry(e.target.value);
                setMethod("");
              }}
            >
              {Object.entries(COUNTRIES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="wide">
            <legend>Delivery</legend>
            {shipping.isLoading && <p>Looking up delivery options</p>}
            {shipping.options.map((o) => (
              <label key={o.id} className="option">
                <input type="radio" name="shipping" checked={selected?.id === o.id} onChange={() => setMethod(o.id)} /> {o.name}
                <span>
                  {formatMoney(o.price, currency)}
                  {o.freeOver !== null && `, free from ${formatMoney(o.freeOver, currency)}`}
                </span>
              </label>
            ))}
          </fieldset>
        </div>
        <aside>
          <Totals quote={quote} currency={currency} final />
          <p className="demo">Demo payment. No card is needed and no money is charged.</p>
          <button type="submit" className="button" disabled={!quote || !selected || checkout.create.isPending || checkout.pay.isPending}>
            {quote ? `Pay ${formatMoney(quote.total, currency)}` : "Pay"}
          </button>
          {error && (
            <p className="problem" role="alert">
              {error.message}
            </p>
          )}
        </aside>
      </form>
      <CouponForm />
    </>
  );
}
