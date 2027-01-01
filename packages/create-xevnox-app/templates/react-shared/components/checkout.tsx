"use client";
import { useState } from "react";
import { Field, Problem, read, useMoney } from "./bits";
import {
  type Address,
  type StoreInfo,
  useAuth,
  useCart,
  useCheckout,
  useCoupons,
  useQuote,
  useShippingOptions,
  useStore,
} from "./commerce";
import { Link, useGo } from "./nav";

const COUNTRIES = ["__COUNTRY__", "US", "GB", "DE", "PK", "AE", "IN", "CA", "AU"].filter((c, i, all) => all.indexOf(c) === i);
const countryName = (code: string) => new Intl.DisplayNames("en", { type: "region" }).of(code) ?? code;
const METHODS: Record<string, string> = {
  mock: "Simulated payment, for trying out",
  stripe: "Card",
  jazzcash: "JazzCash wallet",
  easypaisa: "Easypaisa account",
  bank_transfer: "Bank transfer",
  cash_on_delivery: "Cash on delivery",
};

/** Where to first, then shipping, total and payment. The server works out every amount; this page only shows them. */
export function CheckoutView() {
  const { cart, isEmpty } = useCart();
  const { customer } = useAuth();
  const [to, setTo] = useState<{ email: string; address: Address }>();
  if (isEmpty)
    return (
      <>
        <h1>Nothing to check out</h1>
        <Link href="/">See all products</Link>
      </>
    );
  if (!cart) return <p>Loading</p>;
  if (to) return <Finish {...to} onEdit={() => setTo(undefined)} />;
  return (
    <>
      <h1>Where should it go?</h1>
      <form
        key={customer?.id}
        onSubmit={(e) => {
          e.preventDefault();
          const { email = "", ...address } = read(e.currentTarget);
          setTo({ email, address: address as unknown as Address });
        }}
      >
        <Field label="Email" name="email" type="email" autoComplete="email" defaultValue={customer?.email} />
        <Field label="Name" name="name" autoComplete="name" defaultValue={customer?.name} />
        <Field label="Street and number" name="line1" autoComplete="address-line1" />
        <Field label="City" name="city" autoComplete="address-level2" />
        <Field label="Postal code" name="postalCode" autoComplete="postal-code" required={false} />
        <label>
          Country
          <select name="country" autoComplete="country">
            {COUNTRIES.map((c) => (
              <option key={c} value={c}>
                {countryName(c)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit">Continue</button>
      </form>
    </>
  );
}

function Finish({ email, address, onEdit }: { email: string; address: Address; onEdit(): void }) {
  const money = useMoney();
  const go = useGo();
  const destination = { country: address.country, city: address.city, postalCode: address.postalCode };
  const shipping = useShippingOptions(destination);
  const [method, setMethod] = useState<string>();
  const shippingMethodId = (shipping.options.find((o) => o.id === method) ?? shipping.options[0])?.id;
  const { quote, error } = useQuote({ ...destination, shippingMethodId });
  const coupon = useCoupons();
  const { create, pay, follow } = useCheckout();
  const row = (label: string, amount: number) => (
    <tr key={label}>
      <th scope="row">{label}</th>
      <td>{money(amount)}</td>
    </tr>
  );
  return (
    <>
      <h1>Check out</h1>
      <div className="columns">
        <form
          id="pay"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!quote) return;
            const { provider = "", ...details } = read(e.currentTarget);
            // Reserves the goods. If a price has changed since it was shown, the server refuses instead of charging something else.
            const checkout = await create.mutate({ email, shippingAddress: address, shippingMethodId, expectedTotal: quote.total });
            const payment = checkout && (await pay.mutate(provider, details));
            if (payment && !follow(payment.action)) go("/order");
          }}
        >
          <p>
            To {address.name}, {address.line1}, {address.city}, {countryName(address.country)}.{" "}
            <button type="button" className="quiet" onClick={onEdit}>
              Change
            </button>
          </p>
          <fieldset>
            <legend>Shipping</legend>
            {shipping.options.map((o) => (
              <label key={o.id}>
                <input type="radio" name="shipping" checked={o.id === shippingMethodId} onChange={() => setMethod(o.id)} />
                {o.name}, {money(o.price)}
              </label>
            ))}
            {!shipping.isLoading && !shipping.options.length && <p role="alert">We do not ship to this country.</p>}
          </fieldset>
          {quote?.amountDue !== 0 && <PaymentMethods />}
        </form>
        <div>
          {quote && (
            <table>
              <tbody>
                {row("Goods", quote.subtotal)}
                {quote.discounts.map((d) => row(d.label, -d.amount))}
                {row("Shipping", quote.shipping)}
                {quote.taxLines.map((t) => row(t.name, t.amount))}
                <tr className="total">
                  <th scope="row">Total</th>
                  <td>{money(quote.total)}</td>
                </tr>
              </tbody>
            </table>
          )}
          <form
            className="inline"
            onSubmit={(e) => {
              e.preventDefault();
              void coupon.apply.mutate(read(e.currentTarget).code ?? "");
            }}
          >
            <Field label="Discount code" name="code" defaultValue={coupon.code} />
            <button type="submit" className="quiet">
              Apply
            </button>
          </form>
          <Problem error={coupon.apply.error} />
          <p>
            <button type="submit" form="pay" disabled={!quote || !shippingMethodId || create.isPending || pay.isPending}>
              Place order
            </button>
          </p>
          <Problem error={create.error ?? pay.error ?? error} />
        </div>
      </div>
    </>
  );
}

/** What this store offers, each with the fields it asks for, such as a wallet number. */
export function PaymentMethods() {
  const methods: StoreInfo["paymentMethods"] = useStore().info?.paymentMethods ?? [];
  const [chosen, setChosen] = useState<string>();
  const current = methods.find((m) => m.name === chosen) ?? methods[0];
  return (
    <fieldset>
      <legend>Payment</legend>
      {methods.map((m) => (
        <label key={m.name}>
          <input type="radio" name="provider" value={m.name} checked={m === current} onChange={() => setChosen(m.name)} />
          {METHODS[m.name] ?? m.name}
        </label>
      ))}
      {current?.fields.map((f) => (
        <Field key={f.name} label={f.label} name={f.name} pattern={f.pattern} />
      ))}
      {!methods.length && <p role="alert">This store has no payment method yet.</p>}
    </fieldset>
  );
}
