"use client";
import { useEffect, useState } from "react";
import { Problem, read, useMoney } from "./bits";
import { PaymentMethods } from "./checkout";
import { type Checkout, useCheckout, useCommerce } from "./commerce";
import { Link } from "./nav";

/** From "pay" to "paid". Payment pages send the customer back here. Only what the server confirms counts, never that somebody arrived on this page. */
export function OrderView() {
  const { checkout, resume, verify } = useCheckout();
  const { mutate: load } = resume;
  const { mutate: check } = verify;
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void load()
      .then((c) => (c?.status === "awaiting_payment" ? check() : undefined))
      .finally(() => setReady(true));
  }, [load, check]);
  const money = useMoney();
  if (!ready) return <p>Loading</p>;
  if (!checkout)
    return (
      <>
        <h1>No order yet</h1>
        <p>Ordered before? Open the link in your order email, or look into your account.</p>
      </>
    );
  if (checkout.status === "awaiting_payment") return <Paying checkout={checkout} />;
  if (!checkout.order)
    return (
      <>
        <h1>This checkout is {checkout.status}</h1>
        <p>
          Nothing was ordered. <Link href="/cart">Back to the cart</Link>
        </p>
      </>
    );
  return (
    <>
      <h1>Order {checkout.order.number} is confirmed</h1>
      <p>
        We have sent {checkout.order.amountDue ? "the details" : "a receipt"} to {checkout.email}.
      </p>
      <table>
        <tbody>
          {checkout.lines.map((l) => (
            <tr key={`${l.variantId}-${JSON.stringify(l.metadata)}`}>
              <th scope="row">
                {l.quantity} x {l.title}
              </th>
              <td>{money(l.unitPrice * l.quantity)}</td>
            </tr>
          ))}
          <tr className="total">
            <th scope="row">{checkout.order.amountDue ? "To pay in cash on delivery" : "Paid with shipping and tax"}</th>
            <td>{money(checkout.order.amountDue || checkout.total)}</td>
          </tr>
        </tbody>
      </table>
    </>
  );
}

function Paying({ checkout }: { checkout: Checkout }) {
  const commerce = useCommerce();
  const money = useMoney();
  const { payment, pay, verify, follow } = useCheckout();
  const { mutate: start } = pay;
  const { mutate: check } = verify;
  const open = checkout.payment?.status === "pending" ? checkout.payment.provider : undefined;
  useEffect(() => {
    // After a reload the instructions are gone. Asking again continues the same payment and starts no second one.
    if (open && !payment) void start(open);
  }, [open, payment, start]);
  useEffect(() => {
    if (!open || open === "mock") return;
    const timer = setInterval(() => void check(), 5000);
    return () => clearInterval(timer);
  }, [open, check]);
  const problem = <Problem error={pay.error ?? verify.error} />;
  if (!open)
    return (
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const { provider = "", ...details } = read(e.currentTarget);
          const started = await pay.mutate(provider, details);
          if (started && !follow(started.action)) await check();
        }}
      >
        <h1>Pay {money(checkout.amountDue)}</h1>
        {checkout.payment?.failure && <p role="alert">{checkout.payment.failure}. Your goods are still reserved, so you can try again.</p>}
        <PaymentMethods />
        <button type="submit" disabled={pay.isPending}>
          Pay
        </button>
        {problem}
      </form>
    );
  if (open === "mock")
    return (
      <>
        <h1>Simulated payment of {money(checkout.amountDue)}</h1>
        <p>This stands in for a payment provider while you develop. No money moves.</p>
        {(["succeeded", "failed"] as const).map((outcome) => (
          <button
            key={outcome}
            type="button"
            className={outcome === "failed" ? "quiet" : ""}
            disabled={verify.isPending}
            onClick={async () => {
              await commerce.payments.mockComplete(checkout.id, outcome);
              await check();
            }}
          >
            {outcome === "succeeded" ? "Approve payment" : "Decline payment"}
          </button>
        ))}
        {problem}
      </>
    );
  return (
    <>
      <h1>Waiting for your payment of {money(checkout.amountDue)}</h1>
      {payment?.action?.type === "instructions" && (
        <dl>
          {[{ label: "Reference", value: payment.action.reference }, ...payment.action.details].map((d) => (
            <div key={d.label}>
              <dt className="soft">{d.label}</dt>
              <dd>{d.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <p role="status">This page notices by itself when the money has arrived.</p>
      {problem}
    </>
  );
}
