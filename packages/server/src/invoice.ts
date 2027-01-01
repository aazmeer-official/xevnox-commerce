import { one, type Q } from "./db.js";
import { formatAmount } from "./money.js";
import { getOrder } from "./orders.js";

const escapeHtml = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
/**
 * A printable page; every browser can save it as a PDF. It repeats what was charged and adds nothing.
 * Whether it meets the rules for tax invoices in a country is for the store to check.
 */
export async function invoiceHtml(q: Q, storeId: string, orderId: string, customerId: string | null = null): Promise<string> {
  const o = await getOrder(q, storeId, orderId, customerId);
  const store = (await one(q, "SELECT name, invoice_details, tax_inclusive, timezone FROM stores WHERE id=$1", [storeId]))!;
  const money = (n: number) => escapeHtml(formatAmount(n, o.currency));
  const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: store.timezone }).format(o.createdAt);
  const block = (title: string, a: any) =>
    a
      ? `<div><h2>${title}</h2><p>${[a.name, a.line1, a.line2, [a.postalCode, a.city].filter(Boolean).join(" "), a.region, a.country, a.phone].filter(Boolean).map(escapeHtml).join("<br>")}</p></div>`
      : "";
  const line = (label: string, amount: string, strong = false) =>
    `<tr${strong ? ' class="total"' : ""}><td colspan="3">${escapeHtml(label)}</td><td>${amount}</td></tr>`;
  const names: Record<string, string> = {
    gift_card: "Gift card",
    bank_transfer: "Bank transfer",
    cash_on_delivery: "Cash on delivery",
    mock: "Test payment",
  };
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Invoice ${escapeHtml(o.number)}</title><style>
body{font:15px/1.5 system-ui,Arial,sans-serif;color:#1a1a1a;max-width:760px;margin:40px auto;padding:0 20px}header{display:flex;justify-content:space-between;gap:24px;flex-wrap:wrap;margin-bottom:32px}h1{font-size:26px;margin:0}h2{font-size:14px;margin:0 0 4px;color:#555}
p{margin:0}.addresses{display:flex;gap:48px;flex-wrap:wrap;margin-bottom:28px}table{width:100%;border-collapse:collapse}th,td{padding:8px 0;text-align:left;border-bottom:1px solid #ddd;vertical-align:top}th:nth-child(n+2),td:last-child,tbody td:nth-child(n+2){text-align:right;padding-left:16px;white-space:nowrap}
tfoot td{border:0;padding:4px 0}tfoot .total td{font-weight:700;border-top:2px solid #1a1a1a;padding-top:8px}.details{white-space:pre-line}footer{margin-top:32px;color:#555}@media print{body{margin:0}}</style></head><body>
<header><div><h1>Invoice ${escapeHtml(o.number)}</h1><p>${escapeHtml(date)}</p></div><p class="details"><strong>${escapeHtml(store.name)}</strong>\n${escapeHtml(store.invoice_details)}</p></header>
<div class="addresses">${block("Billed to", o.billingAddress)}${block("Shipped to", o.shippingAddress)}<div><h2>Email</h2><p>${escapeHtml(o.email)}</p></div></div>
<table><thead><tr><th>Item</th><th>Quantity</th><th>Price</th><th>Amount</th></tr></thead><tbody>${o.items.map((i: any) => `<tr><td>${escapeHtml(i.title)}<br><small>${escapeHtml(i.sku)}</small></td><td>${i.quantity}</td><td>${money(i.unitPrice)}</td><td>${money(i.unitPrice * i.quantity)}</td></tr>`).join("")}</tbody>
<tfoot>${line("Goods", money(o.subtotal))}${o.discounts
    .filter((d: any) => d.amount > 0)
    .map((d: any) => line(d.label, `-${money(d.amount)}`))
    .join("")}${o.requiresShipping ? line(o.shippingLabel ? `Shipping (${o.shippingLabel})` : "Shipping", money(o.shipping)) : ""}
${o.taxLines.map((t: any) => line(`${store.tax_inclusive ? "Included " : ""}${t.name}${t.rateBps ? ` ${t.rateBps / 100}%` : ""}${t.shipping ? " on shipping" : ""}`, money(t.amount))).join("")}${line("Total", money(o.total), true)}
${o.payments
  .filter((p: any) => p.status !== "cancelled")
  .map((p: any) =>
    line(
      `${p.status === "pending" ? "To pay" : "Paid"}: ${names[p.provider] ?? p.provider}${p.giftCardHint ? ` ending ${p.giftCardHint}` : ""}`,
      money(p.amount),
    ),
  )
  .join("")}${o.refunded ? line("Refunded", `-${money(o.refunded)}`) : ""}</tfoot></table>
${o.status === "cancelled" ? "<footer>This order was cancelled.</footer>" : ""}</body></html>`;
}
