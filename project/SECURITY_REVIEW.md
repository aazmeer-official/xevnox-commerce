# Security review of 1 January 2027

The third review, for everything that was added with the ecosystem, and a second look at the areas named in the directive. Made by the AI assistant that wrote the code, so it is **no independent review**. What protects each area, and the findings of the first two reviews: [Security](../SECURITY.md).

## Found and corrected

| Found | How bad | Now |
| --- | --- | --- |
| A webhook whose receiver could not be reached was sometimes marked as delivered | Medium: orders could go unnoticed by other systems | Only an answer counts. Found by the first run on GitHub |
| Every secret key had all rights of a server key, for ever | Medium: a courier or a report needed the rights to refund | Keys can have few rights and an end, and the dashboard shows when each was last used |
| Customers who asked for a return were told the refund that the system suggests to staff | Low | Left out for customers |
| Staff could not reset a forgotten password. The way out was a new login | Low, but it leads to shared logins | A link by email, good once and for an hour. Two-step sign-in stays |
| New code: the page for plans counted rupees as if they had no paisa, so a plan would have cost a hundredth | Found before anybody used it | The same list of currencies as the server. Found by a browser test |

## New doors, and who guards them

| Door | Guard | Test |
| --- | --- | --- |
| `/v1/platform` | Does not exist without `PLATFORM_TOKEN` of at least 32 characters. Compared in constant time. No customer data | `platform.test.ts`: every route without a token, with a secret key, with a wrong token |
| Limits of a plan | Counted in the transaction that adds something, one after the other per account | Six requests at once for two places |
| `/v1/admin/password-reset` | Same answer for known and unknown addresses, five per hour and address, only a hash is stored. The secret is behind the `#`, which browsers do not send | `staff-reset.test.ts` |
| Limited keys | Cut down to what a server key may ever do, whatever the database says | `categories-keys.test.ts` |
| The route `GET /v1/openapi.json` | Public. It describes the software, which is open source, and no store | |
| `create-xevnox-app` | Never overwrites. Secrets go only into the folder of the server, and git ignores them | `create.test.ts`, `check-starters.mjs` |

## The list of the directive

| Area | Result |
| --- | --- |
| Authentication, sessions, password reset, MFA | Tested, see [Security](../SECURITY.md#how-each-area-is-protected) |
| Authorization, IDOR, privilege escalation, stores kept apart | A test walks over every route with every role and with ids of another store, also over the new ones |
| SQL injection | Values are parameters. New SQL was read line by line |
| XSS | The dashboard, the platform page and the templates insert values as text. React escapes by itself |
| CSRF | No cookies |
| SSRF | Webhooks only to public addresses |
| Limits for requests and bodies, uploads | Tested |
| Signatures, replays, duplicates, races | Tested with several requests at the same moment |
| Secrets | A search through the repository and the files for browsers |
| Logs and errors | No tokens, no bodies, no stack traces |
| Dependencies | `pnpm audit`: see [TEST_RESULTS.md](TEST_RESULTS.md) |

## Cash on delivery, 2 January 2027

| Danger | Guard | Test |
| --- | --- | --- |
| An unpaid order passes for a paid one | It says `pending` everywhere, and `order.paid` is sent only when staff book the cash | `cash.test.ts` |
| Somebody orders without end for fun | A limit per email address and phone number that also holds when the orders arrive together, a maximum amount, a list of countries | `cash.test.ts`, with six orders at once |
| The cash is booked twice, with a wrong amount, or for another store | One booking under a lock, the exact amount, the right `payments:write`, the activity log | `cash.test.ts`, `security.test.ts` |
| A refund for money that never came | Only received money can be refunded | `cash.test.ts` |

Somebody with many phone numbers and addresses can still place false orders. Staff should call before they send something expensive.

## What CodeQL found

GitHub's scanner went through the whole source on 2 January 2027 with its larger set of rules. 13 findings, none of them in the payment code:

| Finding | Judged |
| --- | --- |
| `shelves.js`, twice: a name from the address of the page selects a form field | Real but harmless, since it only concerns the visitor's own page. Corrected |
| `db.ts`: a fast hash for something that looks like a password | Not a password. These are random tokens of 256 bits, which nobody can guess. Passwords use scrypt |
| Ten in tests and tools of the repository | Nothing there is part of the packages or reachable from outside |
| The workflows | Nothing found |

A scanner finds known patterns. It does not replace the review below.

## What remains

- **Everything under [What remains](../SECURITY.md#what-remains)** in the main document.
- The platform token is one secret for all operators, without a second step. Let only your own network reach `/platform`.
- Stores of one server share its payment and email accounts.
- PostgreSQL has no row-level security here. A mistake in a query would be caught by foreign keys only when writing.
- Pictures of products are public for whoever knows the address, also those of drafts.

**An independent expert should look above all at:** payments (`payments.ts`, the provider plugins), sign-in (`staff.ts`, `mfa.ts`, `recovery.ts`), the walls between stores, and the containers.
