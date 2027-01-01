import { formatMoney, type Return, type TrackedOrder, useGuestOrder, useOrder } from "@xevnox/commerce-react";
import { useState } from "react";
import { day, Printable, Problem, read, saveFile } from "./forms";
import { paymentName } from "./payment";

export const orderState = (o: Pick<TrackedOrder, "status" | "fulfillmentStatus" | "requiresShipping">) =>
  o.status === "cancelled"
    ? "Cancelled"
    : o.status === "cancelling"
      ? "Being cancelled"
      : !o.requiresShipping
        ? "Sent by email"
        : { unfulfilled: "Being packed", shipped: "Shipped", delivered: "Delivered" }[o.fulfillmentStatus];
const RETURNS: Record<Return["status"], string> = {
  requested: "Waiting for our answer",
  approved: "Accepted, please send it back",
  rejected: "Not accepted",
  cancelled: "Withdrawn",
  received: "Arrived, refund follows",
  refunded: "Refunded",
};

export function AccountOrderPage({ id }: { id: string }) {
  const source = useOrder(id);
  return <OrderSheet {...source} cancelReturn={source.cancelReturn.mutate} />;
}
/** For guests: the token from the email opens this one order and nothing else. */
export function TrackPage({ token }: { token: string }) {
  const source = useGuestOrder(token || undefined);
  if (!token)
    return (
      <>
        <h1>Find your order</h1>
        <p>Open the link in your order email. It leads straight to the order.</p>
      </>
    );
  return <OrderSheet {...source} />;
}

type Props = Pick<ReturnType<typeof useGuestOrder>, "error" | "isLoading" | "requestReturn" | "download" | "invoice"> & {
  order: TrackedOrder | undefined;
  cancelReturn?(id: string): void;
};
function OrderSheet({ order: o, isLoading, error, requestReturn, download, invoice, cancelReturn }: Props) {
  const [page, setPage] = useState<string>();
  if (isLoading) return <p>Loading</p>;
  if (!o)
    return (
      <>
        <h1>We cannot find this order</h1>
        <p>{error?.message}</p>
      </>
    );
  const money = (v: number) => formatMoney(v, o.currency);
  const sent = new Map<string, number>();
  for (const r of o.returns)
    if (r.status !== "rejected" && r.status !== "cancelled")
      for (const i of r.items) sent.set(i.orderItemId, (sent.get(i.orderItemId) ?? 0) + i.quantity);
  const left = o.items.map((i) => ({ ...i, left: i.requiresShipping ? i.quantity - (sent.get(i.id) ?? 0) : 0 })).filter((i) => i.left > 0);
  const row = (label: string, value: string, key = label) => (
    <tr key={key}>
      <th scope="row">{label}</th>
      <td>{value}</td>
    </tr>
  );
  return (
    <>
      <h1>Order #{o.number}</h1>
      <div className="columns">
        <section>
          <table className="list">
            <thead>
              <tr>
                <th scope="col">Equipment</th>
                <th scope="col">Quantity</th>
                <th scope="col" className="num">
                  Price
                </th>
              </tr>
            </thead>
            <tbody>
              {o.items.map((i) => (
                <tr key={i.id}>
                  <th scope="row">
                    {i.title}
                    {Object.values(i.metadata).map((v) => (
                      <small key={v}>{v}</small>
                    ))}
                  </th>
                  <td>{i.quantity}</td>
                  <td className="num">{money(i.unitPrice * i.quantity)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {o.downloads.map((d) => (
            <p key={d.id}>
              {d.filename}, {d.remaining} downloads left{" "}
              <button
                type="button"
                disabled={d.remaining === 0 || download.isPending}
                onClick={async () => {
                  const file = await download.mutate(d.id);
                  if (file) saveFile(file, d.filename);
                }}
              >
                Download
              </button>
            </p>
          ))}
          {o.returns.map((r) => (
            <section key={r.id} aria-label={`Return ${r.number}`}>
              <h2>Return {r.number}</h2>
              <p>
                {r.items.map((i) => `${i.quantity} x ${i.title}`).join(", ")}. {RETURNS[r.status]}
                {r.refundAmount !== null && ` (${money(r.refundAmount)})`}.
              </p>
              {r.staffNote && <p>We wrote: {r.staffNote}</p>}
              {cancelReturn && r.status === "requested" && (
                <button type="button" className="plain" onClick={() => cancelReturn(r.id)}>
                  Withdraw the request
                </button>
              )}
            </section>
          ))}
          {left.length > 0 && o.fulfillmentStatus !== "unfulfilled" && o.status !== "cancelled" && (
            <details>
              <summary>Return something</summary>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const { reason = "", ...counts } = read(e.currentTarget);
                  const items = left.map((i) => ({ orderItemId: i.id, quantity: Number(counts[i.id] ?? 0) })).filter((i) => i.quantity > 0);
                  await requestReturn.mutate({ items, reason });
                }}
              >
                {left.map((i) => (
                  <label key={i.id}>
                    How many: {i.title}
                    <input name={i.id} type="number" min={0} max={i.left} defaultValue={left.length === 1 ? 1 : 0} />
                  </label>
                ))}
                <label>
                  What is wrong
                  <textarea name="reason" required rows={3} maxLength={1000} />
                </label>
                <button type="submit" disabled={requestReturn.isPending}>
                  Ask for a return
                </button>
                <Problem error={requestReturn.error} />
              </form>
            </details>
          )}
        </section>
        <table className="specs">
          <caption>{orderState(o)}</caption>
          <tbody>
            {row("Ordered", day(o.createdAt))}
            {o.shipment?.carrier && row("Carrier", o.shipment.carrier)}
            {o.shipment?.trackingNumber && row("Tracking", o.shipment.trackingNumber)}
            {o.shippingAddress && row("To", `${o.shippingAddress.name}, ${o.shippingAddress.city}`)}
            {row("Equipment", money(o.subtotal))}
            {o.discounts.filter((d) => d.amount > 0).map((d) => row(d.label, money(-d.amount)))}
            {o.requiresShipping && row("Shipping", money(o.shipping))}
            {o.taxLines.map((t) => row(t.name, money(t.amount), `tax-${t.name}-${t.rateBps}`))}
            {o.payments
              .filter((p) => p.status === "succeeded")
              .map((p) =>
                row(p.giftCardHint ? `Gift card ${p.giftCardHint}` : paymentName(p.provider).split(":")[0]!, money(p.amount), p.id),
              )}
            {o.amountDue > 0 && row("To pay in cash when it arrives", money(o.amountDue))}
            {o.refunded > 0 && row("Refunded", money(o.refunded))}
            {o.refundPending > 0 && row("Refund on its way", money(o.refundPending))}
            <tr className="sum">
              <th scope="row">Total</th>
              <td>{money(o.total)}</td>
            </tr>
            <tr>
              <th scope="row">
                <button type="button" className="plain" disabled={invoice.isPending} onClick={async () => setPage(await invoice.mutate())}>
                  Invoice
                </button>
              </th>
              <td />
            </tr>
          </tbody>
        </table>
      </div>
      <Problem error={invoice.error ?? download.error} />
      {page && (
        <Printable html={page} title={`Invoice ${o.number}`}>
          <button type="button" className="plain" onClick={() => setPage(undefined)}>
            Close
          </button>
        </Printable>
      )}
    </>
  );
}
