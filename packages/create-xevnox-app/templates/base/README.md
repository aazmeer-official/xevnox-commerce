# __TITLE__

An online shop with its own commerce server, made with `create-xevnox-app`.

| Folder | What it is |
| --- | --- |
| `shop` | The website: __TEMPLATE__. This is where you build |
| `server` | Products, stock, prices, payments, orders, accounts, emails and the dashboard. You configure it, and do not have to program it |

## Start

You need Node.js 22 and PostgreSQL 16. Without your own PostgreSQL, `docker compose up -d` starts one.

```sh
__PM__ install
__RUN__ setup
__RUN__ dev
```

`setup` creates the database, a few sample products from `server/products.mjs` and your login, which it shows once. Then:

- Shop: http://localhost:3000
- Dashboard: http://localhost:4000/admin

Payments are simulated and emails are printed to the terminal. The discount code `WELCOME10` works.

## Change things

- **The look:** `shop.css` and the pages in `shop`.
- **Products, prices, shipping, taxes, discounts:** in the dashboard.
- **Real payments and emails:** add a plugin in `server/xevnox.config.mjs` and its keys in `server/.env`. `__RUN__ doctor` says whether everything fits together.

- **Other ports:** the shop uses 3000 (in `shop/package.json`) and the server 4000 (`PORT` in `server/.env`). If you change one, also change `PUBLIC_URL` and `CORS_ORIGINS` in `server/.env`, the address in `shop/.env.local`, and the address of the shop in the dashboard.
- **Start over:** run `DROP SCHEMA public CASCADE; CREATE SCHEMA public` in the database, then `setup` again. Everything in it is lost.
- **Pictures of products:** upload PNG, JPEG, WebP or GIF in the dashboard. The drawings of the sample products are files in `shop/public/samples`.

`__RUN__ build` and `__RUN__ start` run the finished shop as visitors will get it.

## Before it goes live

XEVNOX Commerce is a development preview. No payment or email provider was tried with a real account yet, and no shop has used it with real customers.

- Set `NODE_ENV=production` and real addresses for the server as environment variables, with https. Then payments can no longer be simulated, and staff need two-step sign-in.
- Build the shop with `__RUN__ build` and the address and public key of the live server.
- Try one real payment and one refund with every payment provider.
- Make backups, and restore one to see that it works.

The guides for all of this are in the repository of XEVNOX Commerce: `DEPLOYMENT.md`, `PAYMENTS.md` and `SECURITY.md`.

Working with an AI assistant? `AGENTS.md` tells it what exists already.
