# Documentation

Who are you? Start with the page in the first row that fits.

| You are | Begin here | Then |
| --- | --- | --- |
| **New here** | [What it is](guide/introduction.md) | [Concepts](guide/concepts.md) |
| **Building a shop** | [Installation](guide/install.md) | [A new shop in one command](guide/new-shop.md), [Tutorial: a shop from an empty page](guide/tutorial.md) |
| **Running a shop**, not programming | [Handbook for shop owners](handbook/README.md) | [Roman Urdu: Dukaan ki kitaab](handbook/roman-urdu.md) |
| **Putting it on the internet** | [Going live](operate/going-live.md) | [Deployment](../DEPLOYMENT.md) |
| **Connecting another program** | [Admin SDK](admin/sdk.md) | [Webhooks](../WEBHOOKS.md), [HTTP API](../API_DOCUMENTATION.md) |
| **Extending the server** | [Plugins](extend/plugins.md) | [Architecture](../ARCHITECTURE.md) |
| **An AI assistant** | [llms.txt](../packages/commerce/llms.txt) | [Guide for AI assistants](guide/ai-assistants.md) |
| **Judging whether to use it** | [Release readiness](../project/RELEASE_READINESS.md) | [Known limitations](../project/KNOWN_LIMITATIONS.md), [Security](../SECURITY.md) |

## Everything about one subject

| Subject | Pages |
| --- | --- |
| The shop | [Products](storefront/products.md), [Categories](storefront/categories.md), [Cart](storefront/cart.md), [Checkout](storefront/checkout.md), [Orders and returns](storefront/orders.md), [Customers](storefront/customers.md), [Errors](storefront/errors.md) |
| Frameworks | [React](integrations/react.md), [Next.js](integrations/nextjs.md), [Plain JavaScript](integrations/vanilla.md), [TypeScript](storefront/typescript.md) |
| Money | [Payments](../PAYMENTS.md), [Cash on delivery](../PAYMENTS.md#cash-on-delivery), [Stripe](payments/stripe.md), [Gift cards](../GIFT_CARDS.md), [Payment security](../PAYMENT_SECURITY.md) |
| The dashboard | [Roles and keys](admin/dashboard.md), [Stock](admin/inventory.md), [Discounts](admin/discounts.md), [Shipping](admin/shipping.md), [Taxes](admin/taxes.md), [Emails](admin/emails.md), [Numbers and reports](admin/analytics.md) |
| The server | [Settings](../ENVIRONMENT_SETUP.md), [Docker](../DOCKER.md), [Database and backups](../DATABASE.md), [Troubleshooting](../TROUBLESHOOTING.md), [FAQ](operate/faq.md) |
| Reference | [SDK for shops](reference/sdk.md), [Admin SDK](reference/admin.md), [React hooks](reference/react.md), [Types](reference/types.md), [HTTP API](../API_DOCUMENTATION.md) |

## How far you can trust these pages

They are checked on every change, and a mistake stops it:

- every TypeScript example is compiled against the real packages
- the shop from the [tutorial](guide/tutorial.md) is built from that page and bought from in a browser
- the [reference](reference/sdk.md) is made from the source
- routes, permissions, events, error codes, settings and commands are compared with the source
- every link is followed

Found something unclear? That is a mistake too. [Write an issue](https://github.com/aazmeer-official/xevnox-commerce/issues/new/choose).

To read them as a website with search: `pnpm docs:dev`, then http://localhost:3100.
