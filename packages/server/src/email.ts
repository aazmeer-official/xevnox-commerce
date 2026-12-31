import { many, tx, type Pool, type Q } from "./db.js";

export interface EmailMessage { to: string; subject: string; text: string }
export interface EmailProvider { send(message: EmailMessage, idempotencyKey: string): Promise<void> }

const money = (v: number, currency: string) => `${(v / 100).toFixed(2)} ${currency.toUpperCase()}`;
const link = (d: any, path: string) => (d.url ? `${d.url.replace(/\/$/, "")}/${path}?token=${d.token}` : `Token: ${d.token}`);
const templates = {
  verify_email: (d: any) => [`Verify your email for ${d.store}`, `Confirm your address:\n${link(d, "verify-email")}\nValid for 24 hours.`],
  password_reset: (d: any) => [`Reset your ${d.store} password`, `${link(d, "reset-password")}\nValid for 1 hour. Ignore this if you did not ask.`],
  order_confirmed: (d: any) => [`Order #${d.number} confirmed`, `We received your payment of ${money(d.total, d.currency)}.`],
  order_shipped: (d: any) => [`Order #${d.number} has shipped`, d.tracking ? `Tracking number: ${d.tracking}` : "Your order is on the way."],
  order_delivered: (d: any) => [`Order #${d.number} was delivered`, "Thank you for your order."],
  order_cancelled: (d: any) => [`Order #${d.number} was cancelled`, "Any refund is confirmed separately."],
  refund: (d: any) => ["Your refund was processed", `Refunded: ${money(d.amount, d.currency)}.`],
} as const;
export type Template = keyof typeof templates;

/** Queue inside the caller's transaction, so an email exists only if the change it describes was committed. */
export async function enqueue(q: Q, storeId: string, to: string, template: Template, data: object, dedupeKey: string) {
  await q.query(`INSERT INTO emails (store_id,recipient,template,data,dedupe_key)
    SELECT $1,$2,$3,$4::jsonb || jsonb_build_object('store', name, 'url', storefront_url),$5 FROM stores WHERE id=$1
    ON CONFLICT (store_id,dedupe_key) DO NOTHING`, [storeId, to, template, JSON.stringify(data), dedupeKey]);
}

/** Delivers due emails. SKIP LOCKED lets several server instances run this safely. */
export async function deliverDue(pool: Pool, provider: EmailProvider): Promise<number> {
  return tx(pool, async (c) => {
    const due = await many(c, `SELECT * FROM emails WHERE status='queued' AND next_attempt_at <= now()
      ORDER BY id LIMIT 10 FOR UPDATE SKIP LOCKED`);
    let sent = 0;
    for (const e of due) {
      const [subject, text] = templates[e.template as Template](e.data);
      try {
        await provider.send({ to: e.recipient, subject: subject!, text: text! }, `xevnox-email-${e.store_id}-${e.id}`);
        // Drop the data: it may contain a live reset token.
        await c.query("UPDATE emails SET status='sent', data='{}', attempts=attempts+1 WHERE id=$1", [e.id]);
        sent++;
      } catch (error) {
        console.error("email failed", e.id, (error as Error).message);
        await c.query(`UPDATE emails SET attempts=attempts+1, status=CASE WHEN attempts >= 4 THEN 'failed' ELSE 'queued' END,
          data=CASE WHEN attempts >= 4 THEN '{}'::jsonb ELSE data END,
          next_attempt_at=now() + (interval '1 minute' * power(2, attempts)) WHERE id=$1`, [e.id]);
      }
    }
    return sent;
  });
}

/** Development only: prints the whole message, including tokens. */
export const consoleEmail: EmailProvider = {
  async send(m) { console.log(`\n--- email to ${m.to} ---\n${m.subject}\n${m.text}\n---`); },
};
export function resendEmail(o: { apiKey: string; from: string; fetch?: typeof fetch }): EmailProvider {
  return {
    async send(m, key) {
      const res = await (o.fetch ?? fetch)("https://api.resend.com/emails", {
        method: "POST", signal: AbortSignal.timeout(10_000),
        headers: { authorization: `Bearer ${o.apiKey}`, "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify({ from: o.from, to: [m.to], subject: m.subject, text: m.text }),
      });
      if (!res.ok) throw new Error(`Resend responded ${res.status}`);
    },
  };
}
