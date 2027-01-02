# Going live

One path from nothing to a shop that sells, for one small server. It uses cash on delivery, because that needs no contract with anybody. Every other payment can be added later without changing the shop.

Plan an evening for it, and a week of trying before you tell anybody.

> [!WARNING]
> Every command here is tested, in containers and with the official images. **Nobody has walked this whole path on a rented server yet**, and no independent expert has reviewed the security. Be the careful first one: start small, with people you know.

```mermaid
flowchart LR
  visitor([Visitor]) -- https --> shop[Your shop<br>shop.example]
  visitor -- https --> caddy
  subgraph server[One server]
    caddy[Caddy<br>api.shop.example] --> api[API and dashboard]
    api --> db[(PostgreSQL)]
    backup[Backup, daily] --> db
  end
  backup -. copied away .-> away[(Storage elsewhere)]
  api --> mail[Mail service]
```

## 1. What you need

| | For |
| --- | --- |
| A server with Linux, 2 GB of memory, Docker and git | The engine |
| A domain | `api.shop.example` for the server, `shop.example` for the shop |
| An account at a mail service, with your domain verified | Receipts, password links |
| Storage at another company | Copies of the backups |

Let the name `api.shop.example` point to the server first. The certificate needs it.

On the server only the ports 22, 80 and 443 should be open. The API itself listens on this machine only, and the database on no port at all.

## 2. The code and the settings

```sh
git clone https://github.com/aazmeer-official/xevnox-commerce.git
cd xevnox-commerce
cp .env.example .env
cat deploy/images.env >> .env     # the base images that were tested
```

Put these into `.env`. All others are in [Settings](../../ENVIRONMENT_SETUP.md#settings).

```ini
POSTGRES_PASSWORD=a-long-random-one
API_DOMAIN=api.shop.example
PUBLIC_URL=https://api.shop.example
CORS_ORIGINS=https://shop.example
OPERATOR_EMAIL=you@shop.example
METRICS_TOKEN=another-long-random-one

SMTP_HOST=smtp.your-mail-service.example
SMTP_PORT=587
SMTP_USER=...
SMTP_PASSWORD=...
SMTP_FROM=orders@shop.example
```

Make the random ones with `openssl rand -hex 24`.

## 3. Start

```sh
docker compose --profile https up -d --build
docker compose run --rm api doctor
```

`doctor` checks the settings, the database and the providers. **Go on only when no line begins with `FAIL`.** Lines with `note` tell you about things that are still missing, such as the first backup. Then open `https://api.shop.example/health/ready`. It should answer, with a lock in the address bar.

## 4. Your store and your login

```sh
docker compose run --rm api create-store "My Shop" pkr Asia/Karachi
ADMIN_PASSWORD='at least 12 characters' docker compose run --rm api create-admin you@shop.example
```

`create-store` prints two keys, once. The public one goes into the shop. Keep the secret one in a password manager.

Sign in at `https://api.shop.example/admin`. You have to set up two-step sign-in first. Print the recovery codes. Then make a second owner, so that a lost phone does not lock you out.

## 5. Set up the store

In **Settings**:

- [ ] Address of the shop, and where payment pages lead back to
- [ ] Email address for messages to you
- [ ] Shipping: at least one method, otherwise nobody can order
- [ ] Taxes, if you charge any. Ask somebody who knows: the rates are only what you enter
- [ ] **Cash on delivery**, with a maximum for one order and your countries
- [ ] Bank transfer, if you want it

Then add your products. [The handbook](../handbook/README.md) explains the daily work, for people who do not program.

## 6. The shop

Build it with the real address and the public key, and put it on any host for websites.

```sh
VITE_COMMERCE_API_URL=https://api.shop.example VITE_COMMERCE_PUBLIC_KEY=pk_... npm run build
```

A Next.js shop uses `NEXT_PUBLIC_COMMERCE_API_URL` and `NEXT_PUBLIC_COMMERCE_PUBLIC_KEY`. A shop that is a folder of files has to answer `/track`, `/verify-email` and `/reset-password` with its `index.html`, see [The shops](../../DEPLOYMENT.md#the-shops).

## 7. Backups, before the first customer

```sh
docker compose --profile backup up -d backup-schedule
```

That makes one every day and tries it out. It still lies on the same machine, so:

- [ ] Encrypt them and copy them away with `deploy/offsite.sh`, see [Database](../../DATABASE.md#backup-and-restore)
- [ ] **Restore one on another computer.** A backup that nobody has restored is a hope

## 8. Be your own customer

- [ ] Order something with cash on delivery, from your phone, over mobile data
- [ ] The receipt arrives, and not in the spam folder. Its links open your shop
- [ ] Ship it, mark it as delivered, and book the cash
- [ ] Order another one, and let it "come back": mark it as returned and cancel it. The stock is right again
- [ ] Forget your password in the shop, and get back in
- [ ] Restart the server with `sudo reboot`. Everything comes back by itself

Anything odd? [Troubleshooting](../../TROUBLESHOOTING.md).

## 9. Open quietly

Sell to friends for a week or two. Look at the **Overview** every morning. Let something watch `https://api.shop.example/health/ready` and wake you when it stops answering. What else is worth an alarm: [Monitoring](../../DEPLOYMENT.md#monitoring).

Before strangers give you their data, have somebody independent look at the security.

## Later

| You want | Read |
| --- | --- |
| A newer version | [Updating](../../DEPLOYMENT.md#updating) |
| JazzCash, Easypaisa or cards | [Set up a provider](../../PAYMENTS.md#set-up-a-provider). Try its test account first |
| More visitors than one server can take | [More than one server](../../DEPLOYMENT.md#more-than-one-server) |
| The complete list | [Before you go live](../../DEPLOYMENT.md#before-you-go-live) |
