import {
  type Address,
  formatMoney,
  useCart,
  useCheckout,
  useCoupons,
  useCustomer,
  useQuote,
  useShippingOptions,
} from "@xevnox/commerce-react";
import { useState } from "react";
import { AddressFields, COUNTRIES } from "./account";
import { go } from "./app";
import { Field, Problem, read } from "./forms";
import { GiftCardInput } from "./gift-cards";
import { PaymentMethods, paymentDetails } from "./payment";

/** Two steps on one page: where to, then how. What the provider still needs follows on its own page. */
export function CheckoutPage() {
  const { cart, isEmpty } = useCart();
  const { customer, addresses } = useCustomer();
  const [to, setTo] = useState<{ email: string; address?: Address; country?: string }>();
  const [editing, setEditing] = useState(true);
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
  const first = to?.address ?? addresses[0]?.address;
  return (
    <>
      <h1>Check out</h1>
      {editing || !to ? (
        <form
          // Filled in again once the saved address of a signed-in customer has loaded.
          key={`${customer?.id}-${addresses[0]?.id}`}
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const { email = "", ...address } = read(e.currentTarget);
            setTo({ email, ...(cart.requiresShipping ? { address: address as unknown as Address } : { country: address.country }) });
            setEditing(false);
          }}
        >
          <Field label="Email" name="email" type="email" required autoComplete="email" defaultValue={to?.email ?? customer?.email} />
          {cart.requiresShipping ? <AddressFields saved={first} /> : <p>There is nothing to ship. Your order arrives by email.</p>}
          {!cart.requiresShipping && cart.items.some((i) => i.kind === "digital") && (
            <label>
              Country, for the tax
              <select name="country" defaultValue={to?.country ?? "US"}>
                {Object.entries(COUNTRIES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button type="submit">{cart.requiresShipping ? "Choose shipping" : "Continue"}</button>
        </form>
      ) : (
        <Finish {...to} currency={cart.currency} onEdit={() => setEditing(true)} />
      )}
    </>
  );
}

interface FinishProps {
  email: string;
  address?: Address;
  /** Only for files: they are taxed where the customer lives. */
  country?: string;
  currency: string;
  onEdit(): void;
}
function Finish({ email, address, country, currency, onEdit }: FinishProps) {
  const [method, setMethod] = useState("");
  const destination = address
    ? { country: address.country, region: address.region, postalCode: address.postalCode }
    : country
      ? { country }
      : undefined;
  const shipping = useShippingOptions(address && destination);
  const selected = shipping.options.find((o) => o.id === method) ?? shipping.options[0];
  const { quote, error: quoteError } = useQuote({ ...destination, shippingMethodId: selected?.id });
  const coupon = useCoupons();
  const { create, pay, follow } = useCheckout();
  const money = (v: number) => formatMoney(v, currency);
  const row = (label: string, amount: number, key = label) => (
    <tr key={key}>
      <th scope="row">{label}</th>
      <td>{money(amount)}</td>
    </tr>
  );
  return (
    <div className="columns">
      <section>
        <p>
          {address
            ? `To ${address.name}, ${address.line1}, ${[address.city, address.postalCode].filter(Boolean).join(" ")}.`
            : `To ${email}.`}{" "}
          <button type="button" className="plain" onClick={onEdit}>
            {address ? "Change address" : "Change email"}
          </button>
        </p>
        {address && (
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
        )}
        <form
          id="pay"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!quote) return;
            const values = read(e.currentTarget);
            const created = await create.mutate({
              email,
              expectedTotal: quote.total,
              ...(address ? { shippingAddress: address, shippingMethodId: selected!.id } : { country }),
            });
            const started = created && (await pay.mutate(values.provider ?? "", paymentDetails(values)));
            if (started && !follow(started.action)) go("/order");
          }}
        >
          {quote?.amountDue !== 0 && <PaymentMethods />}
        </form>
        <form
          className="inline"
          onSubmit={(e) => {
            e.preventDefault();
            void coupon.apply.mutate(read(e.currentTarget).code ?? "");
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
              <Field label="Discount code" name="code" />
              <button type="submit" className="plain">
                Apply
              </button>
            </>
          )}
          <Problem error={coupon.apply.error} />
        </form>
        <GiftCardInput />
      </section>
      <div>
        {quote && (
          <table className="specs">
            <caption>Total</caption>
            <tbody>
              {row("Equipment", quote.subtotal)}
              {quote.discounts.filter((d) => d.amount > 0).map((d) => row(d.label, -d.amount))}
              {address && row("Shipping", quote.shipping)}
              {quote.taxLines.map((t) => row(t.name, t.amount, `tax-${t.name}-${t.rateBps}`))}
              {quote.giftCards.map((c) => row(`Gift card ${c.hint}`, -c.amount, c.id))}
              <tr className="sum">
                <th scope="row">To pay</th>
                <td>{money(quote.amountDue)}</td>
              </tr>
            </tbody>
          </table>
        )}
        <p>
          <button type="submit" form="pay" disabled={!quote || (!!address && !selected) || create.isPending || pay.isPending}>
            Place order
          </button>
        </p>
        <Problem error={create.error ?? pay.error ?? quoteError} />
      </div>
    </div>
  );
}
