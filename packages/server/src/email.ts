import { many, one, type Pool, type Q } from "./db.js";
import { reasonOf } from "./errors.js";
import { formatAmount as money } from "./money.js";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  fromName?: string;
}
/** One server can run several stores. The address stays what the mail service has verified, and the name in front of it becomes the store's. */
export function senderFor(from: string, name: string | undefined): string {
  if (!name) return from;
  const address = from.match(/<([^<>]+)>\s*$/)?.[1] ?? from.trim();
  return `"${name.replace(/[\r\n"\\]/g, " ").trim()}" <${address}>`;
}
export interface EmailProvider {
  send(message: EmailMessage, idempotencyKey: string): Promise<void>;
}

/** A template returns plain content. The layout below turns it into text and HTML, so no template can forget to escape a value. */
interface Content {
  subject: string;
  lines: (string | false | null | undefined)[];
  action?: { label: string; url: string };
  code?: string;
}
const link = (d: any, path: string) => (d.url ? `${d.url.replace(/\/$/, "")}/${path}?token=${d.token}` : null);
const withToken = (d: any, path: string, label: string) => {
  const url = link(d, path);
  return url ? { action: { label, url } } : { code: d.token };
};
const track = (d: any) => (d.token && link(d, "track") ? { action: { label: "Track your order", url: link(d, "track")! } } : {});

const templates = {
  verify_email: (d: any): Content => ({
    subject: `Verify your email for ${d.store}`,
    lines: ["Confirm that this is your address. The link is valid for 24 hours."],
    ...withToken(d, "verify-email", "Verify email"),
  }),
  password_reset: (d: any): Content => ({
    subject: `Reset your ${d.store} password`,
    lines: ["Choose a new password. The link is valid for 1 hour. Ignore this email if you did not ask for it."],
    ...withToken(d, "reset-password", "Choose a new password"),
  }),
  /** The secret comes after the "#", so no server and no log ever sees it. */
  staff_password_reset: (d: any): Content => ({
    subject: `Your dashboard password for ${d.store}`,
    lines: [
      "Choose a new password. The link is valid for 1 hour and works once. Ignore this email if you did not ask for it: your old password stays.",
    ],
    ...(d.server
      ? { action: { label: "Choose a new password", url: `${d.server.replace(/\/$/, "")}/admin#reset/${d.token}` } }
      : { code: d.token }),
  }),
  order_confirmed: (d: any): Content => ({
    subject: `Order #${d.number} confirmed`,
    lines: [
      ...(d.due
        ? [
            d.due < d.total && `We received ${money(d.total - d.due, d.currency)}.`,
            `Please have ${money(d.due, d.currency)} ready in cash when your parcel arrives.`,
          ]
        : [`We received your payment of ${money(d.total, d.currency)}.`]),
      ...(d.items ?? []),
      ...(d.downloads ?? []).map((f: any) => `Download ${f.filename}: ${f.url}`),
    ],
    ...track(d),
  }),
  payment_instructions: (d: any): Content => ({
    subject: `How to pay for your order at ${d.store}`,
    lines: [
      `Pay ${money(d.amount, d.currency)} before ${d.until}.`,
      `Reference, please give it with the payment: ${d.reference}`,
      ...d.details.map((x: any) => `${x.label}: ${x.value}`),
      "Your items are reserved until then. We confirm the order when the money arrives.",
    ],
  }),
  payment_failed: (d: any): Content => ({
    subject: `Your payment to ${d.store} did not go through`,
    lines: [
      `The payment of ${money(d.amount, d.currency)} was declined. No money was taken.`,
      "Your items stay reserved for a short while, so you can go back to the checkout and try again.",
    ],
  }),
  order_shipped: (d: any): Content => ({
    subject: `Order #${d.number} has shipped`,
    lines: [
      "Your order is on the way.",
      d.due && `Please have ${money(d.due, d.currency)} ready in cash for the courier.`,
      d.carrier && `Carrier: ${d.carrier}`,
      d.tracking && `Tracking number: ${d.tracking}`,
      d.trackingUrl,
    ],
    ...track(d),
  }),
  order_delivered: (d: any): Content => ({
    subject: `Order #${d.number} was delivered`,
    lines: ["Thank you for your order."],
    ...track(d),
  }),
  order_cancelled: (d: any): Content => ({
    subject: `Order #${d.number} was cancelled`,
    lines: [
      d.nothingPaid ? "You have not paid anything for it." : "Anything you paid is returned to you. We confirm each refund separately.",
    ],
  }),
  refund: (d: any): Content => ({
    subject: "Your refund was processed",
    lines: [
      `Refunded: ${money(d.amount, d.currency)}.`,
      d.toGiftCard ? "The amount is back on your gift card." : "Banks can take a few days to show it on your statement.",
    ],
  }),
  gift_card: (d: any): Content => ({
    subject: `A gift card for ${d.store}`,
    lines: [
      d.name && `Hello ${d.name},`,
      `You have a gift card worth ${money(d.amount, d.currency)}.`,
      d.message,
      d.until && `Valid until ${d.until}.`,
      "Enter this code at the checkout. Keep it safe: whoever has the code can spend it.",
    ],
    code: d.code,
    ...(d.url && { action: { label: `Visit ${d.store}`, url: d.url } }),
  }),
  return_update: (d: any): Content => ({ subject: `Return #${d.number}: ${d.title}`, lines: [d.text, d.note] }),
  // ---- To the store ----
  low_stock: (d: any): Content => ({ subject: `Low stock: ${d.title}`, lines: [`${d.title} (${d.sku}) has ${d.available} left.`] }),
  refund_failed: (d: any): Content => ({
    subject: `A refund for order #${d.number ?? "?"} failed`,
    lines: [
      `The refund of ${money(d.amount, d.currency)} did not go through: ${d.reason}.`,
      "The order has not been changed. Open it in the dashboard to try again or to refund in another way.",
    ],
  }),
  payment_review: (d: any): Content => ({ subject: "A payment needs your attention", lines: [d.text] }),
  return_requested: (d: any): Content => ({
    subject: `Return #${d.number} requested for order #${d.order}`,
    lines: [`Reason: ${d.reason}`, "Open Returns in the dashboard to approve or reject it."],
  }),
  webhook_failed: (d: any): Content => ({
    subject: d.turnedOff ? "A webhook was turned off" : "A webhook is failing",
    lines: [
      `${d.endpoint}`,
      `Last error: ${d.error}`,
      d.turnedOff
        ? "It failed too often in a row, so we stopped sending. Turn it on again in the dashboard once it works."
        : "We could not deliver an event after several attempts. You can send it again from the dashboard.",
    ],
  }),
} as const;
export type Template = keyof typeof templates;

const escapeHtml = (v: string) => v.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
export function renderEmail(template: Template, data: any): Omit<EmailMessage, "to"> {
  const c = templates[template](data);
  const lines = c.lines.filter((l): l is string => !!l);
  const text = [...lines, c.code && `\n${c.code}\n`, c.action && `${c.action.label}: ${c.action.url}`, `\n${data.store}`]
    .filter(Boolean)
    .join("\n");
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f4f4f4;font:16px/1.5 Arial,sans-serif;color:#222">
<table role="presentation" width="100%" style="max-width:560px;margin:auto;background:#fff"><tr><td style="padding:28px">
<p style="margin:0 0 20px;font-weight:bold">${escapeHtml(data.store)}</p><h1 style="font-size:22px;line-height:1.3;margin:0 0 16px">${escapeHtml(c.subject)}</h1>
${lines.map((l) => `<p style="margin:0 0 12px">${/^https?:\/\//.test(l) ? `<a href="${escapeHtml(l)}">${escapeHtml(l)}</a>` : escapeHtml(l)}</p>`).join("\n")}
${c.code ? `<p style="margin:20px 0;padding:14px;background:#f4f4f4;font:bold 20px monospace;letter-spacing:1px;word-break:break-all">${escapeHtml(c.code)}</p>` : ""}
${c.action ? `<p style="margin:24px 0 0"><a href="${escapeHtml(c.action.url)}" style="display:inline-block;padding:12px 20px;background:#222;color:#fff;text-decoration:none">${escapeHtml(c.action.label)}</a></p>` : ""}
</td></tr></table></body></html>`;
  return { subject: c.subject, text, html, fromName: data.store };
}

/** Stands in the orders and checkouts of a customer who has deleted the account. */
export const DELETED_EMAIL = "deleted@account.invalid";
/** Queue inside the caller's transaction, so an email exists only if the change it describes was committed. */
export async function enqueue(q: Q, storeId: string, to: string, template: Template, data: object, dedupeKey: string) {
  if (to.endsWith(".invalid")) return; // Reserved for addresses that do not exist, like the one above.
  await q.query(
    `INSERT INTO emails (store_id,recipient,template,data,dedupe_key)
    SELECT $1,$2,$3,$4::jsonb || jsonb_build_object('store', name, 'url', storefront_url),$5 FROM stores WHERE id=$1
    ON CONFLICT (store_id,dedupe_key) DO NOTHING`,
    [storeId, to, template, JSON.stringify(data), dedupeKey],
  );
}
/** Tells the people who run the store: the address for alerts or, until one is set, every owner. Money problems must never go unnoticed. */
export async function alertStore(q: Q, storeId: string, template: Template, data: object, dedupeKey: string) {
  const store = await one(q, "SELECT alert_email FROM stores WHERE id=$1", [storeId]);
  if (store?.alert_email) return enqueue(q, storeId, store.alert_email, template, data, dedupeKey);
  for (const { email } of await many(q, "SELECT email FROM admin_users WHERE store_id=$1 AND role='owner' ORDER BY email", [storeId]))
    await enqueue(q, storeId, email, template, data, `${dedupeKey}:${email}`);
}

export const MAX_EMAIL_ATTEMPTS = 5;
/** Claims due emails with a short lease, commits, then sends. No transaction is held open during network calls. */
export async function deliverDue(pool: Pool, provider: EmailProvider): Promise<number> {
  const due = await many(
    pool,
    `UPDATE emails SET attempts=attempts+1, next_attempt_at=now() + interval '2 minutes'
    WHERE id IN (SELECT id FROM emails WHERE status='queued' AND next_attempt_at <= now() ORDER BY id LIMIT 10 FOR UPDATE SKIP LOCKED) RETURNING *`,
  );
  let sent = 0;
  for (const e of due.sort((a, b) => a.id - b.id)) {
    try {
      await provider.send({ to: e.recipient, ...renderEmail(e.template, e.data) }, `xevnox-email-${e.store_id}-${e.id}`);
      // Drop the data: it may contain a live reset token or a gift card code.
      await pool.query("UPDATE emails SET status='sent', data='{}', sent_at=now(), last_error=NULL WHERE id=$1", [e.id]);
      sent++;
    } catch (error) {
      console.error("email failed", e.id, reasonOf(error));
      await pool.query(
        `UPDATE emails SET status=CASE WHEN attempts >= $2 THEN 'failed' ELSE 'queued' END,
        data=CASE WHEN attempts >= $2 THEN '{}'::jsonb ELSE data END,
        last_error=$3, next_attempt_at=now() + (interval '1 minute' * power(2, attempts - 1)) WHERE id=$1`,
        [e.id, MAX_EMAIL_ATTEMPTS, reasonOf(error).slice(0, 300)],
      );
    }
  }
  return sent;
}

/** What was sent to whom, newest first. The contents are not kept, because they can hold links that open an account. */
export const listEmails = (q: Q, storeId: string, f: { status?: string; search?: string; limit: number; offset: number }) =>
  many(
    q,
    `SELECT id, recipient, template, status, attempts, last_error AS "lastError", created_at AS "createdAt", sent_at AS "sentAt" FROM emails
    WHERE store_id=$1 AND ($2::text IS NULL OR status=$2) AND ($3::text IS NULL OR strpos(lower(recipient), lower($3)) > 0) ORDER BY id DESC LIMIT $4 OFFSET $5`,
    [storeId, f.status ?? null, f.search ?? null, f.limit, f.offset],
  );

/** Development only: prints the whole message, including tokens. */
export const consoleEmail: EmailProvider = {
  async send(m) {
    console.log(`\n--- email to ${m.to} ---\n${m.subject}\n${m.text}\n---`);
  },
};
/** https://resend.com/docs/api-reference/emails/send-email */
export function resendEmail(o: { apiKey: string; from: string; fetch?: typeof fetch; url?: string }): EmailProvider {
  return {
    async send(m, key) {
      const res = await (o.fetch ?? fetch)(o.url ?? "https://api.resend.com/emails", {
        method: "POST",
        signal: AbortSignal.timeout(10_000),
        headers: { authorization: `Bearer ${o.apiKey}`, "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify({ from: senderFor(o.from, m.fromName), to: [m.to], subject: m.subject, text: m.text, html: m.html }),
      });
      if (!res.ok) {
        const detail = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new Error(`Resend responded ${res.status}${detail?.message ? `: ${detail.message}` : ""}`);
      }
    },
  };
}
