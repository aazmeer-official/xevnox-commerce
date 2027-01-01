"use client";
import { type Checkout, formatMoney, type Payment, useCheckout, useCommerce, useStore } from "@xevnox/commerce-next";
import { useEffect, useState } from "react";
import { text } from "./address";
import { Problem } from "./bits";
import { StripePayment } from "./stripe-payment";

const NAMES: Record<string, string> = {
  mock: "Demo payment, no money moves",
  stripe: "Card",
  jazzcash: "JazzCash wallet",
  "jazzcash-page": "Card, on JazzCash's page",
  easypaisa: "Easypaisa account",
  "easypaisa-shop": "Cash at an Easypaisa shop",
  bank_transfer: "Bank transfer",
  cash_on_delivery: "Cash on delivery",
  gift_card: "Gift card",
  free: "Nothing to pay",
};
export const paymentName = (provider: string) => NAMES[provider] ?? provider;

/** The methods this store offers, with the fields each of them asks for. */
export function PaymentMethods({ chosen, onChoose }: { chosen: string | undefined; onChoose(name: string): void }) {
  const { info } = useStore();
  const methods = info?.paymentMethods ?? [];
  const current = methods.find((m) => m.name === chosen) ?? methods[0];
  const first = methods[0]?.name;
  useEffect(() => {
    if (!chosen && first) onChoose(first);
  }, [chosen, first, onChoose]);
  return (
    <fieldset className="wide">
      <legend>Pay with</legend>
      {info && !methods.length && <p>This store cannot take payments at the moment.</p>}
      {methods.map((m) => (
        <label key={m.name} className="option">
          <input type="radio" name="provider" value={m.name} checked={current?.name === m.name} onChange={() => onChoose(m.name)} />{" "}
          {paymentName(m.name)}
        </label>
      ))}
      <div className="fields">
        {current?.fields.map((f) => (
          <label key={f.name} className="wide">
            {f.label}
            <input name={`pay.${f.name}`} required pattern={f.pattern} inputMode="numeric" autoComplete="off" />
          </label>
        ))}
      </div>
    </fieldset>
  );
}
export const paymentDetails = (form: FormData): Record<string, string> =>
  Object.fromEntries([...form.keys()].filter((k) => k.startsWith("pay.")).map((k) => [k.slice(4), text(form, k)]));

/** Everything that can happen between "pay" and "paid". It shows what the server knows, never what the browser hopes. */
export function PaymentStep({ checkout }: { checkout: Checkout }) {
  const { payment, pay, verify } = useCheckout();
  const open = checkout.payment?.status === "pending" ? checkout.payment : null;
  const { mutate: start } = pay;
  // After a reload the instructions are gone from memory. Asking for the same payment again brings them back and starts nothing new.
  useEffect(() => {
    if (open && !payment) void start(open.provider);
  }, [open, payment, start]);
  if (!open) return <PayAgain checkout={checkout} />;
  const due = formatMoney(checkout.amountDue, checkout.currency);
  return (
    <>
      {open.provider === "mock" ? (
        <DemoPayment checkout={checkout} />
      ) : open.provider === "stripe" && payment ? (
        <StripePayment payment={payment} due={due} onDone={() => verify.mutate()} />
      ) : payment?.action?.type === "instructions" ? (
        <Instructions action={payment.action} />
      ) : (
        <Waiting title={`Waiting for your payment of ${due}`}>
          Confirm it in the {paymentName(open.provider)} app. This page notices by itself when the money has arrived.
        </Waiting>
      )}
      <Problem error={pay.error ?? verify.error} />
    </>
  );
}

/** Asks the server every few seconds. The server asks the payment provider. */
function useWatch() {
  const { verify } = useCheckout();
  const { mutate: check } = verify;
  useEffect(() => {
    const timer = setInterval(() => void check(), 5_000);
    return () => clearInterval(timer);
  }, [check]);
}
function Waiting({ title, children }: { title: string; children: React.ReactNode }) {
  useWatch();
  return (
    <>
      <h1 className="page">{title}</h1>
      <p role="status">{children}</p>
    </>
  );
}
function Instructions({ action }: { action: Extract<Payment["action"], { type: "instructions" }> }) {
  useWatch();
  return (
    <>
      <h1 className="page">Send {formatMoney(action.amount, action.currency)}</h1>
      <p>We keep your items aside and confirm the order as soon as the money is here. You get an email then, so you can close this page.</p>
      <dl className="instructions">
        <div>
          <dt>Write this as the reference</dt>
          <dd>{action.reference}</dd>
        </div>
        {action.details.map((d) => (
          <div key={d.label}>
            <dt>{d.label}</dt>
            <dd>{d.value}</dd>
          </div>
        ))}
        {action.expiresAt && (
          <div>
            <dt>Until</dt>
            <dd>{new Date(action.expiresAt).toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short" })}</dd>
          </div>
        )}
      </dl>
    </>
  );
}
function PayAgain({ checkout }: { checkout: Checkout }) {
  const { pay, follow, verify } = useCheckout();
  const [method, setMethod] = useState<string>();
  return (
    <>
      <h1 className="page">Choose how to pay</h1>
      {checkout.payment?.failure && (
        <p className="problem" role="alert">
          {checkout.payment.failure}. Your items are still reserved, so you can try again.
        </p>
      )}
      <form
        className="fields narrow"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const started = await pay.mutate(String(form.get("provider")), paymentDetails(form));
          if (started && !follow(started.action)) await verify.mutate();
        }}
      >
        <PaymentMethods chosen={method} onChoose={setMethod} />
        <button type="submit" className="button" disabled={pay.isPending}>
          Pay {formatMoney(checkout.amountDue, checkout.currency)}
        </button>
      </form>
      <Problem error={pay.error} />
    </>
  );
}
/** Stands in for a payment provider's own form. Only a server with mock payments accepts this. */
function DemoPayment({ checkout }: { checkout: Checkout }) {
  const commerce = useCommerce();
  const { verify } = useCheckout();
  const simulate = async (outcome: "succeeded" | "failed") => {
    await commerce.payments.mockComplete(checkout.id, outcome);
    await verify.mutate();
  };
  return (
    <>
      <h1 className="page">Demo payment</h1>
      <p>A real store would show its card form here. This page only pretends, so choose what should happen.</p>
      <p className="price">{formatMoney(checkout.amountDue, checkout.currency)}</p>
      <div className="row">
        <button type="button" className="button" disabled={verify.isPending} onClick={() => simulate("succeeded")}>
          Approve payment
        </button>
        <button type="button" className="button plain" disabled={verify.isPending} onClick={() => simulate("failed")}>
          Decline payment
        </button>
      </div>
    </>
  );
}
