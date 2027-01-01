# Test results

1 January 2027, made on the branch `ecosystem` and then taken into `main`. Node.js 22.24, PostgreSQL 16.16, Linux, two processors, and the same on GitHub's machines. **No real payment or email account was used anywhere.**

| What | Command | Result |
| --- | --- | --- |
| Lint, types, documents, `openapi.json`, `llms.txt`, packages, boundaries, secrets | `pnpm check` | Passed |
| Unit and integration tests, real PostgreSQL | `pnpm test` | **424 passed**, 0 failed, 0 skipped, 25 files |
| Browser journeys, production builds, Chromium | `pnpm test:e2e` | **20 passed**, 0 failed |
| A new project from each template | `node scripts/check-starters.mjs` | **3 passed**: Next.js and TypeScript with npm, React with pnpm |
| Protections removed on purpose | `node scripts/check-tests.mjs` | **81 of 81 noticed** |
| Containers with HTTPS, crashes, backup, restore | `node scripts/docker-smoke.mjs --https` | **23 passed**, here with stand-in images, on GitHub with the official ones |
| Upgrade of a database with old data | `upgrade.test.ts`, `categories-keys.test.ts` | Passed, nothing lost |
| Known vulnerabilities | `pnpm audit` | None |
| Load, with 50,000 orders | `node scripts/load-test.mjs 10` | 54 to 58 purchases a second, see [Testing](../TESTING.md#performance) |
| Four shops made by AI assistants | `node benchmark/acceptance.mjs` | 17 of 17 each, see [Benchmark](../BENCHMARK.md) |
| The whole workflow on GitHub | [run 53184378882](https://github.com/aazmeer-official/xevnox-commerce/actions/runs/53184378882), commit `1908af9` | **All five jobs passed** |

## What failed on the way

| What | Why | Now |
| --- | --- | --- |
| First two runs of this branch on GitHub | Documents pointed to this page before it was written, then to a folder that the website does not have. Tests, browsers, templates and containers had passed both times | Corrected |
| Comparison with `openapi.json`, first time | Five types did not match what the server sends | Types and one answer corrected |
| Platform page, first time | Prices in rupees a hundred times too small | Corrected |
| Example in `llms.txt`, first time | Did not pass the type check | Corrected, and checked from now on |
| Lists of a category under load | 38 percent slower than before | 21 percent, see [Testing](../TESTING.md#performance) |
| Acceptance test of the benchmark | It wanted buttons where links were allowed | Corrected, and all four shops tested again |

## Not tested

Real payments, refunds and emails. Backups in another place. A server on the internet. Publishing on npm. Yarn, Windows, macOS, Firefox, Safari, screen readers. Load over days, or with several servers. Anything by a person who does not know the project.
