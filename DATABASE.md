# Database

PostgreSQL 16 (15 works too). It is the only place where anything is stored, apart from uploaded files.

## Set up

```sh
createdb xevnox
DATABASE_URL=postgres://user:password@127.0.0.1:5432/xevnox pnpm xevnox migrate
```

In the repository `pnpm db:migrate` does the same with the address from `.env`. No extension is required. `pg_trgm` is switched on when the database user may do that, and makes searching faster; without it the search works, only slower.

## Rules

- Money is a whole number in hundredths (paisa, cents), and in whole units for currencies like JPY that have none. Never a decimal.
- Every row that belongs to a store has a `store_id`, and the foreign keys contain it. A row of one store cannot refer to a row of another.
- Times are `timestamptz`.
- What has to be true is a constraint, not a hope in the code: no negative stock, no more reserved than there is, one order per checkout, one open payment per checkout, one idempotency key per refund.

The demo database has 55 tables with 66 foreign keys, 66 check constraints, 43 unique constraints, 173 indexes and 7 triggers.

## Tables

| Area | Tables |
| --- | --- |
| Stores and staff | `stores`, `admin_users`, `staff_roles`, `admin_sessions`, `api_keys`, `audit_logs`, `store_plugins`, `store_usage` |
| Catalogue | `products`, `variants`, `collections`, `collection_products`, `digital_files`, `reviews` |
| Stock | `locations`, `stock_levels`, `inventory_transactions` |
| Customers | `customers`, `addresses`, `sessions`, `auth_tokens` |
| Buying | `carts`, `cart_items`, `checkouts`, `checkout_discounts`, `coupons`, `shipping_zones`, `shipping_methods`, `tax_rates` |
| Orders | `orders`, `order_items`, `order_item_stock`, `order_notes`, `order_links`, `shipments`, `returns`, `return_items`, `downloads` |
| Money | `payments`, `refunds`, `payment_events`, `manual_transfers`, `gift_cards`, `gift_card_entries`, `reconciliation_runs`, `reconciliation_issues` |
| After the commit | `events`, `webhook_endpoints`, `webhook_deliveries`, `webhook_attempts`, `emails` |
| Helpers | `rate_limits`, `migrations`, and `mock_intents` and `mock_refunds` for simulated payments |

## Triggers

| Trigger | Keeps |
| --- | --- |
| `stock_level_total` | `variants.on_hand` equal to the sum of all locations |
| `gift_card_entry_booked`, `gift_card_balance_protected` | A gift card's balance equal to its ledger. No other statement can change it |
| `gift_card_entries_append_only`, `audit_logs_append_only` | The ledger and the activity log from being changed or deleted |
| `product_search_text`, `variant_search_text` | The text that the search looks at |

## Migrations

Files in `packages/server/migrations` run in order, all missing ones in **one** transaction. If one fails, nothing has changed.

- Running `migrate` twice, or on two servers at once, is safe. A lock lets one in.
- The checksum of every applied file is stored. A file that was edited afterwards stops the next run.
- Migrations only go forward. To go back, restore the backup you made before.

| File | Adds |
| --- | --- |
| `001_init` to `003_phase3` | The first three phases |
| `004_payment_ledger` | Several payments per order, refund groups, stored provider messages, transfers, gift cards, reconciliation |
| `005_commerce` | Collections, files for sale, locations, zones, tax rules, returns, reviews, roles |
| `006_speed` | Indexes and the search text |
| `007_late_payments` | How long an abandoned JazzCash or Easypaisa request is still asked about |
| `008_audit` | A download only for a file of the same store, a payment only for the order of its own checkout. Stops without changing anything when old rows break one of the rules |
| `009_staff_mfa` | Two-step sign-in and recovery codes for staff |
| `010_backup_runs` | When the last backup was made |
| `011_categories_keys` | Categories as a tree, keys with few rights and an end |
| `012_platform` | Accounts, plans, subscriptions and invoices of a hosted service |
| `013_staff_reset_emails` | Password reset for staff, and what became of each email |
| `014_cash_on_delivery` | What is still due for an order, and what never came |

`005` computes each old order line's share of discount and tax, to the last paisa. `upgrade.test.ts` runs all of this on a database that the phase 3 version has filled, and compares every amount, unit and account before and after.

### Before you migrate a live shop

Try it on a copy first:

```sh
deploy/backup.sh ./backups                                            # needs DATABASE_URL
createdb xevnox_copy
DATABASE_URL=postgres://user:password@127.0.0.1:5432/xevnox_copy deploy/restore.sh ./backups/xevnox-...
DATABASE_URL=postgres://user:password@127.0.0.1:5432/xevnox_copy pnpm xevnox migrate
DATABASE_URL=postgres://user:password@127.0.0.1:5432/xevnox_copy pnpm xevnox doctor
```

Then stop the servers, migrate the real database, start the new version. `006_speed` creates indexes and blocks writes while it does: 1.1 seconds on a shop with 50,000 orders. A migration that has to wait more than 15 seconds for a lock gives up and changes nothing.

PgBouncer was not tested. If you use it, choose session mode: the daily reconciliation holds a lock for its whole session.

## Connections

Each server process uses at most `DATABASE_POOL_MAX` connections, 10 by default. More did not make the load test faster, see [Testing](TESTING.md#how-many-database-connections). Keep the sum over all servers below PostgreSQL's `max_connections` (100 by default).

A query may run for 10 seconds, a request waits at most 10 seconds for a connection, and a transaction that does nothing for 30 seconds is ended.

## Is the data right?

```sh
pnpm xevnox doctor
```

It checks 15 rules over all data, among them: stock equals the sum of its movements, reserved stock equals the open checkouts, every gift card balance equals its ledger, the payments of an order add up to its total, nobody was refunded more than they paid, every cancelled order was refunded. The list is in `packages/server/src/integrity.ts`. The crash, concurrency and load tests run the same checks.

## Backup and restore

```sh
DATABASE_URL=postgres://... MEDIA_DIR=.media deploy/backup.sh ./backups
```

This writes one folder with the database, the uploaded files and checksums. The shop keeps running. The folder gets its final name only when everything worked. Three settings add to it:

| Setting | Does |
| --- | --- |
| `BACKUP_VERIFY=1` | Restores the dump into a database of its own, compares it and removes it again, every time |
| `BACKUP_CERT=backup.crt` | Encrypts database and files. Only the private key can open them, and it does not belong on the server |
| `BACKUP_KEEP=14` | Deletes all but the newest 14. Without it nothing is ever deleted |

The tools `pg_dump` and `psql` need the same main version as the server. The script checks that and stops otherwise. The containers have the right ones.

Make the key pair once, on your own computer, and copy only `backup.crt` to the server. **Without `backup.key` nobody can read the backups, also not you.** Keep it in two places.

```sh
openssl req -x509 -newkey rsa:3072 -nodes -days 3650 -subj /CN=backup -keyout backup.key -out backup.crt
```

To restore an encrypted backup, add `BACKUP_KEY=backup.key BACKUP_CERT=backup.crt` to the command below. Opening one needs about as much memory as the file is large.

**Every day, with containers:** `docker compose --profile backup up -d backup-schedule` does all of this at 2 o'clock UTC. When the newest backup is older than 26 hours, `doctor` fails, the log and `/metrics` say so, and `OPERATOR_EMAIL` gets an email. Without containers, call the script from cron.

**Somewhere else:** the files still lie on the same machine. `deploy/offsite.sh` copies the newest finished backup away with [rclone](https://rclone.org), which speaks to most storage services, and then reads every byte back to prove that the copy is whole. It refuses a backup that is not encrypted.

```sh
rclone config                                                     # once: name the place, for example "remote"
deploy/offsite.sh /srv/xevnox/backups remote:my-bucket/xevnox     # OFFSITE_KEEP_DAYS=90 deletes older ones over there
```

Every day, after the backup, as a cron line on the host. Write to yourself when it fails, because a copy that stopped long ago is found out on the worst day:

```sh
30 3 * * * /srv/xevnox/deploy/offsite.sh /srv/xevnox/backups remote:my-bucket/xevnox || echo "No copy of the backup" | mail -s "XEVNOX backup" you@example.com
```

`backup.test.ts` does this with an S3 service on the same machine: copy, download, restore, compare. A storage account of your own is the part that only you can try.

```sh
createdb xevnox_restored
DATABASE_URL=postgres://.../xevnox_restored MEDIA_DIR=new-media deploy/restore.sh ./backups/xevnox-20270101T120000Z
DATABASE_URL=postgres://.../xevnox_restored pnpm xevnox migrate
DATABASE_URL=postgres://.../xevnox_restored pnpm xevnox doctor
```

`restore.sh` refuses a database that is not empty, so it can never overwrite a shop. Point `DATABASE_URL` and `MEDIA_DIR` at the restored data and restart. `node scripts/docker-smoke.mjs` does all of this with containers and compares the orders.

A backup holds personal data, webhook secrets, password hashes and the keys of two-step sign-in. Encrypt it and keep it away from the server.

**After a restore, run a reconciliation for the days since the backup.** Payments that customers made in between are missing here but exist at the provider.

## What is kept, and for how long

| Data | Kept |
| --- | --- |
| Orders, payments, refunds, gift card ledger, activity log | For ever |
| `payment_events` | For ever on purpose: it is what makes a repeated message harmless |
| Events and webhook deliveries | 30 days after they were handled |
| Emails | The recipient and template for 180 days. The text is wiped as soon as it is sent |
| Carts that led to nothing | 30 days after they expired |
| Sessions, links, limits | Until they expire |

Deleting a customer account removes the profile, addresses, sessions and emails and takes the name, email and address off past orders. Amounts stay, because the store needs them for its books.
