# Deployment

## Docker

```sh
export POSTGRES_PASSWORD="$(openssl rand -hex 24)"
export CORS_ORIGINS=https://shop.example
export PUBLIC_URL=https://api.shop.example
docker compose up --build -d
docker compose exec api npx xevnox create-store "My Shop" usd UTC
docker compose exec -e ADMIN_PASSWORD='at least 12 characters' api npx xevnox create-admin you@example.com
```

Keep the password: the database remembers it. Migrations run when the container starts. Uploaded images are kept in the `media` volume.

## Without Docker

```sh
pnpm install --frozen-lockfile
pnpm build
NODE_ENV=production DATABASE_URL=postgres://... node packages/server/dist/cli.js migrate
NODE_ENV=production DATABASE_URL=postgres://... node packages/server/dist/cli.js serve
```

Run it from the repository folder so that `xevnox.config.mjs` is found, under a process manager that restarts it. On `SIGTERM` it finishes running requests and jobs, then stops.

## Before you go live

- [ ] HTTPS in front of the API. Tokens and passwords travel in requests.
- [ ] `NODE_ENV=production`.
- [ ] `TRUST_PROXY` set to the number of proxies in front of the server, usually `1`. Without it, all visitors appear to share the proxy's address **and one rate limit**. Do not set it when there is no proxy: visitors could then invent their address.
- [ ] `CORS_ORIGINS` lists your storefronts and nothing else.
- [ ] Stripe keys and webhook, tried with test keys first.
- [ ] An email provider, or customers cannot reset passwords.
- [ ] Database backups, and one restore that you have tried.

## More than one server

Several copies can run against one database. Jobs claim their work with row locks, so nothing is sent twice by two workers. Sign-in, password reset and coupon limits are counted in the database and hold across all copies. The general request limit is counted per copy.

With more than one server, use a storage plugin for images, because `MEDIA_DIR` is a local folder.

## Next.js storefronts

Pages rendered on your server reach the API from one address. If you see `RATE_LIMITED` there, raise `RATE_LIMIT_MAX` or point `COMMERCE_API_URL` at an internal address.

## Updating

Back up, pull, `pnpm install`, `pnpm build`, `migrate`, restart. Migrations only go forward.
