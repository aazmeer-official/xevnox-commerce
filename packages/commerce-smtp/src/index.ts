import { definePlugin, type EmailProvider, senderFor } from "@xevnox/commerce-server";
import nodemailer, { type Transporter } from "nodemailer";
import { z } from "zod";

export interface SmtpOptions {
  host: string;
  port: number;
  /** true for port 465. Other ports start unencrypted and switch with STARTTLS, which is then required unless allowInsecure is set. */
  secure?: boolean;
  user?: string;
  password?: string;
  /** For example "Shop <orders@example.com>". The name of the store replaces the name here. */
  from: string;
  /** Only for a mail server on the same machine. Without it, a server that cannot encrypt is refused. */
  allowInsecure?: boolean;
  /** Certificate (PEM) of a company's own authority, for internal mail servers. */
  ca?: string;
}
export function smtpEmail(o: SmtpOptions): EmailProvider & { close(): void } {
  const secure = o.secure ?? o.port === 465;
  const transport: Transporter = nodemailer.createTransport({
    host: o.host,
    port: o.port,
    secure,
    requireTLS: !secure && !o.allowInsecure,
    ignoreTLS: !secure && o.allowInsecure,
    auth: o.user ? { user: o.user, pass: o.password ?? "" } : undefined,
    tls: o.ca ? { ca: o.ca } : undefined,
    pool: true,
    maxConnections: 3,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return {
    async send(m, idempotencyKey) {
      // SMTP cannot recognise repeats. The fixed Message-ID lets most mailboxes show a repeated email once.
      const domain = o.from.match(/@([^>\s]+)/)?.[1] ?? "localhost";
      await transport.sendMail({
        from: senderFor(o.from, m.fromName),
        to: m.to,
        subject: m.subject,
        text: m.text,
        html: m.html,
        messageId: `<${idempotencyKey}@${domain}>`,
      });
    },
    close: () => transport.close(),
  };
}

const open = new Set<{ close(): void }>();
export const smtpPlugin = definePlugin({
  name: "smtp",
  version: "0.2.0",
  description: "Sends emails through an SMTP server",
  permissions: ["email"],
  config: z
    .object({
      host: z.string().min(1),
      port: z.number().int().min(1).max(65535),
      secure: z.boolean().optional(),
      user: z.string().optional(),
      password: z.string().optional(),
      from: z.string().regex(/\S+@\S+/, "must contain an email address"),
      allowInsecure: z.boolean().optional(),
      ca: z.string().optional(),
    })
    .strict(),
  setup(context, config) {
    const provider = smtpEmail(config);
    open.add(provider);
    context.setEmailProvider(provider);
  },
  close() {
    for (const p of open) p.close();
    open.clear();
  },
});
