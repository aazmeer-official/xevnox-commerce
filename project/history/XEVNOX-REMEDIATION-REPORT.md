# Remediation report

Answer to the audit of 1 January 2027 by Jarvis 2.0. Base: commit `43dbaa3`, the archive with SHA-256 `751a8d06…46ea`, which was kept unchanged. What was run, and what came out, is in [the test results](XEVNOX-UPDATED-TEST-RESULTS.md).

**The platform is not production-ready.** No payment or email provider was tried with a real account, nobody independent has reviewed the security, and there is no real installation yet. Passing local tests changes none of that.

## Findings

| Finding | Was it right? | State |
| --- | --- | --- |
| F-01 Payment started several times at once | Yes, and worse than described: with six requests at the same moment, all six were told to be the first | **FIXED AND TESTED** |
| F-02 Downloads and stores | Yes. The database took the row, and the old query handed out the other store's file. No way to create such a row through the API was found | **FIXED AND TESTED** |
| F-03 Payments and orders | Yes | **FIXED AND TESTED** |
| F-04 Stripe refunds beyond 100 | Yes | **FIXED AND TESTED**, with a stand-in for Stripe |
| F-05 Two-step sign-in | Yes, it was missing | **FIXED AND TESTED** |
| F-06 Real providers | Yes | **BLOCKED BY EXTERNAL DEPENDENCY**: merchant accounts |
| F-07 "Paid" without an amount | Yes | **FIXED AND TESTED**, with stand-ins for the gateways |
| F-08 Backups | Yes | **FIXED AND TESTED** on the machine itself. **FIXED BUT NOT FULLY TESTED** for the copy elsewhere, which needs your storage account |
| F-09 GitHub and official images | Yes | **FIXED AND TESTED** for GitHub and the official images: [all five jobs passed](../../CI_CD.md#status). **FIXED BUT NOT FULLY TESTED** for pinned images: the script for it was never run with Docker Hub |
| F-10 PayPal, subscriptions, invoices | Yes | **NOT FIXED**, on purpose: the order was correctness before new features |

The regression tests were also run against the original code. Nine of the fifteen in `audit.test.ts` fail there. The other six describe behaviour that was right already.

## What was done

**F-01.** PostgreSQL gives a second table in an `UPDATE … FROM` the old version of a row that somebody else has just changed. That was the mistake. Now one conditional `UPDATE` picks the single first caller; everybody else only asks the gateway how it went. References and Stripe's idempotency keys stay as they were. If there was no connection at all, the next try counts as the first. If the server died in between, nobody can know whether the request went out: for two minutes it is only looked at, then the customer can start a new payment while the old one stays watched.

**What this does not promise:** exactly one request at the gateway. After such a crash a customer could confirm both on the phone. That makes one order, and the other payment goes back. JazzCash and Easypaisa document nothing that would rule it out.

**F-02, F-03.** Foreign keys with store and checkout (`008_audit.sql`). The migration looks first, and stops without changing anything when an old row breaks a rule. Surplus payments keep an empty order. Before this, `SECURITY.md` said that the store was in every foreign key. That was wrong.

**F-05.** Codes of an authenticator app, each accepted once; ten recovery codes, stored as hashes; five tries in 15 minutes. On a live server, everybody who can move money or hand out rights sets it up at the next sign-in, and can do nothing else until then. Nobody is locked out by the update. Sensitive changes also need the password and a code from the last 15 minutes. Setup, refusals, use of recovery codes and resets are in the activity log, and every change signs out the other sessions.

**Limits of F-05:** the keys of the app are readable in the database, because the server has to compute the codes. Secret API keys work without a second step.

**F-07.** Without the amount, or something else that ties an answer to the payment, nothing is confirmed. Staff get one email and the server keeps asking. JazzCash is the one exception for the amount, because its documented inquiry has none; there the signature is now required. If JazzCash's real inquiry is not signed, its payments will wait instead of passing. The sandbox will show that with the first payment.

**F-08.** Backups every day, restored on trial, encrypted for a key that is not on the server, with an email when they stop.

**F-09.** The first run on GitHub failed in three jobs. One of the reasons was a mistake nobody had found before: a webhook to a receiver that could not be reached was sometimes marked as delivered. [What failed and what was changed](../../CI_CD.md#status).

## Provider documentation

The table of what was checked against what is in [Payments](../../PAYMENTS.md). In short: Stripe against its official pages. JazzCash only in part: its public pages do not state the addresses of the interface, and those on the inquiry could not be opened again. Easypaisa has no official public page; excerpts of its guide list no refund call.

## Gates that stay closed

1. Real payments and refunds in the sandbox of each provider you want to use.
2. A review by an independent security expert.
3. A real installation with HTTPS, monitoring, backups elsewhere, and a restore from there.

## Changed files

| File | | Why |
| --- | --- | --- |
| `.changeset/second-review.md` | new | Notes the change for the next version |
| `.env.example` | changed | New settings: STAFF_MFA, OPERATOR_EMAIL, BACKUP_* |
| `.github/dependabot.yml` | new | Proposes newer versions of the pinned actions |
| `.github/workflows/ci.yml` | changed | F-09: actions pinned to commits |
| `.github/workflows/release.yml` | changed | F-09: the same |
| `API_DOCUMENTATION.md` | changed | Documentation of the above |
| `CI_CD.md` | changed | Documentation of the above |
| `DATABASE.md` | changed | Documentation of the above |
| `DEPLOYMENT.md` | changed | Documentation of the above |
| `DOCKER.md` | changed | Documentation of the above |
| `ENVIRONMENT_SETUP.md` | changed | Documentation of the above |
| `FINAL_PROJECT_SCOPE.md` | changed | Documentation of the above |
| `MASTER_CHECKLIST.md` | changed | Documentation of the above |
| `PAYMENTS.md` | changed | Documentation of the above |
| `PAYMENT_SECURITY.md` | changed | Documentation of the above |
| `README.md` | changed | Documentation of the above |
| `RELEASE_NOTES.md` | changed | Documentation of the above |
| `SECURITY.md` | changed | Documentation of the above |
| `TESTING.md` | changed | Documentation of the above |
| `XEVNOX-REMEDIATION-REPORT.md` | new | This report |
| `XEVNOX-UPDATED-TEST-RESULTS.md` | new | Commands and results |
| `deploy/backup-schedule.sh` | new | F-08: daily backups |
| `deploy/backup.sh` | changed | F-08: encryption, trial restore, number to keep, note in the database |
| `deploy/restore.sh` | changed | F-08: opens encrypted backups |
| `docker-compose.yml` | changed | F-08: service backup-schedule; OPERATOR_EMAIL |
| `docs/admin/dashboard.md` | changed | Documentation of the above |
| `docs/extend/plugins.md` | changed | Documentation of the above |
| `docs/storefront/errors.md` | changed | Documentation of the above |
| `packages/commerce-easypaisa/README.md` | changed | Documentation of the above |
| `packages/commerce-easypaisa/src/index.ts` | changed | F-07: order, store and amount are required for "paid". F-01: a request that never left is reported as such |
| `packages/commerce-jazzcash/README.md` | changed | Documentation of the above |
| `packages/commerce-jazzcash/src/index.ts` | changed | F-07: signature and payment code required, repeated fields must be ours |
| `packages/commerce-stripe/src/index.ts` | changed | F-04: reads all pages of refunds |
| `packages/server/admin/app.js` | changed | F-05: second step at sign-in, forced setup |
| `packages/server/admin/style.css` | changed | F-05: dialog and recovery codes |
| `packages/server/admin/system.js` | changed | F-05: account and staff pages |
| `packages/server/admin/ui.js` | changed | F-05: asks for the password again and repeats the request |
| `packages/server/migrations/008_audit.sql` | new | F-02 and F-03: composite foreign keys |
| `packages/server/migrations/009_staff_mfa.sql` | new | F-05: keys, recovery codes, session fields |
| `packages/server/migrations/010_backup_runs.sql` | new | F-08: when the last backup was made |
| `packages/server/package.json` | changed | F-05: uqr 0.1.3 draws the QR code (MIT, no dependencies) |
| `packages/server/src/admin-routes.ts` | changed | F-05: sign-in, own account, rule for every staff request |
| `packages/server/src/admin-settings-routes.ts` | changed | F-05: reset for a colleague; confirmation for bank details and addresses |
| `packages/server/src/app.ts` | changed | F-05 and F-08: options staffMfa and operatorEmail |
| `packages/server/src/backups.ts` | new | F-08: age of the newest backup |
| `packages/server/src/cli.ts` | changed | F-05: reset-mfa, STAFF_MFA. F-08: doctor |
| `packages/server/src/errors.ts` | changed | F-05: three error codes |
| `packages/server/src/index.ts` | changed | F-01: neverSent for plugins |
| `packages/server/src/metrics.ts` | changed | F-08: time of the newest backup |
| `packages/server/src/mfa.ts` | new | F-05: codes (RFC 6238), recovery codes, enrolment |
| `packages/server/src/orders.ts` | changed | F-02: store in the download queries |
| `packages/server/src/payments.ts` | changed | F-01: atomic claim and recovery. F-07: incomplete proof, reference |
| `packages/server/src/providers.ts` | changed | F-07: incomplete, amountSignedByUs. F-01: neverSent |
| `packages/server/src/routes.ts` | changed | F-05: passes the rule to the routes |
| `packages/server/src/staff.ts` | changed | F-05: second factor, confirmation, reset |
| `packages/server/src/worker.ts` | changed | F-08: alarm when backups stop |
| `packages/server/test/audit.test.ts` | new | New: F-01 to F-04, F-07 |
| `packages/server/test/backup.test.ts` | new | New: F-08 |
| `packages/server/test/cli.test.ts` | changed | F-05: settings and reset-mfa |
| `packages/server/test/fake-stripe.ts` | changed | F-04: lists have pages, as at Stripe |
| `packages/server/test/providers.test.ts` | changed | F-07: incomplete and foreign answers. One expectation changed on purpose: "Completed" without a payment code is no longer paid |
| `packages/server/test/security.test.ts` | changed | F-05: the new route in the walk over all stores |
| `packages/server/test/staff-mfa.test.ts` | new | New: F-05 |
| `packages/server/test/upgrade.test.ts` | changed | Expects the three new migrations |
| `pnpm-lock.yaml` | changed | The same |
| `scripts/check-docs.mjs` | changed | New states of the checklist, settings read through a check |
| `scripts/check-tests.mjs` | changed | Nine more protections |
| `scripts/docker-smoke.mjs` | changed | Two-step sign-in; encrypted, verified and scheduled backups |
| `scripts/pin-images.mjs` | new | F-09: names base images by digest |
| `tests/e2e/admin.spec.ts` | changed | F-05: journey in a browser |
