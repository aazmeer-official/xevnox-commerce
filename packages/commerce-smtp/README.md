# @xevnox/commerce-smtp

On npm this is part of the package `xevnox`: `npm install xevnox`, and import from `xevnox/smtp`.

Sends the emails of `@xevnox/commerce-server` through any SMTP server.

```ts
import { smtpPlugin } from "@xevnox/commerce-smtp";

export default {
  plugins: [
    smtpPlugin({
      host: "smtp.example.com",
      port: 587, // 465 is encrypted from the start, other ports switch with STARTTLS
      user: process.env.SMTP_USER,
      password: process.env.SMTP_PASSWORD,
      from: "Kilohertz <orders@example.com>",
    }),
  ],
};
```

- A server that cannot encrypt, or shows a certificate nobody vouches for, is refused. `allowInsecure: true` is only meant for a mail server on the same machine. `ca` takes the certificate of a company's own authority.
- Emails wait in the database, so a mail server that is down delays them and loses none.
- SMTP cannot recognise repeats. After a crash at the wrong moment an email can arrive twice. Each has a fixed `Message-ID`, so most mailboxes show it once.
