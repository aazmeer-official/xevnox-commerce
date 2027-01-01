# Progress

What was done for the directive of 1 January 2027, phase by phase. Work began at commit `b076148` on the branch `ecosystem`.

| Phase | Done | Result |
| --- | --- | --- |
| 0. Discovery | Every module compared with the code, not with the documents | The shop, payments and operation existed and were tested. Missing: categories as such, limited keys, password reset for staff, the list of emails, the generator, everything for AI assistants, everything for a hosted service |
| 1. Stability and security | All tests run again. Webhooks, backups and hooks corrected | No known critical or high defect is open |
| 2. Commerce | Categories as a tree, everywhere | [A and B](MODULE_STATUS.md#a-core-commerce-engine) |
| 3. People, dashboard, messages | Rights and end for keys, staff password reset, emails in the dashboard | [C, E, F, G](MODULE_STATUS.md#c-sign-in-and-access) |
| 4. Payments | Nothing that could be done without an account was open | [D](MODULE_STATUS.md#d-payments), [blockers 1 to 3](EXTERNAL_BLOCKERS.md) |
| 5. SDK and packages | Client for the platform, types compared with real answers | [H](MODULE_STATUS.md#h-sdk), [M](MODULE_STATUS.md#m-packages) |
| 6. Generator | `create-xevnox-app` with three templates | [N](MODULE_STATUS.md#n-project-generator) |
| 7. AI assistants | `openapi.json`, `llms.txt`, guides, a benchmark in two rounds | [O](MODULE_STATUS.md#o-for-ai-assistants), [Benchmark](../BENCHMARK.md) |
| 8. Self-hosting | Containers with the official images on GitHub, a guide from nothing to a shop | [L](MODULE_STATUS.md#l-infrastructure), [Guide](DEPLOYMENT_GUIDE.md) |
| 9. Hosted service | Accounts, plans, limits, invoices, a page for the operator | [P](MODULE_STATUS.md#p-hosted-service). A foundation |
| 10. Validation | Everything in [Test results](TEST_RESULTS.md) | [Release readiness](RELEASE_READINESS.md) |

## After it, on 2 January 2027

The owner cannot test banks at the moment, so everything that needs none came first: cash on delivery, copies of backups elsewhere, Firefox, WebKit, Windows, macOS, a security scan, pinned images, and a front page for the website.

## Next, in this order

1. Real emails with your own domain.
2. One small shop of your own on a real server with cash on delivery, and backups elsewhere.
3. Decide about npm. Until then the short command does not work for others.
4. A review by an independent expert, before the first customer who is not a friend.
5. Write to JazzCash and Easypaisa for sandbox accounts as soon as you can. Others have to answer.
6. Only then: payment accounts per store, if the hosted service is still the plan.
