"use client";
import { formatMoney, type Return, type TrackedOrder, useGuestOrder, useOrder } from "@xevnox/commerce-next";
import Link from "next/link";
import { useState } from "react";
import { text } from "./address";
import { Printable, Problem, saveFile } from "./bits";
import { LineDetails } from "./cart";
import { paymentName } from "./payment";

export const orderState = (o: Pick<TrackedOrder, "status" | "fulfillmentStatus" | "requiresShipping">) =>
  o.status === "cancelled"
    ? "Cancelled"
    : o.status === "cancelling"
      ? "Being cancelled"
      : !o.requiresShipping
        ? "Delivered by email"
        : { unfulfilled: "Being packed", shipped: "On its way", delivered: "Delivered" }[o.fulfillmentStatus];
const RETURNS: Record<Return["status"], string> = {
  requested: "We are looking at your request",
  approved: "Please send it back to us",
  rejected: "Not accepted",
  cancelled: "Withdrawn",
  received: "We have it and will refund you soon",
  refunded: "Refunded",
};

export function AccountOrder({ id }: { id: string }) {
  const source = useOrder(id);
  return <Details source={source} cancelReturn={source.cancelReturn.mutate} signedIn />;
}
/** For guests. The token from the email is all they need, and it opens nothing but this one order. */
export function TrackedOrderView({ token }: { token: string }) {
  const source = useGuestOrder(token || undefined);
  if (!token)
    return (
      <>
        <h1 className="page">Find your order</h1>
        <p>Open the link in your order email. It leads straight to your order, without an account.</p>
      </>
    );
  return <Details source={source} />;
}

type Source = Pick<ReturnType<typeof useGuestOrder>, "error" | "isLoading" | "requestReturn" | "download" | "invoice"> & {
  order: TrackedOrder | undefined;
};
function Details({ source, cancelReturn, signedIn = false }: { source: Source; cancelReturn?(id: string): void; signedIn?: boolean }) {
  const { order: o, isLoading, error, requestReturn, download, invoice } = source;
  const [page, setPage] = useState<string>();
  if (!o)
    return (
      <>
        <h1 className="page">{isLoading ? "Your order" : "We cannot find this order"}</h1>
        {isLoading ? <p>Loading</p> : <p>{error?.message ?? "The link may be too old. Ask us for a new one."}</p>}
      </>
    );
  const money = (v: number) => formatMoney(v, o.currency);
  const day = (v: string) => new Date(v).toLocaleDateString("en-GB", { dateStyle: "long" });
  const row = (label: string, amount: number, key = label) => (
    <div key={key}>
      <dt>{label}</dt>
      <dd>{money(amount)}</dd>
    </div>
  );
  const taken = new Map<string, number>();
  for (const r of o.returns)
    if (r.status !== "rejected" && r.status !== "cancelled")
      for (const i of r.items) taken.set(i.orderItemId, (taken.get(i.orderItemId) ?? 0) + i.quantity);
  const returnable = o.items.filter((i) => i.requiresShipping && i.quantity > (taken.get(i.id) ?? 0));
  const canReturn = o.fulfillmentStatus !== "unfulfilled" && o.status !== "cancelled" && returnable.length > 0;
  return (
    <>
      <h1 className="page">Order #{o.number}</h1>
      <p>
        {day(o.createdAt)}. <strong>{orderState(o)}.</strong>
        {o.shipment && (o.shipment.carrier || o.shipment.trackingNumber) && (
          <>
            {" "}
            {o.shipment.carrier}{" "}
            {o.shipment.trackingUrl ? <a href={o.shipment.trackingUrl}>{o.shipment.trackingNumber}</a> : o.shipment.trackingNumber}
          </>
        )}
      </p>
      <div className="split">
        <div>
          <ul className="lines">
            {o.items.map((i) => (
              <li key={i.id}>
                <div>
                  {i.quantity} x {i.title}
                  <LineDetails metadata={i.metadata} />
                </div>
                <span>{money(i.unitPrice * i.quantity)}</span>
              </li>
            ))}
          </ul>
          {o.downloads.length > 0 && (
            <>
              <h2>Your files</h2>
              <ul className="lines">
                {o.downloads.map((d) => (
                  <li key={d.id}>
                    <div>
                      {d.filename}
                      <p className="detail">
                        {d.remaining} downloads left, until {day(d.expiresAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="button plain"
                      disabled={download.isPending || d.remaining === 0}
                      onClick={async () => {
                        const file = await download.mutate(d.id);
                        if (file) saveFile(file, d.filename);
                      }}
                    >
                      Download
                    </button>
                  </li>
                ))}
              </ul>
              <Problem error={download.error} />
            </>
          )}
          {o.returns.length > 0 && <h2>Returns</h2>}
          {o.returns.map((r) => (
            <section key={r.id} className="order" aria-label={`Return ${r.number}`}>
              <h3>{RETURNS[r.status]}</h3>
              <p>{r.items.map((i) => `${i.quantity} x ${i.title}`).join(", ")}</p>
              {r.staffNote && <p>We wrote: {r.staffNote}</p>}
              {r.refundAmount !== null && <p>{money(r.refundAmount)}</p>}
              {cancelReturn && r.status === "requested" && (
                <button type="button" className="text" onClick={() => cancelReturn(r.id)}>
                  Withdraw the request
                </button>
              )}
            </section>
          ))}
          {canReturn && (
            <details>
              <summary>Send something back</summary>
              <form
                className="fields narrow"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const form = new FormData(e.currentTarget);
                  const items = returnable
                    .map((i) => ({ orderItemId: i.id, quantity: Number(form.get(i.id)) }))
                    .filter((i) => i.quantity > 0);
                  await requestReturn.mutate({ items, reason: text(form, "reason") });
                }}
              >
                {returnable.map((i) => (
                  <label key={i.id} className="wide">
                    How many of {i.title}
                    <select name={i.id} defaultValue={returnable.length === 1 ? 1 : 0}>
                      {Array.from({ length: i.quantity - (taken.get(i.id) ?? 0) + 1 }, (_, n) => (
                        <option key={`${i.id}-${n}`}>{n}</option>
                      ))}
                    </select>
                  </label>
                ))}
                <label className="wide">
                  What is wrong with it <textarea name="reason" required rows={2} maxLength={1000} />
                </label>
                <button type="submit" className="button" disabled={requestReturn.isPending}>
                  Ask for a return
                </button>
                <Problem error={requestReturn.error} />
              </form>
            </details>
          )}
        </div>
        <aside>
          <dl className="totals">
            {row("Subtotal", o.subtotal)}
            {o.discounts.filter((d) => d.amount > 0).map((d) => row(d.label, -d.amount))}
            {o.requiresShipping && row("Shipping", o.shipping)}
            {o.taxLines.map((t) => row(t.name, t.amount, `tax-${t.name}-${t.rateBps}`))}
            {row("Total", o.total)}
          </dl>
          {o.payments
            .filter((p) => p.status === "succeeded")
            .map((p) => (
              <p key={p.id}>
                {money(p.amount)} paid with{" "}
                {p.giftCardHint ? `the gift card ending in ${p.giftCardHint}` : paymentName(p.provider).toLowerCase()}
              </p>
            ))}
          {o.amountDue > 0 && <p>{money(o.amountDue)} to pay in cash when it arrives</p>}
          {o.refunded > 0 && <p>{money(o.refunded)} refunded</p>}
          {o.refundPending > 0 && <p>{money(o.refundPending)} is on its way back to you</p>}
          {o.shippingAddress && (
            <p>
              Sent to {o.shippingAddress.name}, {o.shippingAddress.line1}, {o.shippingAddress.postalCode} {o.shippingAddress.city}
            </p>
          )}
          <button type="button" className="button plain" disabled={invoice.isPending} onClick={async () => setPage(await invoice.mutate())}>
            Invoice
          </button>
          <Problem error={invoice.error} />
          {signedIn && o.fulfillmentStatus !== "unfulfilled" && (
            <p>
              <Link href="/shop">Tell others about it</Link>: open the piece in the shop and write a review.
            </p>
          )}
        </aside>
      </div>
      {page && <Printable html={page} title={`Invoice ${o.number}`} onClose={() => setPage(undefined)} />}
    </>
  );
}
