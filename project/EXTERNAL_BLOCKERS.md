# What only you can do

Everything that could be done without these is done. None of these keys belongs into the chat, an issue or the repository. They go into `.env` on your machine or the settings of your server.

| # | Blocked | Who | What exactly |
| --- | --- | --- | --- |
| 1 | Real card payments | You, at Stripe | Open a test account, put `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` into `.env`, follow [Stripe](../docs/payments/stripe.md). Pay with a test card, decline one, refund a part, send one webhook twice. **Companies registered in Pakistan cannot become Stripe merchants**: the country is not on [Stripe's list](https://stripe.com/global), looked up on 1 January 2027. So a shop in Pakistan starts with [cash on delivery](../PAYMENTS.md#cash-on-delivery) and bank transfer, which need nobody, and adds number 2 or 3 later |
| 2 | Real JazzCash payments | You, with JazzCash | Apply for a merchant account and its sandbox. Ask for the current integration guide and the **addresses of the interface**, which no public page confirms. Then follow [JazzCash](../packages/commerce-jazzcash/README.md) |
| 3 | Real Easypaisa payments | You, with Easypaisa | The same. Their guide is not public. Ask whether refunds can be requested by a program |
| 4 | Real emails | You, at Resend or a mail provider | Verify your domain, set `RESEND_API_KEY` and `EMAIL_FROM`, or the `SMTP_` settings. Register with a real address and look whether it lands in the inbox and not in spam |
| 5 | Backups in another place | You | A storage account. `deploy/offsite.sh` was tried with an S3 service on the same machine, not with a real one. Follow [Database](../DATABASE.md#backup-and-restore), and restore one backup from there |
| 6 | Packages on npm | Done for `xevnox` | `xevnox@0.2.0` is public since 2 January 2027. Open: a trusted publisher before 28 February 2027, see [CI and releases](../CI_CD.md#publish-to-npm). The separate packages need the organisation `xevnox`, and nobody needs them now |
| 7 | A server on the internet | You | A machine, a domain and the decision. The steps are in [Going live](../docs/operate/going-live.md) |
| 8 | A security review | An independent expert | Nobody but AI assistants has looked at it. This comes before real customers |
| 9 | The documentation as a website | You | Settings, Pages, Source: GitHub Actions. Then start the workflow `pages` |
| 10 | Recurring payments for a hosted service | You, with a payment provider | A contract that allows monthly charges. Then a program that calls `platform.invoices.settle` |
| 11 | An iPhone or Mac with Safari, and a screen reader | Anybody who has them | Walk once through a shop and the dashboard. Firefox, Safari's engine, Windows and macOS are tried on GitHub |
| 12 | Protection of the branch `main` on GitHub | You | Settings, Branches: require the five jobs of the CI. For private repositories this needs a paid plan |

For a first small shop with cash on delivery you need 4, 5 and 7, and 8 before it grows. Number 2 and 3 take the longest, because others have to answer, so ask early.
