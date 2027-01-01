# Release readiness

## Verdict: DEVELOPMENT READY

A developer, or an AI assistant, can build and try a complete shop on it today. It is not ready for customers.

**Why not less:** every module of the self-hosted part is built and tested, [424 tests and 20 browser journeys](TEST_RESULTS.md) pass here and on GitHub, a new project works without a repair, and three shops were built on it by assistants that had never seen it.

**Why not BETA READY:** a beta needs somebody who pays. No payment provider has ever answered this software, only stand-ins written after their documentation, and for JazzCash and Easypaisa that documentation is incomplete. No real email has been delivered. Nobody can install the packages from npm. No server on the internet has ever run it.

**Why never PRODUCTION READY by tests alone:** there was no independent security review.

## What opens the next gate

| To reach | Needed |
| --- | --- |
| BETA READY | One provider tried in its sandbox with payment, refusal, refund and repeated messages. Real emails from your domain. The packages on npm, or a decision that they stay private. One shop on a real server for some weeks, with a backup restored from elsewhere |
| PRODUCTION CANDIDATE | The independent security review, and its findings corrected. Real payments and refunds with small amounts. Monitoring that wakes somebody |
| PRODUCTION READY | The first real customers for some months without a loss of money or data |

Who has to do what: [EXTERNAL_BLOCKERS.md](EXTERNAL_BLOCKERS.md).

## The reports

| Asked for | Where |
| --- | --- |
| A. Every module with its status | [MODULE_STATUS.md](MODULE_STATUS.md), [MASTER_IMPLEMENTATION_CHECKLIST.md](MASTER_IMPLEMENTATION_CHECKLIST.md) |
| B. What was done | [PROJECT_PROGRESS.md](PROJECT_PROGRESS.md), [Release notes](../RELEASE_NOTES.md) |
| C. Evidence of the tests | [TEST_RESULTS.md](TEST_RESULTS.md) |
| D. Security | [SECURITY_REVIEW.md](SECURITY_REVIEW.md), [Security](../SECURITY.md) |
| E. Providers and packages | below |
| F. Experience of developers | [Benchmark](../BENCHMARK.md), [A new shop](../docs/guide/new-shop.md) |
| G. Infrastructure | [Docker](../DOCKER.md), [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md), [Database](../DATABASE.md) |
| H. Hosted service | [Hosted service](../docs/operate/hosted.md) |
| I. Blockers | [EXTERNAL_BLOCKERS.md](EXTERNAL_BLOCKERS.md), [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) |

## Providers and packages

| Package | Built | Tested with a stand-in | Sandbox | Real account |
| --- | --- | --- | --- | --- |
| Stripe, `@xevnox/commerce-stripe` | yes | yes, also Stripe's own `stripe-mock` | no | no |
| JazzCash, `@xevnox/commerce-jazzcash` | yes | yes | no | no |
| Easypaisa, `@xevnox/commerce-easypaisa` | yes | yes | no | no |
| Cash on delivery, in the server | yes | yes, staff book the cash by hand | does not apply | no |
| Bank transfer, in the server | yes | yes, staff confirm by hand | does not apply | no |
| Email by SMTP, `@xevnox/commerce-smtp` | yes | with a real mail server on the same machine | does not apply | no |
| Email by Resend, in the server | yes | yes | no | no |
| PayPal | no | | | |

| Package | Installed from files and used | On npm |
| --- | --- | --- |
| `@xevnox/commerce`, `-react`, `-next`, `-server` | yes, in a shop that sells something | no |
| `-stripe`, `-jazzcash`, `-easypaisa`, `-smtp` | yes, loaded | no |
| `create-xevnox-app` | yes, all templates | no |
