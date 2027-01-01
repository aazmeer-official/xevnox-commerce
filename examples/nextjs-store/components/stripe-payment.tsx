"use client";
import type { Stripe, StripeElements } from "@stripe/stripe-js";
// The "pure" entry contacts Stripe only when a card form is shown. The normal one does it on every page that loads this file.
import { loadStripe } from "@stripe/stripe-js/pure";
import type { Payment } from "@xevnox/commerce-next";
import { useEffect, useRef, useState } from "react";

const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;

/** Stripe's own form. Card numbers go straight to Stripe and never touch this store or its server. */
export function StripePayment({ payment, due, onDone }: { payment: Payment; due: string; onDone(): void }) {
  const box = useRef<HTMLDivElement>(null);
  const stripe = useRef<{ stripe: Stripe; elements: StripeElements } | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!key) return;
    let gone = false;
    loadStripe(key).then(
      (s) => {
        if (!s || gone || !box.current) return;
        const elements = s.elements({ clientSecret: payment.clientSecret });
        elements.create("payment").mount(box.current);
        stripe.current = { stripe: s, elements };
      },
      () => gone || setProblem("The card form could not be loaded. Check your connection and reload the page."),
    );
    return () => {
      gone = true;
      stripe.current?.elements.getElement("payment")?.destroy();
      stripe.current = null;
    };
  }, [payment.clientSecret]);
  if (!key)
    return (
      <p className="problem" role="alert">
        Set NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY to show the card form.
      </p>
    );
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!stripe.current) return;
        setBusy(true);
        setProblem("");
        const { error } = await stripe.current.stripe.confirmPayment({
          elements: stripe.current.elements,
          confirmParams: { return_url: `${location.origin}/order` },
          redirect: "if_required",
        });
        setBusy(false);
        // Without an error Stripe has accepted the payment. Whether it is paid is still for the server to find out.
        if (error) setProblem(error.message ?? "The payment did not work");
        else onDone();
      }}
    >
      <h1 className="page">Pay {due} by card</h1>
      <div ref={box} className="card-form" />
      <button type="submit" className="button" disabled={busy}>
        Pay {due}
      </button>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
    </form>
  );
}
