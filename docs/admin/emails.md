# Emails

Sent automatically: email verification, password reset, order confirmed, shipped, delivered, cancelled and refunded.

An email is queued in the same database transaction as the change it is about, so it is never sent for something that did not happen. A worker sends it and retries up to five times. Each email has a key that stops duplicates.

## Send with Resend

```ini
RESEND_API_KEY=re_...
EMAIL_FROM=Your Shop <orders@shop.example>
```

Without these, emails are printed to the console in development and stay queued in production. The Resend adapter has not been run against a live account yet.

## Links

Set the storefront address under Settings. Password links go to `/reset-password?token=` and verification links to `/verify-email?token=` on that address.

## Another provider

Write a [plugin](/extend/plugins) with `setEmailProvider`. The email texts are in `packages/server/src/email.ts`. They are plain text and English only.
