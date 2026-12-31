import { many, type Pool, type Q } from "./db.js";
import { formatAmount as money } from "./money.js";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}
export interface EmailProvider {
  send(message: EmailMessage, idempotencyKey: string): Promise<void>;
}

const link = (d: any, path: string) => (d.url ? `${d.url.replace(/\/$/, "")}/${path}?token=${d.token}` : `Token: ${d.token}`);
const templates = {
  verify_email: (d: any) => [`Verify your email for ${d.store}`, `Confirm your address:\n${link(d, "verify-email")}\nValid for 24 hours.`],
  password_reset: (d: any) => [
    `Reset your ${d.store} password`,
    `${link(d, "reset-password")}\nValid for 1 hour. Ignore this if you did not ask.`,
  ],
  order_confirmed: (d: any) => [`Order #${d.number} confirmed`, `We received your payment of ${money(d.total, d.currency)}.`],
  order_shipped: (d: any) => [
    `Order #${d.number} has shipped`,
    ["Your order is on the way.", d.carrier && `Carrier: ${d.carrier}`, d.tracking && `Tracking number: ${d.tracking}`, d.trackingUrl]
      .filter(Boolean)
      .join("\n"),
  ],
  order_delivered: (d: any) => [`Order #${d.number} was delivered`, "Thank you for your order."],
  order_cancelled: (d: any) => [`Order #${d.number} was cancelled`, "Any refund is confirmed separately."],
  refund: (d: any) => ["Your refund was processed", `Refunded: ${money(d.amount, d.currency)}.`],
} as const;
export type Template = keyof typeof templates;

/** Queue inside the caller's transaction, so an email exists only if the change it describes was committed. */
export async function enqueue(q: Q, storeId: string, to: string, template: Template, data: object, dedupeKey: string) {
  if (to.endsWith(".invalid")) return; // Deleted account.
  await q.query(
    `INSERT INTO emails (store_id,recipient,template,data,dedupe_key)
    SELECT $1,$2,$3,$4::jsonb || jsonb_build_object('store', name, 'url', storefront_url),$5 FROM stores WHERE id=$1
    ON CONFLICT (store_id,dedupe_key) DO NOTHING`,
    [storeId, to, template, JSON.stringify(data), dedupeKey],
  );
}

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
      const [subject, text] = templates[e.template as Template](e.data);
      await provider.send({ to: e.recipient, subject: subject!, text: text! }, `xevnox-email-${e.store_id}-${e.id}`);
      // Drop the data: it may contain a live reset token.
      await pool.query("UPDATE emails SET status='sent', data='{}' WHERE id=$1", [e.id]);
      sent++;
    } catch (error) {
      console.error("email failed", e.id, (error as Error).message);
      await pool.query(
        `UPDATE emails SET status=CASE WHEN attempts >= 5 THEN 'failed' ELSE 'queued' END,
        data=CASE WHEN attempts >= 5 THEN '{}'::jsonb ELSE data END,
        next_attempt_at=now() + (interval '1 minute' * power(2, attempts - 1)) WHERE id=$1`,
        [e.id],
      );
    }
  }
  return sent;
}

/** Development only: prints the whole message, including tokens. */
export const consoleEmail: EmailProvider = {
  async send(m) {
    console.log(`\n--- email to ${m.to} ---\n${m.subject}\n${m.text}\n---`);
  },
};
export function resendEmail(o: { apiKey: string; from: string; fetch?: typeof fetch }): EmailProvider {
  return {
    async send(m, key) {
      const res = await (o.fetch ?? fetch)("https://api.resend.com/emails", {
        method: "POST",
        signal: AbortSignal.timeout(10_000),
        headers: { authorization: `Bearer ${o.apiKey}`, "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify({ from: o.from, to: [m.to], subject: m.subject, text: m.text }),
      });
      if (!res.ok) throw new Error(`Resend responded ${res.status}`);
    },
  };
}
