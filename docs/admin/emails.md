# Emails

| To | Emails |
| --- | --- |
| Customers | Email verification, password reset, how to pay by transfer, payment failed, order confirmed with downloads, shipped, delivered, cancelled, refunded, return updates, gift card |
| Staff | A link for a forgotten password |
| The store | Low stock, failed refund, dispute or payment difference, new return, webhook that does not arrive, changed bank details |

An email is queued in the same database transaction as the change it is about, so it is never sent for something that did not happen. A worker sends it and tries up to five times. Each email has a key that stops duplicates.

The page **Emails** in the dashboard shows what was sent to whom, what still waits and why something failed. The text itself is deleted after sending, because it can hold links that open an account.

Every email goes out as plain text and as simple HTML, with the store's name as the sender.

## Send with Resend

```ini
RESEND_API_KEY=re_...
EMAIL_FROM=Your Shop <orders@shop.example>
```

Verify the domain in Resend first. The requests follow Resend's documentation and were tested against a local stand-in. **No real Resend account was used yet.**

## Send with any mail server

```ini
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=...
SMTP_PASSWORD=...
SMTP_FROM=Your Shop <orders@shop.example>
```

See the page of [commerce-smtp](../../packages/commerce-smtp/README.md). It was tested with a real SMTP server with encryption and sign-in, on the same machine.

Without either, emails are printed to the terminal in development and wait in the database on a live server.

## Links

Set the shop's address under Settings. Links go to `/track`, `/reset-password` and `/verify-email` there, with `?token=`. The store's own emails go to the address under Settings, "Messages to you". Until one is set, every owner gets them.

## Another provider

Write a [plugin](../extend/plugins.md) with `setEmailProvider`. The texts are in `packages/server/src/email.ts`, in English only.
