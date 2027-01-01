# From nothing to a running shop

The short way with one server and containers. Each step links to the page with the details. **Nobody has walked it on a real server yet**; the containers and every command are tested, on this machine and on GitHub.

1. **A server** with Linux, 2 GB of memory and Docker. Two names that point to it, for example `api.shop.example` and `shop.example`.
2. **The code:** `git clone`, then `cp .env.example .env`.
3. **Settings** in `.env`: a strong `POSTGRES_PASSWORD`, `PUBLIC_URL=https://api.shop.example`, `CORS_ORIGINS=https://shop.example`, the keys of your payment and email provider, `OPERATOR_EMAIL`, `METRICS_TOKEN`. All of them: [Environment setup](../ENVIRONMENT_SETUP.md#settings).
4. **Pin the images:** `node scripts/pin-images.mjs >> .env`.
5. **Start with HTTPS:** see [Docker](../DOCKER.md). Migrations run by themselves before the server starts.
6. **Ask the doctor:** `docker compose run --rm api doctor`. Go on only when it finds nothing.
7. **A store and your login:** `create-store "My Shop" pkr Asia/Karachi`, then `create-admin`. Sign in at `/admin` and set up two-step sign-in. Make a second owner.
8. **In the dashboard:** the address of the shop, where payment pages lead back to, the alert address, shipping, taxes.
9. **The shop:** build it with the public key and the address of the API, and put it on any host. See [The shops](../DEPLOYMENT.md#the-shops).
10. **One real purchase** with a small amount, and its refund. Look at both in the dashboard of your payment provider.
11. **Backups:** start the daily schedule, copy them elsewhere, and restore one on another machine. See [Database](../DATABASE.md#backup-and-restore).
12. **Somebody who wakes up:** monitoring as in [Deployment](../DEPLOYMENT.md#monitoring).

The complete list before going live is in [Deployment](../DEPLOYMENT.md#before-you-go-live). Updating and going back: [Updating](../DEPLOYMENT.md#updating).

For stores of other people on the same server, read [Hosted service](../docs/operate/hosted.md) first. It is not ready for that without more work.
