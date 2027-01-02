# CI and releases

## What runs on every push

`.github/workflows/ci.yml` has five jobs. The last one needs the other four.

| Job | Does |
| --- | --- |
| `quality` | Installs with the frozen lockfile, lint, formatting, types, documentation examples, package contents, browser boundaries, secrets, documentation site, known vulnerabilities |
| `test` | Builds, unit tests, integration tests with PostgreSQL 16 and Stripe's `stripe-mock` |
| `e2e` | Production builds of the three shops, every journey in Chromium, and a search for secrets in what browsers download |
| `docker` | Builds the image and runs the container test with HTTPS, crashes, backup and restore |
| `archive` | Creates `XEVNOX-FINAL-PRODUCTION.zip`, unpacks it in an empty folder, installs, builds and tests it there, and uploads it |

Two more workflows run for every proposed change and once a week:

| Workflow | Does |
| --- | --- |
| `systems.yml` | Every journey in Firefox and WebKit, and a new project from every template on Windows and macOS, made with `xevnox create` |
| `codeql.yml` | GitHub's own scanner for security mistakes. What it finds is in the log and under **Security** |

`pages.yml` publishes this documentation as a website and `release.yml` the packages. Both wait until somebody starts them, and nobody has.

The workflow may only read the repository. It needs no secrets. The actions it uses are pinned to exact commits, and Dependabot proposes newer ones.

## Run it on your machine

```sh
TEST_DATABASE_URL=postgres://xev:xev@127.0.0.1:5432/xevnox_test \
DEMO_DATABASE_URL=postgres://xev:xev@127.0.0.1:5432/xevnox_demo \
pnpm ci:local
```

This reads the workflow file and runs the same commands, every job in a fresh clone of the last commit. PostgreSQL and, for the `test` job, `stripe-mock` must be running. Name jobs to run only those: `pnpm ci:local quality test`.

## Status

The workflow runs on GitHub. [All five jobs passed](https://github.com/aazmeer-official/xevnox-commerce/actions/runs/53166069414) for commit `62f1a24` on 1 January 2027, with the official base images of the containers. The [list of runs](https://github.com/aazmeer-official/xevnox-commerce/actions) shows how it is today.

The [first run](https://github.com/aazmeer-official/xevnox-commerce/actions/runs/53164385852) failed in three jobs, although everything had passed on the machine where this was made:

| Job | Why it failed | What was changed |
| --- | --- | --- |
| `test` | GitHub's machine has newer PostgreSQL tools than the database. A backup made with them could not be restored | `deploy/backup.sh` refuses tools of another version and says which are needed. The CI uses version 16 |
| `e2e` | A receiver that cannot be reached, under a name with an IPv6 and an IPv4 address, gives an error without a text. **The server took that for a delivered webhook** | Only an answer counts as delivered, and the reason is always written down |
| `docker` | The test read the backups directly. They belong to root, and GitHub's user is not root | The test looks through a container |

The second one was a mistake in the product, the first a trap for whoever runs it. Both have a test now.

The four contract tests with `stripe-mock` run in the job `test`. The job `archive` has no `stripe-mock` and skips them.

For a protected main branch, require the five jobs. The repository has no such rule yet.

## Archive

```sh
pnpm run archive
```

packs the last commit into `XEVNOX-FINAL-PRODUCTION.zip` and prints its checksum. It refuses to run with uncommitted changes, and stops when a needed file is missing or something unwanted got in. Files that git ignores, such as `.env`, modules and builds, cannot end up in it.

## Publish to npm

Nothing is published automatically, and nothing has been published.

There are two ways. Once published, a version can never be replaced, and after three days hardly be removed.

**The one package `xevnox`.** It needs no organisation, only an account on npm. The name was free on 2 January 2027.

1. On npm make a granular access token with **Read and write** for all packages, **Bypass two-factor authentication** and a short life, and save it on GitHub under **Settings, Environments, npm** as the secret `NPM_TOKEN`. Never put it into a file or a chat.
2. Start the workflow **release** and choose `xevnox`. It builds, runs the package check and publishes. On your own machine it is `npm login && pnpm release:one`.
3. Then delete the token. npm plans to end publishing with such tokens on 28 February 2027. For later versions add a trusted publisher in the settings of the package on npm: GitHub Actions, this repository, `release.yml`, environment `npm`. It needs no secret.
4. Look at it from an empty folder: `npx xevnox create my-store`. Then take the notes "not on npm yet" out of the documentation.

**All packages separately.**

1. Own the organisation `xevnox` on npm.
2. Describe changes with `pnpm changeset`. `pnpm changeset version` then updates versions and changelogs. All packages have the same version.
3. `pnpm check && pnpm test && pnpm test:e2e`, and commit.
4. Start the workflow **release** with the choice `all`. Or run `npm login && pnpm release` on your machine.

## Deploy

There is no automatic deployment, because there is no server yet. [Deployment](DEPLOYMENT.md#updating) describes the steps. They fit into a workflow when you have one: build the image, back up, `migrate`, start, `doctor`.
