import { type Checkout, formatMoney, type PaymentAction, useCheckout, useCommerce, useStore } from "@xevnox/commerce-react";
import { type ReactNode, useEffect, useState } from "react";
import { CardPayment } from "./card";
import { Problem, read } from "./forms";

const NAMES: Record<string, string> = {
  mock: "Demo payment: no card, no charge",
  stripe: "Card",
  jazzcash: "JazzCash wallet",
  "jazzcash-page": "Card, on JazzCash's page",
  easypaisa: "Easypaisa account",
  "easypaisa-shop": "Cash at an Easypaisa shop",
  bank_transfer: "Bank transfer",
  cash_on_delivery: "Cash on delivery",
  gift_card: "Gift card",
};
export const paymentName = (provider: string) => NAMES[provider] ?? provider;

/** The methods this store offers, each with the fields it asks for. */
export function PaymentMethods() {
  const { info } = useStore();
  const [chosen, setChosen] = useState<string>();
  const methods = info?.paymentMethods ?? [];
  const current = methods.find((m) => m.name === chosen) ?? methods[0];
  return (
    <fieldset>
      <legend>Payment</legend>
      {info && !methods.length && <p role="alert">This store cannot take payments at the moment.</p>}
      {methods.map((m) => (
        <label key={m.name} className="switch">
          <input type="radio" name="provider" value={m.name} checked={current?.name === m.name} onChange={() => setChosen(m.name)} />{" "}
          {paymentName(m.name)}
        </label>
      ))}
      {current?.fields.map((f) => (
        <label key={f.name}>
          {f.label}
          <input name={`pay.${f.name}`} required pattern={f.pattern} inputMode="numeric" autoComplete="off" />
        </label>
      ))}
    </fieldset>
  );
}
export const paymentDetails = (values: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(values)
      .filter(([k]) => k.startsWith("pay."))
      .map(([k, v]) => [k.slice(4), v]),
  );

/** From "pay" to "paid". Payment providers send the customer back to this page, and it shows only what the server confirms. */
export function OrderPage() {
  const { checkout, resume, verify } = useCheckout();
  const { mutateAsync: load } = resume;
  const { mutate: check } = verify;
  const [ready, setReady] = useState(false);
  useEffect(() => {
    load()
      .then((c) => (c?.status === "awaiting_payment" ? check() : undefined))
      .catch(() => null)
      .finally(() => setReady(true));
  }, [load, check]);
  if (!ready) return <p>Loading</p>;
  if (!checkout)
    return (
      <>
        <h1>No order yet</h1>
        <p>
          Ordered before? Open the link in your order email, or <a href="#/account">look in your account</a>.
        </p>
      </>
    );
  if (checkout.status === "awaiting_payment") return <Paying checkout={checkout} />;
  if (!checkout.order)
    return (
      <>
        <h1>This checkout is {checkout.status}</h1>
        {checkout.payment?.status === "succeeded" ? (
          <p>Your payment arrived after that. The money goes back to you, and we email you when it is on its way.</p>
        ) : (
          <>
            <p>
              No payment has reached us. <a href="#/cart">Back to the cart</a>
            </p>
            {checkout.payment && (
              <p>
                If you have paid already, we email you when the money arrives: with your order, or with a refund if something is sold out.
              </p>
            )}
          </>
        )}
      </>
    );
  const money = (v: number) => formatMoney(v, checkout.currency);
  // Ordered, and not paid: the courier collects it.
  const due = checkout.order.amountDue;
  return (
    <>
      <h1>Order #{checkout.order.number} is confirmed</h1>
      <p>
        {due ? "We have sent the details" : "We have sent a receipt"} to {checkout.email}.{" "}
        {checkout.shippingLabel && `${checkout.shippingLabel}.`}
      </p>
      <table className="specs">
        <caption>What you ordered</caption>
        <tbody>
          {checkout.lines.map((l, i) => (
            <tr key={`${l.variantId}-${i}`}>
              <th scope="row">
                {l.quantity} x {l.title}
              </th>
              <td>{money(l.unitPrice * l.quantity)}</td>
            </tr>
          ))}
          {checkout.giftCards.map((c) => (
            <tr key={c.id}>
              <th scope="row">Of this with gift card {c.hint}</th>
              <td>{money(c.amount)}</td>
            </tr>
          ))}
          <tr className="sum">
            <th scope="row">{due ? "To pay in cash when it arrives" : "Paid"}</th>
            <td>{money(due || checkout.total)}</td>
          </tr>
        </tbody>
      </table>
    </>
  );
}

function Paying({ checkout }: { checkout: Checkout }) {
  const commerce = useCommerce();
  const { payment, pay, verify, follow } = useCheckout();
  const open = checkout.payment?.status === "pending" ? checkout.payment : null;
  const { mutate: start } = pay;
  // After a reload the instructions are gone from memory. The same payment is asked for again, which starts nothing new.
  useEffect(() => {
    if (open && !payment) void start(open.provider);
  }, [open, payment, start]);
  const due = formatMoney(checkout.amountDue, checkout.currency);
  let content: ReactNode;
  if (!open)
    content = (
      <>
        <h1>Choose how to pay {due}</h1>
        {checkout.payment?.failure && <p role="alert">{checkout.payment.failure}. Your cart is still reserved, so you can try again.</p>}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const values = read(e.currentTarget);
            const started = await pay.mutate(values.provider ?? "", paymentDetails(values));
            if (started && !follow(started.action)) await verify.mutate();
          }}
        >
          <PaymentMethods />
          <button type="submit" disabled={pay.isPending}>
            Pay {due}
          </button>
        </form>
      </>
    );
  else if (open.provider === "mock")
    content = (
      <>
        <h1>Demo payment of {due}</h1>
        <p>This stands in for your payment provider. No money moves.</p>
        {(["succeeded", "failed"] as const).map((outcome) => (
          <button
            key={outcome}
            type="button"
            className={outcome === "failed" ? "plain" : ""}
            disabled={verify.isPending}
            onClick={async () => {
              await commerce.payments.mockComplete(checkout.id, outcome);
              await verify.mutate();
            }}
          >
            {outcome === "succeeded" ? "Approve payment" : "Decline payment"}
          </button>
        ))}
      </>
    );
  else if (payment?.action?.type === "instructions") content = <Instructions action={payment.action} />;
  else if (open.provider === "stripe")
    content = payment ? <CardPayment payment={payment} due={due} onDone={() => void verify.mutate()} /> : <p>Loading</p>;
  else
    content = (
      <Watch>
        <h1>Waiting for your payment of {due}</h1>
        <p role="status">Confirm it in the {paymentName(open.provider)} app. This page notices by itself when the money has arrived.</p>
      </Watch>
    );
  return (
    <>
      {content}
      <Problem error={pay.error ?? verify.error} />
    </>
  );
}
/** Asks the server every few seconds. The server asks the payment provider. */
function Watch({ children }: { children: ReactNode }) {
  const { mutate: check } = useCheckout().verify;
  useEffect(() => {
    const timer = setInterval(() => void check(), 5_000);
    return () => clearInterval(timer);
  }, [check]);
  return children;
}
const Instructions = ({ action }: { action: Extract<PaymentAction, { type: "instructions" }> }) => (
  <Watch>
    <h1>Send {formatMoney(action.amount, action.currency)}</h1>
    <p>Your equipment is reserved. We confirm the order and email you as soon as the money is here.</p>
    <table className="specs">
      <caption>Where to</caption>
      <tbody>
        {[{ label: "Write this as the reference", value: action.reference }, ...action.details].map((d) => (
          <tr key={d.label}>
            <th scope="row">{d.label}</th>
            <td>{d.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </Watch>
);
