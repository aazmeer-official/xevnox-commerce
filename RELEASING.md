# Releasing

Nothing is published automatically.

1. Own the `@xevnox` organisation on npm, and add an access token as the repository secret `NPM_TOKEN`.
2. `pnpm changeset version` updates the versions and changelogs. Commit the result.
3. `pnpm check && pnpm test && pnpm test:e2e`
4. Start the **release** workflow by hand in GitHub Actions, or run `pnpm release` locally after `npm login`.

`pnpm release` replaces `workspace:*` with real version numbers. The five packages are versioned together.
