# Test results after the second review

1 January 2027. Node.js 22.24, PostgreSQL 16.16, Linux, two processors. Without real accounts. Afterwards the project was pushed to GitHub, and the numbers are those of the corrected version.

## Results

| What | Command | Result |
| --- | --- | --- |
| Lint, formatting, types, documents, package contents, browser boundaries, secrets | `pnpm check` | PASS |
| Builds of all packages and the three shops | `pnpm build`, `pnpm build:examples` | PASS |
| Unit and integration tests with PostgreSQL and `stripe-mock` | `pnpm test` | **393 passed**, 0 failed, 0 skipped, 21 files |
| Browser journeys in Chromium | `pnpm test:e2e` | **18 passed**, 0 failed |
| Protections removed on purpose | `node scripts/check-tests.mjs` | **71 of 71 noticed** |
| Containers, here with stand-in base images, on GitHub with the official ones | `node scripts/docker-smoke.mjs --https` | **23 passed** |
| Known vulnerabilities | `pnpm audit` | None |
| All five jobs of the workflow in fresh clones | `pnpm ci:local --skip Browser` | PASS. Skipped: the download of the browser, which was there |
| Archive unpacked in an empty folder, installed, built, tested | job `archive` | PASS. On GitHub 389 passed and the 4 that need `stripe-mock` were skipped |
| All five jobs on GitHub | [run 53166069414](https://github.com/aazmeer-official/xevnox-commerce/actions/runs/53166069414) | PASS. The [first run](../../CI_CD.md#status) failed in three jobs and showed a mistake in the product |

## By subject

| Subject | File | Tests |
| --- | --- | --: |
| Findings F-01 to F-04, F-07 | `audit.test.ts` | 15 |
| Two-step sign-in | `staff-mfa.test.ts` | 16 |
| Backups | `backup.test.ts` | 6 |
| Payments | `payments.test.ts`, `providers.test.ts`, `crash.test.ts` | 81 + 37 + 9 |
| Gift cards | `gift-cards.test.ts` | 29 |
| Attacks and limits | `security.test.ts`, `hardening.test.ts` | 17 + 25 |
| Migrations and upgrade of an old database | `upgrade.test.ts` | 7 |
| React and Next.js packages | `hooks.test.tsx`, `next.test.ts` | 12 + 7 |

## The same tests against the original code

`audit.test.ts` on commit `43dbaa3`: **9 failed, 6 passed**. Two excerpts:

```text
F-01  expected one first request among six, and got six
F-04  expected 121 refund requests, and got 122: an old refund was paid out a second time
```

For F-02 the old query handed out the file of another store after the row had been written by hand.

## Concurrency, with a real PostgreSQL

Six requests that start one payment are held at the worst moment by a gate in the database and then released together. Three sign-ins with the same code, and two with the same recovery code, arrive at once: one gets in. The new tests were repeated three times in a row without a difference.

## Not run

| What | Why |
| --- | --- |
| Real payments, refunds and emails | BLOCKED: no accounts |
| `scripts/pin-images.mjs` | BLOCKED: Docker Hub cannot be reached from here |
| The copy of backups to another place | Needs a storage account |
| Windows, Firefox, Safari | Not available |
| The whole load test | Only purchases were measured again: 39, 48, 49 and 48 per second with 10, 50, 100 and 200 buyers at once. Before the review it was 41 to 58 in five runs. Afterwards stock, orders, payments and refunds of 2,304 orders were consistent |
