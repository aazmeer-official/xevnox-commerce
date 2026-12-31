# Admin dashboard

The server serves it at `/admin`. Create the first login on the command line:

```sh
ADMIN_PASSWORD='at least 12 characters' node packages/server/dist/cli.js create-admin you@example.com
```

With more than one store, add the store id and a role: `create-admin you@example.com store_... manager`.

## Roles

| Can | Support | Manager | Owner |
| --- | :-: | :-: | :-: |
| See products, orders and customers | yes | yes | yes |
| Ship orders | yes | yes | yes |
| Edit products, stock and discounts | | yes | yes |
| Cancel and refund | | yes | yes |
| Analytics | | yes | yes |
| Settings, webhooks, staff, API keys, activity log | | | yes |

The server checks the role on every request; the dashboard only hides what would be refused. Changing a role or removing a person signs them out at once. A store always keeps one owner.

## API keys

Public keys (`pk_`) go in storefronts, secret keys (`sk_`) on your servers. A new key is shown once, afterwards only its last four characters. To rotate a key, create a new one, switch your site over, then revoke the old one.

A secret key can do everything an owner can, except manage staff and API keys.

## Activity

The Activity page shows who changed what: products, stock, orders, refunds, settings, staff and keys.
