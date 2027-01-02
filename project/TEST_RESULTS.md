# Test results

2 January 2027, made on the branch `cash-on-delivery` and then taken into `main`. Node.js 22.24, PostgreSQL 16.16, Linux, two processors, and the same on GitHub's machines. **No real payment or email account was used anywhere.**

| What | Command | Result |
| --- | --- | --- |
| Lint, types, documents, `openapi.json`, `llms.txt`, packages, boundaries, secrets | `pnpm check` | Passed |
| Unit and integration tests, real PostgreSQL | `pnpm test` | **447 passed**, 0 failed, 0 skipped, 26 files |
| Browser journeys, production builds, Chromium | `pnpm test:e2e` | **23 passed**, 0 failed |
| The same in Firefox and WebKit, the engine of Safari | `BROWSER_NAME=firefox pnpm test:e2e`, on GitHub | **23 passed** in each |
| A new project from each template, from `xevnox@0.2.0` **on npm** | `node scripts/check-starters.mjs --npm` | **3 passed**, on Linux |
| A new project from each template, from the one package `xevnox` | `node scripts/check-starters.mjs --one` | **3 passed**: Next.js and TypeScript with npm, React with pnpm. [On GitHub](https://github.com/aazmeer-official/xevnox-commerce/actions/runs/53232464348) also **3 on Windows and 3 on macOS** |
| A new project from each template | `node scripts/check-starters.mjs` | **3 passed**: Next.js and TypeScript with npm, React with pnpm. On GitHub also **3 on Windows and 3 on macOS** |
| Protections removed on purpose | `node scripts/check-tests.mjs` | **88 of 88 noticed** |
| Containers with HTTPS, crashes, backup, restore | `node scripts/docker-smoke.mjs --https` | **23 passed**, here with stand-in images, on GitHub with the official ones |
| Upgrade of a database with old data | `upgrade.test.ts`, `categories-keys.test.ts` | Passed, nothing lost |
| Known vulnerabilities | `pnpm audit` | None |
| A backup copied to an S3 service on the same machine, read back and restored | `backup.test.ts` | Passed |
| Scan of the whole source | CodeQL, `security-extended` | 13 findings, judged in [Security review](SECURITY_REVIEW.md#what-codeql-found) |
| Load, with 50,000 orders, measured on 1 January and not again | `node scripts/load-test.mjs 10` | 54 to 58 purchases a second, see [Testing](../TESTING.md#performance) |
| Four shops made by AI assistants | `node benchmark/acceptance.mjs` | 17 of 17 each, see [Benchmark](../BENCHMARK.md) |
| The workflows on GitHub | [ci](https://github.com/aazmeer-official/xevnox-commerce/actions/runs/53221447631), [systems](https://github.com/aazmeer-official/xevnox-commerce/actions/runs/53221447604), [codeql](https://github.com/aazmeer-official/xevnox-commerce/actions/runs/53221447629), commit `dcba9ff` | **All jobs passed** |

## What failed on the way

| What | Why | Now |
| --- | --- | --- |
| `BACKUP_VERIFY=1` | It took every order that is not paid yet for a damaged backup, and would have stopped the backups of every shop with cash on delivery | Corrected before release, with a test |
| Two backups in the same second | The second one ended up inside the first | An error now |
| Firefox, first two runs | Two or three journeys waited for ever on the dashboard, other ones each time. Without the header that separates the page from other sites it did not happen again in 15 runs, so it is taken for a fault of the test browser | The header stays; the test browser ignores it. Nobody has tried an ordinary Firefox |
| Firefox, once in 15 runs after that | The last step of the checkout did not appear in one journey. The reason is **not known**, and it did not come back | The next time the log shows what the page looked like |
| Container test, once | It asked for the page before the certificate was made | The test waits |
| Windows, first run | One template did not load in a folder with a shortened name (`RUNNER~1`) | The test uses the full name. In such a folder the template still fails |
| Container test with pinned images | The new file with the image names was copied into the image | Left out |
| First two runs of this branch on GitHub | Documents pointed to this page before it was written, then to a folder that the website does not have. Tests, browsers, templates and containers had passed both times | Corrected |
| Comparison with `openapi.json`, first time | Five types did not match what the server sends | Types and one answer corrected |
| Platform page, first time | Prices in rupees a hundred times too small | Corrected |
| Example in `llms.txt`, first time | Did not pass the type check | Corrected, and checked from now on |
| Lists of a category under load | 38 percent slower than before | 21 percent, see [Testing](../TESTING.md#performance) |
| Acceptance test of the benchmark | It wanted buttons where links were allowed | Corrected, and all four shops tested again |

## Not tested

Real payments, refunds and emails. Backups at a real storage service. A server on the internet. Yarn, Safari on a real device, screen readers. Load over days, or with several servers. Anything by a person who does not know the project.
