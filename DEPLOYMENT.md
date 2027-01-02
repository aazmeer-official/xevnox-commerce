# Deployment

**The first time? Follow [Going live](docs/operate/going-live.md), step by step.** This page is for looking things up: everything around the containers, and running without them. The containers themselves are in [Docker](DOCKER.md).

## Without containers

```sh
pnpm install --frozen-lockfile
pnpm build
export NODE_ENV=production DATABASE_URL=postgres://... PUBLIC_URL=https://api.shop.example
node packages/server/dist/cli.js migrate
node packages/server/dist/cli.js doctor
node packages/server/dist/cli.js serve
```

Start it in the repository folder, so that `xevnox.config.mjs` is found, under a process manager that restarts it, for example systemd with `Restart=always`. The server needs no rights of its own and no other service than PostgreSQL.

## Before you go live

- [ ] `NODE_ENV=production`, and `doctor` has nothing to complain about.
- [ ] HTTPS in front of the API, and `PUBLIC_URL` starts with `https://`.
- [ ] `TRUST_PROXY` is the number of proxies in front of the server. Without it all visitors share the proxy's address and **one** request limit. Without a proxy leave it empty: visitors could otherwise make up their address.
- [ ] `CORS_ORIGINS` names your shops and nothing else.
- [ ] At least one payment method: cash on delivery, bank transfer, or a provider that was tried with its test account, refunds included. See [Payments](PAYMENTS.md#set-up-a-provider).
- [ ] An email provider is set, otherwise nobody can reset a password.
- [ ] In the dashboard: shop address, payment return address, alert email, shipping zones, tax rates.
- [ ] Every owner and manager has set up two-step sign-in, and at least two people are owners.
- [ ] `OPERATOR_EMAIL` is somebody who reads it.
- [ ] With containers: the base images are pinned, see [Docker](DOCKER.md#pinned-images).
- [ ] A backup runs every day, is encrypted, is stored elsewhere, and was restored once as a trial. See [Database](DATABASE.md#backup-and-restore).
- [ ] `/metrics` is read by something that wakes somebody up.

## HTTPS and reverse proxy

`deploy/Caddyfile` is ready to use and was tested with the containers. Caddy gets and renews the certificate by itself. With nginx or a load balancer:

- Pass the visitor's address on in `X-Forwarded-For`, and set `TRUST_PROXY`.
- Allow bodies of 60 MB, for files that are sold.
- Do not change the body of `/webhooks/*`. The signature covers the exact bytes.
- Keep `/metrics` inside your network.
- **Leave headers and queries out of the access log.** Sessions, keys and links from emails are in them. The Caddyfile does that.
- If you like, allow `/admin` and `/v1/admin` only from your own addresses.

The server sends security headers by itself.

## The shops

A shop made with Next.js is a Node.js server, one made with Vite is a folder of files. Both can live anywhere.

- Links in emails open `/track`, `/verify-email` and `/reset-password` with `?token=` at the shop's address. A folder of files has to answer these addresses with its `index.html`. The end of `deploy/Caddyfile` shows how.
- Payment pages send the customer back to the payment return address from the settings, with `?checkout=` and the id.
- Pages rendered on your server reach the API from one address. If you see `RATE_LIMITED` there, raise `RATE_LIMIT_MAX`. The separate strict limit for passwords stays as it is.

## Health

| Address | Answers 200 when | Use it for |
| --- | --- | --- |
| `GET /health/live` | The process runs | Restarting a process that hangs |
| `GET /health/ready`, `GET /health` | The database answers and all migrations are applied. Otherwise 503 | Load balancer, waiting during an update |

## Logs

One JSON object per line on standard output: method, path without its query, address, status, duration and a request id. The id is also in the answer as `x-request-id`, and in every error message a customer sees, so you can find the line. Tokens and keys are left out.

## Monitoring

`GET /metrics` with `Authorization: Bearer METRICS_TOKEN` speaks Prometheus' text format. Worth an alarm:

| Number | Alarm when |
| --- | --- |
| `xevnox_needs_attention{kind="payment_events"}` or `"payment_differences"` | Above 0. Money needs a person |
| `xevnox_needs_attention{kind="refunds"}` or `"emails"` | It rises |
| `xevnox_queue_length{queue="payment_events"}` | Above 0 for 10 minutes |
| `time() - xevnox_worker_last_success_seconds{job="payments"}` | Above 300: no background jobs are running |
| `xevnox_database_connections{state="waiting"}` | Above 0 for minutes |
| `xevnox_request_seconds` | The slowest 5% take longer than a second |
| `xevnox_event_loop_delay_seconds` | Above 0.2 |

Unexpected errors can go to an error tracker: `onError` in `xevnox.config.mjs` receives the error, the request id and the route, never the body or headers.

The store itself gets emails about failed refunds, disputes, payment differences, low stock, returns and webhooks that do not arrive. Set the alert address in the settings.

## More than one server

Any number of API servers can share a database. Jobs claim their rows, so nothing is sent or paid twice. Limits for passwords, codes and resets are counted in the database for all of them. The general request limit is counted per process.

- Use a storage plugin for images and files, because `MEDIA_DIR` is a folder on one machine.
- `WORKER=off` leaves the background jobs to the others.
- Mind the sum of connections, see [Database](DATABASE.md#connections).

What one small machine can do, measured: [Testing](TESTING.md#performance).

## Updating

1. Read the [release notes](RELEASE_NOTES.md).
2. Back up, and try the migration on a copy. See [Database](DATABASE.md#before-you-migrate-a-live-shop).
3. Stop the old servers, run `migrate`, start the new ones. With `docker compose up -d --build` that happens in this order by itself.
4. Run `doctor`.

On `SIGTERM` a server finishes open requests and jobs, at most 25 seconds (`SHUTDOWN_SECONDS`). Whatever is cut off is continued by the next one.

Old code does not know new tables, so there is a short break. Migrations only go forward: to go back, restore the backup.
