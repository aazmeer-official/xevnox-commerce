# Release readiness

## Verdict: DEVELOPMENT READY

As of 2 January 2027. A developer, or an AI assistant, can build and try a complete shop on it today. It is not ready for customers in general, but **a first small shop with cash on delivery is now possible without any bank**.

**Why not less:** every module of the self-hosted part is built and tested. [447 tests and 23 browser journeys](TEST_RESULTS.md) pass here and on GitHub, in three browsers, and a new project works without a repair on Linux, Windows and macOS. Three shops were built on it by assistants that had never seen it.

**Why not BETA READY:** nobody has sold anything with it. No real email has been delivered, nobody can install the packages from npm, and no server on the internet has ever run it. Cash on delivery and bank transfer need no provider, so those two are not held up by one. Cards and wallets still are: Stripe, JazzCash and Easypaisa have only ever been answered by stand-ins.

**Why never PRODUCTION READY by tests alone:** there was no independent security review.

## What opens the next gate

| To reach | Needed |
| --- | --- |
| BETA READY | Real emails from your domain. The packages on npm, or a decision that they stay private. One shop on a real server for some weeks, with a backup restored from elsewhere. Cash on delivery and bank transfer are enough for it; each other provider counts only after its own sandbox test |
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
| `xevnox`, all of them in one | yes, alone in an empty folder: every entry, and all templates | no |
