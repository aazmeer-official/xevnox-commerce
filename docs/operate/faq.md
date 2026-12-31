# FAQ

**Is it on npm?**
Not yet. The packages build and pass package checks, and publishing is a manual step for the owner of the `@xevnox` scope.

**Can I use it in production?**
The logic is tested, including races and repeated webhooks. It has not carried real customers yet, and the Stripe and Resend adapters have not been tried against live accounts. Test those first, start small, and keep backups.

**Do I need Redis?**
No. PostgreSQL holds the job queues and the shared limits.

**Does it work without React?**
Yes. The SDK has no framework in it. See [Plain JavaScript](/integrations/vanilla).

**Can one server run several shops?**
Yes. Each store has its own keys, products, customers, orders and staff. All stores on a server share its payment and email accounts.

**Which currencies work?**
One per store, any three-letter code that your payment provider accepts. Currencies without decimals, such as JPY, are handled. Prices in several currencies for one product are not supported.

**Can customers check out without an account?**
Yes.

**Where are card numbers stored?**
Nowhere here. The customer types them into the payment provider's form.

**How do I sell digital products?**
There is no download delivery yet. Listen to the `order.paid` [webhook](/extend/webhooks) and send the file yourself. Checkout still asks for an address and a shipping method; make a free one called "Email".
