# FAQ

**Is it on npm?**
Not yet. Everything is ready in one package, `xevnox`, and publishing is a decision of the owner. Until then [make the file yourself](../guide/install.md#until-it-is-on-npm).

**Can I use it in production?**
The logic is tested, including crashes, races and repeated webhooks. It has not carried real customers yet, and no payment or email provider was tried with a real account. Do that first, start small, and keep backups. The path is in [Going live](going-live.md).

**Do I need Redis?**
No. PostgreSQL holds the job queues and the shared limits.

**Does it work without React?**
Yes. The SDK has no framework in it. See [Plain JavaScript](../integrations/vanilla.md).

**Can one server run several shops?**
Yes. Each store has its own keys, products, customers, orders and staff. All stores on a server share its payment and email accounts.

**Which currencies work?**
One per store, any three-letter code that your payment provider accepts. Currencies without decimals, such as JPY, are handled. Prices in several currencies for one product are not supported.

**Which payment methods work in Pakistan?**
Cash on delivery and bank transfer work at once and need no contract. JazzCash and Easypaisa need a merchant account of your own. See [Payments](../../PAYMENTS.md#providers).

**Can customers check out without an account?**
Yes. They follow, return and download with the link in their email.

**Where are card numbers stored?**
Nowhere here. The customer types them into the payment provider's form or page.

**How do I sell digital products?**
Create a product of kind `digital` and add files to its variants. Buyers get download links by email and in their account.

**What does it cost?**
Nothing. The licence is MIT: use it, change it, sell shops made with it. You pay for your server, your domain and your payment provider.

**Can I use it with cash on delivery only?**
Yes, and it is the shortest way to a real shop. See [Going live](going-live.md).

**Does the courier have a connection?**
No. Staff enter the tracking number and mark what happened. A program of yours can do the same with `admin.orders.ship`, `updateShipment` and `collectCash`.

**Can I import my products?**
With a short script and the [Admin SDK](../admin/sdk.md). There is no button for it.

**Is the dashboard available in Urdu?**
No, only in English. There is a [handbook in Roman Urdu](../handbook/roman-urdu.md). The shop is yours, so it can speak any language.

**Is there a wishlist?**
No.
