# Architecture decisions

The older decisions, such as PostgreSQL only, SQL without an ORM, no Redis and providers as plugins, are in [Architecture](../ARCHITECTURE.md#decisions). These came with the work on the whole ecosystem, on 1 January 2027.

## 1. Categories are rows, but products still name them

Products named their category with a text. Now there is a table with a tree, and the text is a foreign key to its name.

**Why:** existing shops, the SDK and links like `?category=Shirts` keep working, and the database itself carries a new name over to products and discounts. Ids in the products would have broken all of them.
**Price:** two categories of one store cannot have the same name.

## 2. Key rights are taken from the staff permissions

A secret key may have a list of the same permissions that roles use. No list means the rights of a server key, as before.

**Why:** one list to learn and one check in every route. Keys never get `staff:write` or `keys:write`, whatever is stored.

## 3. The description of the API is generated and then doubted

`openapi.json` is made from the routes of the server, the types of the SDK and the sentences of the documentation. All tests then compare each answer with it, and an undocumented field is an error.

**Why:** a description written by hand is wrong after a month. This one found five differences between types and server on the first day.
**Price:** routes that the SDK does not call need their types in `scripts/openapi-rest.ts`.

## 4. Hosting for others is a switch in the same server

Accounts, plans and invoices are five tables and one file, without effect until `PLATFORM_TOKEN` is set.

**Why:** the stores were separate already. A second product would have to be kept in step.
**Price:** payment and email accounts belong to the server. For merchants with accounts of their own this has to change first, see [Hosted service](../docs/operate/hosted.md#what-is-missing).

## 5. The platform writes invoices and never takes money

**Why:** which provider can charge every month is a question of contracts, above all in Pakistan. The step that reports a payment is one call, so any provider can be connected later.

## 6. Too many requests are reported, not blocked

The other limits of a plan refuse something new. This one would close a shop during its best hour, so a person decides.

## 7. The starter creates a shop and a server side by side

**Why:** the secrets of the server never lie in the folder of the website, and each can be moved to another place later. The React pages are shared by two templates, so that a correction is made once.
**Price:** two `package.json` files for a beginner to understand.

## 8. Templates are small, examples are complete

The templates leave out gift cards, returns and reviews. **Why:** people change a template, and everything in it that they do not need is work. The examples show the rest.

## 9. What AI assistants read is part of the package

`llms.txt` is in `@xevnox/commerce` and not only on a website. **Why:** it always belongs to the installed version, and it can be read without internet.

## 10. No PayPal and no subscriptions yet

**Why:** neither could be tried here, and code for money that nobody has tried is a risk and no feature. Each would be a plugin.
