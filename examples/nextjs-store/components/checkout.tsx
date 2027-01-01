"use client";
import {
  type Address,
  type Cart,
  formatMoney,
  type SavedAddress,
  useCart,
  useCheckout,
  useCustomer,
  useQuote,
  useShippingOptions,
} from "@xevnox/commerce-next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AddressFields, COUNTRIES, readAddress, text } from "./address";
import { Problem } from "./bits";
import { CouponForm, Totals } from "./cart";
import { GiftCardForm } from "./gift-cards";
import { PaymentMethods, paymentDetails } from "./payment";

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
  return <Form cart={cart} email={customer?.email} addresses={addresses} />;
}

function Form({ cart, email, addresses }: { cart: Cart; email?: string; addresses: SavedAddress[] }) {
  const router = useRouter();
  // undefined: nobody has chosen yet, so the first saved address is used as soon as it has loaded. "new" is an empty form.
  const [picked, setPicked] = useState<string>();
  const saved = picked === "new" ? undefined : (addresses.find((a) => a.id === picked) ?? addresses[0]);
  return (
    <>
      <h1 className="page">Checkout</h1>
      {cart.requiresShipping && addresses.length > 0 && (
        <p className="fields narrow">
          <label className="wide">
            Send it to
            <select value={saved?.id ?? "new"} onChange={(e) => setPicked(e.target.value)}>
              {addresses.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.address.name}, {a.address.line1}, {a.address.city}
                </option>
              ))}
              <option value="new">Another address</option>
            </select>
          </label>
        </p>
      )}
      <Details key={saved?.id ?? "new"} cart={cart} email={email} saved={saved?.address} onPaid={() => router.push("/order")} />
    </>
  );
}

function Details({ cart, email, saved, onPaid }: { cart: Cart; email?: string; saved?: Address; onPaid(): void }) {
  const { currency, requiresShipping } = cart;
  // Files are taxed where the customer lives, also without an address. Gift cards are not taxed at all.
  const taxed = requiresShipping || cart.items.some((i) => i.kind === "digital");
  const [to, setTo] = useState<{ country: string; region?: string }>({ country: saved?.country ?? "PK", region: saved?.region });
  const [method, setMethod] = useState("");
  const [provider, setProvider] = useState<string>();
  const shipping = useShippingOptions(requiresShipping ? to : undefined);
  const selected = shipping.options.find((o) => o.id === method) ?? shipping.options[0];
  const { quote, error: quoteError } = useQuote(taxed ? { ...to, shippingMethodId: selected?.id } : {});
  const checkout = useCheckout();
  const ready = !!quote && (!requiresShipping || !!selected);

  async function submit(form: FormData) {
    if (!quote) return;
    const created = await checkout.create.mutate({
      email: text(form, "email"),
      expectedTotal: quote.total, // The server refuses if the total has changed since the customer saw it.
      ...(text(form, "note") && { note: text(form, "note") }),
      ...(requiresShipping ? { shippingMethodId: selected!.id, shippingAddress: readAddress(form) } : taxed && { country: to.country }),
    });
    if (!created) return;
    const started = await checkout.pay.mutate(provider ?? "", paymentDetails(form));
    if (!started) return;
    // Wallet pages open at once. Everything else continues on the order page.
    if (!checkout.follow(started.action)) onPaid();
  }
  return (
    <div className="split">
      <form
        id="checkout"
        className="fields"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(new FormData(e.currentTarget));
        }}
      >
        <label className="wide">
          Email <input name="email" type="email" required autoComplete="email" defaultValue={email} />
        </label>
        {requiresShipping ? (
          <>
            <AddressFields
              saved={saved}
              onDestination={(change) => {
                setTo({ ...to, ...change });
                if (change.country) setMethod("");
              }}
            />
            <fieldset className="wide">
              <legend>Delivery</legend>
              {shipping.isLoading && <p>Looking up delivery options</p>}
              {!shipping.isLoading && !shipping.options.length && <p className="problem">We do not deliver to this country yet.</p>}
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
          </>
        ) : (
          <>
            <p className="wide">There is nothing to ship. Everything in your bag arrives by email.</p>
            {taxed && (
              <label className="wide">
                Where you live, for the tax
                <select value={to.country} onChange={(e) => setTo({ country: e.target.value })}>
                  {Object.entries(COUNTRIES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        <label className="wide">
          Note for us (optional) <textarea name="note" rows={2} maxLength={1000} />
        </label>
        {quote?.amountDue !== 0 && <PaymentMethods chosen={provider} onChoose={setProvider} />}
      </form>
      <aside>
        <Totals quote={quote} currency={currency} final />
        <button type="submit" form="checkout" className="button" disabled={!ready || checkout.create.isPending || checkout.pay.isPending}>
          {!quote ? "Pay" : quote.amountDue === 0 ? "Place order" : `Pay ${formatMoney(quote.amountDue, currency)}`}
        </button>
        <Problem error={checkout.create.error ?? checkout.pay.error ?? quoteError} />
        <CouponForm />
        <GiftCardForm quote={quote} currency={currency} />
      </aside>
    </div>
  );
}
