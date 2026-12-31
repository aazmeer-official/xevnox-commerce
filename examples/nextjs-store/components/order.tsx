"use client";
import { formatMoney, useCheckout, useCommerce } from "@xevnox/commerce-next";
import Link from "next/link";
import { useEffect, useState } from "react";

/** The page a payment provider would redirect back to. It shows only what the server confirms. */
export function OrderView() {
  const commerce = useCommerce();
  const { checkout, resume, verify, pay } = useCheckout();
  const [ready, setReady] = useState(false);
  const [declined, setDeclined] = useState(false);
  const { mutate: load } = resume;
  const { mutate: check } = verify;
  useEffect(() => {
    void load().then(async (c) => {
      if (c?.status === "awaiting_payment") await check();
      setReady(true);
    });
  }, [load, check]);

  // Stands in for the provider's own payment form.
  async function simulate(outcome: "succeeded" | "failed") {
    await commerce.payments.mockComplete(checkout!.id, outcome);
    const result = await verify.mutate();
    setDeclined(outcome === "failed");
    // A declined attempt can be repeated on the same checkout: the stock stays reserved.
    if (outcome === "failed" && result?.status === "awaiting_payment") await pay.mutate("mock");
  }

  if (!ready)
    return (
      <>
        <h1 className="page">Your order</h1>
        <p>Checking your payment</p>
      </>
    );
  if (!checkout)
    return (
      <>
        <h1 className="page">Your order</h1>
        <p>
          There is no recent order in this browser. <Link href="/account">Look in your account</Link>
        </p>
      </>
    );
  if (checkout.order)
    return (
      <>
        <h1 className="page">Thank you. Order #{checkout.order.number} is confirmed.</h1>
        <p>We sent a confirmation to {checkout.email}.</p>
        <ul className="lines">
          {checkout.lines.map((l) => (
            <li key={l.variantId}>
              <div>
                {l.quantity} x {l.title}
              </div>
              <span>{formatMoney(l.unitPrice * l.quantity, checkout.currency)}</span>
            </li>
          ))}
        </ul>
        <p>
          Total {formatMoney(checkout.total, checkout.currency)}, sent by {checkout.shippingLabel} to {checkout.shippingAddress.city}.
        </p>
        <Link className="button" href="/shop">
          Back to the shop
        </Link>
      </>
    );
  if (checkout.status !== "awaiting_payment")
    return (
      <>
        <h1 className="page">This checkout is {checkout.status}</h1>
        <p>
          Your bag is still there. <Link href="/checkout">Start again</Link>
        </p>
      </>
    );
  return (
    <>
      <h1 className="page">Demo payment</h1>
      <p>A real store would show its card form here. This page only pretends, so choose what should happen.</p>
      <p className="price">{formatMoney(checkout.total, checkout.currency)}</p>
      <div className="row">
        <button type="button" className="button" disabled={verify.isPending} onClick={() => simulate("succeeded")}>
          Approve payment
        </button>
        <button type="button" className="button plain" disabled={verify.isPending} onClick={() => simulate("failed")}>
          Decline payment
        </button>
      </div>
      {declined && (
        <p className="problem" role="alert">
          The payment was declined. Your items are still reserved, so you can try again.
        </p>
      )}
      {(pay.error ?? verify.error) && (
        <p className="problem" role="alert">
          {(pay.error ?? verify.error)?.message}
        </p>
      )}
    </>
  );
}
