# Security

What the software does, what an internal audit found, what remains, and what is left to you. There has been **no independent security audit**, and no certification is claimed. Money has its own page: [Payment security](PAYMENT_SECURITY.md).

To report a problem, contact the maintainer privately. Please do not open a public issue.

## How each area is protected

| Area | Protection | Checked by |
| --- | --- | --- |
| Signing in | scrypt (N=2^14, r=8, p=5) with a random salt. Wrong passwords: 10 per email and address in 15 minutes, counted in the database for all servers. At most three hashes at once, so a flood of sign-ins does not stop the shop | `security.test.ts`, `hardening.test.ts` |
| Sessions | Random 256-bit tokens, stored only as hashes. Customers 7 days, staff 8 hours. Changing the password ends the other sessions | `email-admin.test.ts`, `commerce.test.ts` |
| Password reset | One use, one hour, five per email and hour. The answer is the same whether or not the account exists | `email-admin.test.ts` |
| Permissions | 22 permissions, checked on the server in every admin route. Roles cannot give away more than their owner has | A test walks over every admin route with every role |
| Stores kept apart | `store_id` in every query and every foreign key | A test calls every admin and shop route with ids of another store, and compares a fingerprint of its data before and after |
| Customers kept apart | Orders, carts, checkouts, cards and addresses need their own secret token or session | The same walk as another customer and as a guest |
| Input | zod schemas that refuse unknown fields, so nobody can set a field that is not meant for them. Bodies up to 256 KB, 30 seconds per request | `security.test.ts` |
| SQL injection | Values are always parameters. Column names come only from fixed lists in the code | Read line by line |
| XSS | The API sends JSON. The dashboard builds pages with text nodes and has a strict Content Security Policy. Emails and invoices escape every value | `features.test.ts`, `reports.test.ts` |
| CSRF | There are no cookies. Tokens travel in headers that another website cannot add | Not applicable |
| CORS | Off until `CORS_ORIGINS` is set | `app.ts` |
| Uploads | Permission is checked before the body is read. Images are recognised by their content, SVG is refused, names are made by the server. Files for sale are never public | `security.test.ts`, `commerce.test.ts` |
| Outgoing requests (SSRF) | Webhooks only to public addresses, checked when the connection is made. Redirects are not followed | `security.test.ts` |
| CSV | Cells that look like formulas are made harmless | `reports.test.ts` |
| Limits | 300 requests a minute per visitor, 20 for sign-in, registration, resets, gift card codes and downloads. IPv6 visitors are counted by their /64 network | `security.test.ts` |
| Errors and logs | Clients get a code and an id, never a stack trace. Tokens, keys and queries are left out of the logs of the server and of Caddy | `features.test.ts`, `scripts/docker-smoke.mjs` |
| Caches | Answers that belong to one person are marked `private, no-store` | `security.test.ts` |
| Keys | Public keys (`pk_`) read the catalogue and use their own carts. Secret keys (`sk_`) cannot manage staff or keys, change bank details or move the shop's address. Only hashes are stored | `hardening.test.ts`, `features.test.ts` |
| Browser bundles | `pnpm check` searches every project file, and the CI every file that browsers download, for secrets | `scripts/check-secrets.mjs` |
| Dependencies | `pnpm audit`: no known vulnerabilities in what is shipped or in the tools, on 1 January 2027 | CI |

## What the audit found

All of these were reproduced with a failing test first and are fixed.

| Found | Severity | Now |
| --- | --- | --- |
| Somebody who may manage keys could create a server key with far more rights than their own | High | Needs all rights of such a key |
| Somebody who may manage webhooks could have data sent out that they may not read | High | Each event needs the matching read permission |
| A forgotten `NODE_ENV` counted as development and printed password reset links into the log | High | Everything that is not clearly development is treated as live |
| Docs tool with a vulnerable Vite version: 1 critical, 1 high, 7 moderate, 1 low. Not part of what is shipped | High for developers | Patched version enforced |
| Reports showed emails and payments to people who may only see statistics, and a customer's page showed orders to people who may not read orders | Medium | Each part needs its own permission |
| Uploads of 50 MB were read before the permission was checked | Medium | Checked first |
| The prepared Caddy configuration wrote session tokens, keys and links from emails into its access log | Medium | The log leaves out headers and queries |
| Raising the general limit for a busy shop also raised the one for guessing passwords | Medium | Two separate settings |
| Behind a stolen session, the password could be guessed without limit | Medium | 10 tries in 15 minutes |
| Answers with personal data could be kept by a shared cache | Medium | `private, no-store` |
| The IPv6 check for webhook addresses missed some reserved ranges | Medium | Only the public range is allowed |
| Password hashing used a low cost | Medium | Raised. Old hashes are renewed at the next sign-in |
| A discount code for one use could be used again and again with payments that cannot be called off: start to pay, let the checkout end, confirm afterwards | Medium | The limit is checked again when money arrives late. If it was reached, the money goes back |
| A mistyped number, such as `RATE_LIMIT_MAX=3OO`, switched the request limit off without a word | Medium | The server does not start and names the setting |
| `HOST=` without a value opened the server to the whole network | Medium | An empty value is the same as none |
| Written with escapes, `__proto__` passed the JSON check | Low | Fastify's own parser refuses it |
| `/media/` passed any name to the storage plugin | Low | Only image names |
| Two inputs caused a server error instead of a clear refusal | Low | 400 and 404 |

## What remains

- **No second factor for staff.** Use long passwords and give the owner role to few people. You can also allow `/admin` and `/v1/admin` only from your network, in the reverse proxy.
- Registering with an email that has an account says so. Reset and sign-in do not.
- The customer's session is in `localStorage`. A script injected into **your shop** could read it. Escape all output and set a Content Security Policy. The three example shops escape everything; the Next.js one has no strict rule for scripts, because Next.js puts inline scripts into its pages.
- Sign-in attempts are counted per email and address. Somebody with very many addresses gets more tries.
- **Plugins run inside the server.** Their permissions are checked where they talk to the server, and they get personal data only when they declared it. A hostile plugin could still do anything. Install only code you trust.
- Somebody with `settings:write` can change the shop's address and the bank details. The store gets an email about the bank details.
- The coupon form says whether a code was already used by the email that was typed in.
- Webhook secrets are readable in the database, because the server signs with them.
- The general request limit is counted per server process. The strict limits for passwords and codes hold across all servers.
- All checks were made by the author of the code. Have somebody independent look at it before you handle real customers.

## What you must do

- Put HTTPS in front of the API. Tokens and passwords travel in the requests.
- Set `TRUST_PROXY` to the number of proxies in front, see [Deployment](DEPLOYMENT.md).
- Keep `sk_` keys and everything in `.env` on servers.
- Protect the database and its backups. They hold personal data.
- Run `pnpm audit` regularly and install updates.

**If a key leaks:** create a new one on the API keys page, switch over, revoke the old one, and look through the Activity page.
