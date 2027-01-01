"use client";
import { formatMoney, useCheckout } from "@xevnox/commerce-next";
import Link from "next/link";
import { useEffect, useState } from "react";
import { LineDetails } from "./cart";
import { PaymentStep } from "./payment";

/** The page payment providers send the customer back to. It shows only what the server confirms. */
export function OrderView() {
  const { checkout, resume, verify } = useCheckout();
  const [ready, setReady] = useState(false);
  const { mutate: load } = resume;
  const { mutate: check } = verify;
  useEffect(() => {
    void load().then(async (c) => {
      if (c?.status === "awaiting_payment") await check();
      setReady(true);
    });
  }, [load, check]);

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
          There is no recent order in this browser. Open the link in your order email, or <Link href="/account">look in your account</Link>.
        </p>
      </>
    );
  if (checkout.status === "awaiting_payment") return <PaymentStep checkout={checkout} />;
  if (!checkout.order)
    return (
      <>
        <h1 className="page">This checkout is {checkout.status}</h1>
        {checkout.payment?.status === "succeeded" ? (
          <p>Your payment arrived too late for it, so the money goes back to you. We email you when it is on its way.</p>
        ) : (
          <>
            <p>
              No payment has reached us, and your bag is still there. <Link href="/checkout">Start again</Link>
            </p>
            {checkout.payment && (
              <p>
                Have you paid already? Then you get an email as soon as it arrives: your order if everything is still here, or a refund.
              </p>
            )}
          </>
        )}
      </>
    );
  const money = (v: number) => formatMoney(v, checkout.currency);
  return (
    <>
      <h1 className="page">Thank you. Order #{checkout.order.number} is confirmed.</h1>
      <p>We sent a confirmation to {checkout.email}. The link in it opens your order at any time.</p>
      <ul className="lines">
        {checkout.lines.map((l, i) => (
          <li key={`${l.variantId}-${i}`}>
            <div>
              {l.quantity} x {l.title}
              <LineDetails metadata={l.metadata} />
            </div>
            <span>{money(l.unitPrice * l.quantity)}</span>
          </li>
        ))}
      </ul>
      <p>
        Total {money(checkout.total)}
        {checkout.giftCards.map((c) => `, ${money(c.amount)} of it with the gift card ending in ${c.hint}`)}
        {checkout.shippingAddress && `, sent by ${checkout.shippingLabel} to ${checkout.shippingAddress.city}`}.
      </p>
      {checkout.order.amountDue > 0 && (
        <p>
          <strong>Please have {money(checkout.order.amountDue)} ready in cash when it arrives.</strong>
        </p>
      )}
      {checkout.lines.some((l) => l.kind === "digital") && (
        <p>
          Your files are ready. Open them from <Link href="/account">your account</Link> or from the email.
        </p>
      )}
      <Link className="button" href="/shop">
        Back to the shop
      </Link>
    </>
  );
}
