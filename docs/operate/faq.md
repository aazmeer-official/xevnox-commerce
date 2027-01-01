# FAQ

**Is it on npm?**
Not yet. The packages build and pass package checks, and publishing is a manual step for the owner of the `@xevnox` scope.

**Can I use it in production?**
The logic is tested, including crashes, races and repeated webhooks. It has not carried real customers yet, and no payment or email provider was tried with a real account. Do that first, start small, and keep backups. The list is in [Deployment](../../DEPLOYMENT.md#before-you-go-live).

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

**Is there a wishlist?**
No. It was not among the requirements.
