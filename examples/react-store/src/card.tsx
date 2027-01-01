import type { Stripe, StripeElements } from "@stripe/stripe-js";
// The "pure" entry contacts Stripe only when a card form is shown. The normal one does it on every page.
import { loadStripe } from "@stripe/stripe-js/pure";
import type { Payment } from "@xevnox/commerce-react";
import { useEffect, useRef, useState } from "react";

const key = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY;

/** Stripe's own form. Card numbers go straight to Stripe and never touch this store or its server. */
export function CardPayment({ payment, due, onDone }: { payment: Payment; due: string; onDone(): void }) {
  const box = useRef<HTMLDivElement>(null);
  const [form, setForm] = useState<{ stripe: Stripe; elements: StripeElements }>();
  const [problem, setProblem] = useState(key ? "" : "Set VITE_STRIPE_PUBLISHABLE_KEY to show the card form.");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!key) return;
    let gone = false;
    let elements: StripeElements | undefined;
    loadStripe(key).then(
      (stripe) => {
        if (!stripe || gone || !box.current) return;
        elements = stripe.elements({ clientSecret: payment.clientSecret });
        elements.create("payment").mount(box.current);
        setForm({ stripe, elements });
      },
      () => gone || setProblem("The card form could not be loaded. Check your connection and reload the page."),
    );
    return () => {
      gone = true;
      elements?.getElement("payment")?.destroy();
    };
  }, [payment.clientSecret]);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!form) return;
        setBusy(true);
        setProblem("");
        // Some banks ask the customer on a page of their own. They come back to /order, which main.tsx leads to this page.
        const confirmParams = { return_url: `${location.origin}/order` };
        const { error } = await form.stripe.confirmPayment({ elements: form.elements, confirmParams, redirect: "if_required" });
        setBusy(false);
        // Without an error Stripe has accepted the payment. Whether it is paid is still for the server to find out.
        if (error) setProblem(error.message ?? "The payment did not work");
        else onDone();
      }}
    >
      <h1>Pay {due} by card</h1>
      <div ref={box} />
      <button type="submit" disabled={busy || !form}>
        Pay {due}
      </button>
      {problem && <p role="alert">{problem}</p>}
    </form>
  );
}
