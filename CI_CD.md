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

The workflow may only read the repository. It needs no secrets. The actions it uses are pinned to exact commits, and Dependabot proposes newer ones.

## Run it on your machine

```sh
TEST_DATABASE_URL=postgres://xev:xev@127.0.0.1:5432/xevnox_test \
DEMO_DATABASE_URL=postgres://xev:xev@127.0.0.1:5432/xevnox_demo \
pnpm ci:local
```

This reads the workflow file and runs the same commands, every job in a fresh clone of the last commit. PostgreSQL and, for the `test` job, `stripe-mock` must be running. Name jobs to run only those: `pnpm ci:local quality test`.

**Status:** all jobs passed this way, see [Testing](TESTING.md#results). The first run was worth it: the browser tests failed in the fresh clone, because they started the demo twice. They would have failed on GitHub too, and were corrected. **The workflow has never run on GitHub.** There was no repository on GitHub and no account connected. The file was checked against GitHub's schema. What only a run there can show: whether the actions, the service containers and the downloads of the browser and the base images work as written.

To start it, push the project to a repository on GitHub, on a branch called `main`. From the unpacked archive:

```sh
git init -b main && git add . && git commit -m "XEVNOX Commerce 0.2.0"
git remote add origin git@github.com:your-name/xevnox-commerce.git
git push -u origin main
```

For a protected main branch, require the five jobs.

## Archive

```sh
pnpm run archive
```

packs the last commit into `XEVNOX-FINAL-PRODUCTION.zip` and prints its checksum. It refuses to run with uncommitted changes, and stops when a needed file is missing or something unwanted got in. Files that git ignores, such as `.env`, modules and builds, cannot end up in it.

## Publish to npm

Nothing is published automatically, and nothing has been published.

1. Own the `@xevnox` organisation on npm.
2. Describe changes with `pnpm changeset`. `pnpm changeset version` then updates versions and changelogs. All packages have the same version.
3. `pnpm check && pnpm test && pnpm test:e2e`, and commit.
4. Start the workflow **release** by hand on GitHub, with an access token as the secret `NPM_TOKEN`. Or run `npm login && pnpm release` on your machine.

## Deploy

There is no automatic deployment, because there is no server yet. [Deployment](DEPLOYMENT.md#updating) describes the steps. They fit into a workflow when you have one: build the image, back up, `migrate`, start, `doctor`.
