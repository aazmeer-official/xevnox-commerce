# Docker

One command starts PostgreSQL, applies the migrations and starts the API with dashboard and background jobs.

## Start

```sh
cp .env.example .env
```

Set at least `POSTGRES_PASSWORD`, `PUBLIC_URL` and `CORS_ORIGINS`. Then:

```sh
docker compose up -d --build
docker compose run --rm api create-store "My Shop" pkr Asia/Karachi
ADMIN_PASSWORD='at least 12 characters' docker compose run --rm api create-admin you@example.com
```

The API is on http://localhost:4000, open only to this machine. Put a proxy in front, or use the one that is included:

```sh
API_DOMAIN=api.shop.example docker compose --profile https up -d --build
```

Caddy then listens on 80 and 443 and gets a certificate for the domain. The domain must already point to this machine.

`NODE_ENV`, simulated payments and private webhook addresses from `.env` are **not** passed on. A container is always a live server.

## Services

| Service | Image | Does |
| --- | --- | --- |
| `db` | `postgres:16` | Database, in the volume `pgdata`. No port is open to the outside |
| `migrate` | `xevnox-api` | Applies migrations and ends. The API waits for it |
| `api` | `xevnox-api` | API, dashboard, jobs. Uploads in the volume `media` |
| `caddy` | `caddy:2` | HTTPS. Only with `--profile https` |
| `backup` | `postgres:16` | Writes one backup to `./backups`: `docker compose run --rm backup` |
| `backup-schedule` | `postgres:16` | Makes one every day and tries it out: `docker compose --profile backup up -d backup-schedule`. See [Database](DATABASE.md#backup-and-restore) |

Every `xevnox` command works: `docker compose run --rm api doctor`.

## The image

- Built in two stages. The result has the program and its production packages, no sources, no tests, no settings. On GitHub, with the official base image, Docker reports 87 MB; on the machine where this was made, with a stand-in and an older Docker, 334 MB.
- Runs as the user `node`. The program belongs to root, the file system is read-only, all capabilities are dropped. Only the uploads and `/tmp` can be written.
- A health check asks `/health/ready` every 15 seconds.
- `docker compose stop` gives the API 40 seconds to finish and PostgreSQL 60.
- Other registries or versions: `NODE_IMAGE`, `POSTGRES_IMAGE`, `CADDY_IMAGE`.

## Only a database, for development

```sh
docker compose -f docker-compose.dev.yml up -d
```

It starts PostgreSQL with the user and password `xev` and creates `xevnox`, `xevnox_test`, `xevnox_demo` and `xevnox_load`. Run everything else with Node, see [Environment setup](ENVIRONMENT_SETUP.md).

## Backup and restore

```sh
docker compose run --rm backup
docker compose exec db createdb -U xevnox restored
docker compose run --rm -e DATABASE_URL=postgres://xevnox@db:5432/restored -e MEDIA_DIR=/tmp/media \
  --entrypoint bash backup /deploy/restore.sh /backups/xevnox-20270101T120000Z
docker compose run --rm -e DATABASE_URL=postgres://xevnox@db:5432/restored api doctor
```

## Pinned images

`node:22-slim`, `postgres:16` and `caddy:2` are names that get new content from time to time. To use exactly what you have tested, name the images by their content:

```sh
cat deploy/images.env >> .env
```

The file holds the images that the container test on GitHub runs with. A pinned image gets no security updates by itself, so renew it now and then on a machine that reaches Docker Hub: `node scripts/pin-images.mjs > deploy/images.env`, then `node scripts/docker-smoke.mjs --https`.

## The test

```sh
node scripts/docker-smoke.mjs --https
```

It builds the image and uses a project of its own, which it removes at the end. 23 checks, all passed on 1 January 2027:

the image builds; it runs as an ordinary user without settings or tests inside; database, migrations and API start in the right order; the program cannot be changed from inside; an owner has to set up two-step sign-in first; a customer buys something and staff confirm the money; simulated payments do not exist; **the API comes back after a crash; the database comes back after a crash and the API finds it again**; both stop cleanly; new containers find the old orders and pictures; HTTPS works with the certificate checked; plain HTTP leads to HTTPS; the proxy's log holds no sessions; monitoring is not public; an invented address does not get around the request limit; a backup is written; it is restored with the same orders; the restored data is consistent; the backup has checksums; another one is encrypted, restored on trial and replaces the older; the server knows about it; the daily schedule makes one at once.

**With which images:** on GitHub [with the official ones](https://github.com/aazmeer-official/xevnox-commerce/actions/runs/53166069414), `node:22-slim`, `postgres:16` and `caddy:2`, as they were that day. On the machine where this was made Docker Hub is blocked, so the same test also ran there with stand-ins:

| Official image | Stand-in |
| --- | --- |
| `node:22-slim` | Node's own 22.24.0 build from npm, on a small Ubuntu file system |
| `postgres:16` | PostgreSQL 16.16 from Ubuntu, with the start script, user, folders and stop signal of the official image, copied from its public source |
| `caddy:2` | Caddy's own 2.11.9 release, with the folders and command of the official image |

The CI repeats the test with the official images on every push.
