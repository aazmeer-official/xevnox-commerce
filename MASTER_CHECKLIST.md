# Master checklist

Every requirement with its state and the evidence for it. `pnpm check` opens every file named here and looks for every quoted test title or word, so a claim cannot outlive its code. It cannot judge whether the evidence is good. For that, open it.

| Source | Requirements | Tested | Implemented | Partial | Missing | Needs something from outside | Not applicable |
| --- | --: | --: | --: | --: | --: | --: | --: |
| Phase 3 contract | 225 | 151 | 74 | 0 | 0 | 0 | 0 |
| Original prompt, sections 2 and 4 to 31 | 579 | 237 | 320 | 1 | 3 | 3 | 15 |
| Final directive, sections 1 to 17 | 366 | 239 | 113 | 0 | 0 | 9 | 5 |
| **Together** | **1170** | **627** | **507** | **1** | **3** | **12** | **20** |

| State | Means |
| --- | --- |
| **Tested** | Built, and a test that was run is named in its evidence |
| **Implemented** | Built, and the evidence names the source or a document but no test of its own. Often it is covered by tests of something larger, but that is not claimed here |
| **Needs something from outside** | Built and tried with a stand-in. The last step needs an account, a network or a service that was not available |
| **Independently verified** | Not a column, because it is true for almost nothing. The review of 1 January 2027 ran no test. It confirmed by its own calculation the checksum of the archive and the signature of JazzCash's worked example, and by reading that prices are calculated on the server |

Earlier versions of this list called both of the first two states "completed". That was too generous, and the review also showed that a tick is no proof: the requirements on idempotent payment starts, on stores kept apart by the database and on refunds were ticked while they had [defects](SECURITY.md#found-by-the-second-review). Those are corrected and tested now. Others may still be hidden.

Many requirements appear in more than one source. They are listed each time, so every line of the originals can be found again.

## What is not completed

| Id | Requirement | State | Why |
| --- | --- | --- | --- |
| `P8.1` | Stripe | external | Built and tested with stand-ins. A real payment needs an account |
| `P8.2` | PayPal | missing | No adapter. It was named as a future one. The interface is ready |
| `P8.3` | Other international gateways | missing | The same |
| `P8.4` | Regional payment providers | external | The two gateways need a merchant account for a real payment. Bank transfer needs nothing |
| `P15.12` | Resend or another suitable provider | external | A real email needs an API key |
| `P25.15` | Subscription plans | missing | The prompt says to consider it for a later cloud service |
| `P25.17` | Billing integration points | partial | Requests per store and day are counted. There are no plans or invoices |
| `X11.4` | Build every required image where the environment permits | external | Built on stand-ins for the official base images, because Docker Hub is blocked here. See `DOCKER.md` |
| `X12.12` | Run it on GitHub | external | Needs a repository on GitHub |
| `X13.1` | Test mode | external | Needs STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET |
| `X13.2` | Real payment initiation | external | Needs the same and the publishable key |
| `X13.4` | Refunds | external | Needs the same |
| `X13.7` | Email delivery | external | Needs RESEND_API_KEY and a verified domain |
| `X13.15` | JazzCash | external | Needs merchant ID, password and integrity salt |
| `X13.16` | Easypaisa | external | Needs store ID, account number, user name and password |
| `X13.18` | Supported card payment providers | external | Cards through Stripe or JazzCash's page. Needs an account |

## How the numbers compare

The count of the contract has not changed: 225 tasks in the groups A to K, with the same ids in the same order. The report of Phase 3 said that 223 were complete.

| Task | Phase 3 said | Now |
| --- | --- | --- |
| `H15` Gift card foundation | Not done | Done, as a full ledger with its own tests |
| `K10` Docker setup instructions | Partial, the image was never built | Done. The containers were built and run |
| The other 223 | Complete | Checked again against the source. Two were weaker than reported: the fixed order of one payment per order (`I`, payments) had to be rebuilt for gift cards, and limits, roles and reports had the gaps listed in [Security](SECURITY.md#what-the-audit-found) |

The original prompt never had numbers for its requirements. Here every bullet of its sections 2 and 4 to 31 counts as one. Section 3 is a proposed folder structure, 1 and 32 to 34 describe goals and ways of working.

## Part 1: Phase 3 contract

### A. React SDK

20 tested and 5 implemented, of 25.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| A1 | Create the React package inside the existing monorepo | implemented | `packages/commerce-react/package.json` |
| A2 | Integrate it with the existing core Commerce SDK | implemented | `provider.tsx`: "createCommerce" |
| A3 | Implement CommerceProvider | tested | `provider.tsx`: "CommerceProvider", `hooks.test.tsx`: "explains wrong setup" |
| A4 | Implement useCommerce | implemented | `provider.tsx`: "useCommerce" |
| A5 | Implement useProducts | tested | `hooks.ts`: "function useProducts", `hooks.test.tsx`: "shares one request between components" |
| A6 | Implement useProduct | tested | `hooks.ts`: "function useProduct(", `hooks.test.tsx`: "keeps results apart when the id changes quickly" |
| A7 | Implement useCart | tested | `hooks.ts`: "function useCart(", `hooks.test.tsx`: "updates every component and applies quick clicks in order" |
| A8 | Implement useAddToCart | tested | `hooks.ts`: "useAddToCart", `hooks.test.tsx`: "updates every component and applies quick clicks in order" |
| A9 | Implement useUpdateCartItem | tested | `hooks.ts`: "useUpdateCartItem", `hooks.test.tsx`: "updates every component and applies quick clicks in order" |
| A10 | Implement useRemoveFromCart | tested | `hooks.ts`: "useRemoveFromCart", `stores.spec.ts`: "compare, buy a variant with a coupon" |
| A11 | Implement useCheckout | tested | `hooks.ts`: "function useCheckout", `hooks.test.tsx`: "sends it to quote and checkout" |
| A12 | Implement useOrders | tested | `hooks.ts`: "function useOrders", `hooks.test.tsx`: "refreshes an order after a return" |
| A13 | Implement useCustomer | tested | `hooks.ts`: "function useCustomer", `stores.spec.ts`: "an account: confirm the email, forget the password, keep addresses" |
| A14 | Implement useAuth | tested | `hooks.ts`: "function useAuth", `hooks.test.tsx`: "does not call the server for guests" |
| A15 | Implement useCoupons | tested | `hooks.ts`: "function useCoupons", `hooks.test.tsx`: "remembers a valid coupon" |
| A16 | Implement loading states | tested | `query.ts`: "isLoading", `hooks.test.tsx`: "reports errors, not-found and recovers with refetch" |
| A17 | Implement error states | tested | `query.ts`: "error", `hooks.test.tsx`: "reports errors, not-found and recovers with refetch" |
| A18 | Implement proper TypeScript types | implemented | `query.ts`: "interface QueryResult", `packages/commerce-react/tsconfig.json` |
| A19 | Prevent unnecessary API requests where practical | tested | `hooks.test.tsx`: "shares one request between components and strict-mode remounts" |
| A20 | Ensure hooks handle asynchronous operations correctly | tested | `hooks.test.tsx`: "keeps results apart when the id changes quickly" |
| A21 | Ensure provider configuration is validated | tested | `hooks.test.tsx`: "explains wrong setup" |
| A22 | Add React package exports | tested | `packages/commerce-react/package.json`: "exports", `check-packages.mjs` |
| A23 | Add build configuration | implemented | `packages/commerce-react/tsconfig.json` |
| A24 | Add package-level tests | tested | `hooks.test.tsx` |
| A25 | Add a working React example | tested | `examples/react-store/src/app.tsx`, `stores.spec.ts`: "Kilohertz, the React store" |

### B. Next.js

10 tested and 4 implemented, of 14.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| B1 | Next.js integration package | implemented | `packages/commerce-next/package.json` |
| B2 | App Router compatibility | tested | `examples/nextjs-store/app/layout.tsx`, `stores.spec.ts`: "Taana, the Next.js store" |
| B3 | Server-side product fetching | tested | `packages/commerce-next/src/server.ts`: "getProducts", `next.test.ts`: "caches with tags, and can opt out" |
| B4 | Client-side cart integration | implemented | `packages/commerce-next/src/client.tsx`, `examples/nextjs-store/components/cart.tsx` |
| B5 | Checkout integration | tested | `examples/nextjs-store/components/checkout.tsx`, `customer.spec.ts`: "customer journey" |
| B6 | Product page data helpers | tested | `next.test.ts`: "turns a missing product into null or the not-found page" |
| B7 | Category/product listing helpers | tested | `packages/commerce-next/src/server.ts`: "getCategories", `next.test.ts`: "loads collections, related products and reviews" |
| B8 | Proper environment configuration | tested | `next.test.ts`: "prefers the private API address and names the variable that is missing" |
| B9 | Server-only configuration separation | implemented | `packages/commerce-next/src/server.ts`: "server-only" |
| B10 | Client/server boundary protection | tested | `check-boundaries.mjs` |
| B11 | Secure handling of public and private credentials | tested | `next.test.ts`: "refuses to run when a secret key has a NEXT_PUBLIC_ name", `check-secrets.mjs` |
| B12 | TypeScript support | implemented | `packages/commerce-next/tsconfig.json` |
| B13 | Build and export configuration | tested | `packages/commerce-next/package.json`: "exports", `check-packages.mjs` |
| B14 | Example Next.js storefront | tested | `examples/nextjs-store/app/page.tsx`, `stores.spec.ts`: "Taana, the Next.js store" |

### C. Storefronts

23 tested and 7 implemented, of 30.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| C1 | Homepage | implemented | `examples/nextjs-store/app/page.tsx` |
| C2 | Product listing | tested | `examples/nextjs-store/app/shop/page.tsx`, `stores.spec.ts`: "search, collections and sold-out sizes" |
| C3 | Product details | tested | `examples/nextjs-store/app/shop/[slug]/page.tsx`, `customer.spec.ts`: "customer journey" |
| C4 | Product images | implemented | `product-pair.tsx`, `demo-data.mjs`: "ajrak-kurta" |
| C5 | Variants where supported | tested | `buy-box.tsx`, `stores.spec.ts`: "search, collections and sold-out sizes" |
| C6 | Cart | tested | `examples/nextjs-store/components/cart.tsx`, `customer.spec.ts`: "customer journey" |
| C7 | Quantity management | tested | `customer.spec.ts`: "One more Ajrak kurta" |
| C8 | Coupon application | tested | `customer.spec.ts`: "a wrong discount code explains itself" |
| C9 | Checkout | tested | `examples/nextjs-store/components/checkout.tsx`, `customer.spec.ts`: "customer journey" |
| C10 | Order confirmation | tested | `examples/nextjs-store/components/order.tsx`, `customer.spec.ts`: "is confirmed" |
| C11 | Customer account/order history where supported | tested | `examples/nextjs-store/components/account.tsx`, `customer.spec.ts`: "Order #" |
| C12 | Responsive mobile layout | implemented | `examples/nextjs-store/app/globals.css`: "@media" |
| C13 | Homepage | tested | `examples/react-store/src/app.tsx`, `stores.spec.ts`: "Kilohertz, the React store" |
| C14 | Product categories | implemented | `examples/react-store/src/app.tsx`: "useCategories" |
| C15 | Product listing | tested | `range.tsx`, `stores.spec.ts`: "Results for keyboard" |
| C16 | Product details | tested | `range.tsx`, `stores.spec.ts`: "Low-profile keyboard" |
| C17 | Product specifications | implemented | `range.tsx`: "attributes" |
| C18 | Cart | tested | `examples/react-store/src/cart.tsx`, `stores.spec.ts`: "Subtotal $268.00" |
| C19 | Checkout | tested | `examples/react-store/src/checkout.tsx`, `stores.spec.ts`: "Place order" |
| C20 | Order confirmation | tested | `examples/react-store/src/payment.tsx`, `stores.spec.ts`: "is confirmed" |
| C21 | Inventory-aware product availability | tested | `stores.spec.ts`: "Out of stock" |
| C22 | Responsive layout | implemented | `examples/react-store/src/style.css`: "@media" |
| C23 | Homepage | tested | `shelves.js`, `stores.spec.ts`: "Nukkar, the plain JavaScript store" |
| C24 | Product catalogue | tested | `shelves.js`, `stores.spec.ts`: "9 things on the shelf" |
| C25 | Product details | tested | `shelves.js`, `stores.spec.ts`: "Olive soap" |
| C26 | Search and filtering where supported | tested | `stores.spec.ts`: "Filters live in the address" |
| C27 | Cart | tested | `counter.js`, `stores.spec.ts`: "Put in basket" |
| C28 | Checkout | tested | `counter.js`, `stores.spec.ts`: "Go to the counter" |
| C29 | Order history | tested | `examples/vanilla-js-store/src/account.js`, `stores.spec.ts`: "Your orders" |
| C30 | Responsive layout | implemented | `examples/vanilla-js-store/src/style.css`: "@media" |

### D. Documentation website

1 tested and 25 implemented, of 26.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| D1 | Introduction | implemented | `docs/guide/introduction.md` |
| D2 | What is XEVNOX Commerce? | implemented | `docs/guide/introduction.md`: "What is XEVNOX Commerce?" |
| D3 | Architecture overview | implemented | `ARCHITECTURE.md` |
| D4 | Installation | implemented | `ENVIRONMENT_SETUP.md` |
| D5 | Environment setup | implemented | `ENVIRONMENT_SETUP.md`: "Settings" |
| D6 | Backend setup | implemented | `ENVIRONMENT_SETUP.md`: "Your own shop" |
| D7 | Database setup | implemented | `DATABASE.md`: "Set up" |
| D8 | SDK initialization | implemented | `docs/guide/quick-start.md`: "Create the client", `ENVIRONMENT_SETUP.md`: "SDK options" |
| D9 | Products API | implemented | `docs/storefront/products.md` |
| D10 | Categories API | implemented | `docs/storefront/categories.md` |
| D11 | Cart API | implemented | `docs/storefront/cart.md` |
| D12 | Checkout API | implemented | `docs/storefront/checkout.md` |
| D13 | Payment integration | implemented | `PAYMENTS.md` |
| D14 | Stripe configuration | implemented | `docs/payments/stripe.md` |
| D15 | Orders API | implemented | `docs/storefront/orders.md` |
| D16 | Customer authentication | implemented | `docs/storefront/customers.md` |
| D17 | Admin dashboard | implemented | `docs/admin/dashboard.md` |
| D18 | React integration | implemented | `docs/integrations/react.md` |
| D19 | Next.js integration | implemented | `docs/integrations/nextjs.md` |
| D20 | Webhooks | implemented | `WEBHOOKS.md` |
| D21 | Error handling | implemented | `docs/storefront/errors.md` |
| D22 | TypeScript examples | tested | `docs/storefront/typescript.md`, `check-docs.mjs`: "type-check" |
| D23 | Deployment | implemented | `DEPLOYMENT.md` |
| D24 | Troubleshooting | implemented | `TROUBLESHOOTING.md` |
| D25 | Security recommendations | implemented | `SECURITY.md` |
| D26 | FAQ | implemented | `docs/operate/faq.md` |

### E. Analytics

11 tested and 1 implemented, of 12.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| E1 | Total sales | tested | `analytics.ts`: "gross", `reports.test.ts`: "adds up to what really happened" |
| E2 | Total orders | tested | `analytics.ts`, `reports.test.ts`: "adds up to what really happened" |
| E3 | Average order value | tested | `analytics.ts`: "averageOrderValue", `reports.test.ts`: "averageOrderValue" |
| E4 | Revenue over time | tested | `analytics.ts`: "series", `analytics-webhooks-plugins.test.ts`: "separates gross, refunded and net, by local day" |
| E5 | Order status breakdown | tested | `analytics.ts`: "orderStatus", `analytics-webhooks-plugins.test.ts`: "reports status, best sellers, coupons, refunds and low stock" |
| E6 | Best-selling products | tested | `analytics.ts`: "bestSellers", `analytics-webhooks-plugins.test.ts`: "reports status, best sellers, coupons, refunds and low stock" |
| E7 | Low-stock products | tested | `analytics.ts`: "lowStock", `analytics-webhooks-plugins.test.ts`: "reports status, best sellers, coupons, refunds and low stock" |
| E8 | Coupon usage statistics | tested | `analytics.ts`: "coupons", `analytics-webhooks-plugins.test.ts`: "reports status, best sellers, coupons, refunds and low stock" |
| E9 | Refund statistics | tested | `analytics.ts`: "refunds", `analytics-webhooks-plugins.test.ts`: "leaves out refunds of payments without an order" |
| E10 | Date-range filtering | tested | `analytics-webhooks-plugins.test.ts`: "with inclusive ends", "handles a day that is 23 hours long" |
| E11 | Analytics API endpoints | implemented | `admin-orders-routes.ts`: "/v1/admin/analytics" |
| E12 | Admin dashboard analytics integration | tested | `packages/server/admin/app.js`, `admin.spec.ts`: "analytics", "Overview" |

### F. Outgoing webhooks

19 tested and 4 implemented, of 23.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| F1 | order.created | tested | `analytics-webhooks-plugins.test.ts`: "delivers signed order events after commit" |
| F2 | order.paid | tested | `analytics-webhooks-plugins.test.ts`: "order.paid" |
| F3 | order.cancelled | tested | `orders.ts`: "order.cancelled", `analytics-webhooks-plugins.test.ts`: "delivers signed order events after commit" |
| F4 | order.refunded | tested | `payments.ts`: "order.refunded", `analytics-webhooks-plugins.test.ts`: "delivers signed order events after commit" |
| F5 | order.shipped | implemented | `orders.ts`: "order.shipped" |
| F6 | order.delivered | implemented | `orders.ts`: "order.delivered" |
| F7 | product.created | tested | `catalog.ts`: "product.created", `analytics-webhooks-plugins.test.ts`: "sends product, inventory and coupon events" |
| F8 | product.updated | tested | `catalog.ts`: "product.updated", `analytics-webhooks-plugins.test.ts`: "sends product, inventory and coupon events" |
| F9 | inventory.updated | tested | `inventory.ts`: "inventory.updated", `analytics-webhooks-plugins.test.ts`: "sends product, inventory and coupon events" |
| F10 | coupon.created | tested | `admin-routes.ts`: "coupon.created", `analytics-webhooks-plugins.test.ts`: "sends product, inventory and coupon events" |
| F11 | Webhook registration | implemented | `admin-settings-routes.ts`: "/v1/admin/webhooks" |
| F12 | Webhook secret generation | tested | `events.ts`: "whsec_", `features.test.ts`: "rotate their secret without losing an event" |
| F13 | HMAC signatures | tested | `events.ts`: "signPayload", `analytics-webhooks-plugins.test.ts`: "verifies signatures strictly" |
| F14 | Timestamp verification guidance | tested | `WEBHOOKS.md`: "more than five minutes off", `analytics-webhooks-plugins.test.ts`: "verifies signatures strictly" |
| F15 | Retry mechanism | tested | `analytics-webhooks-plugins.test.ts`: "retries with backoff, records every attempt, gives up, and can be replayed" |
| F16 | Exponential backoff | tested | `events.ts`: "backoffSeconds", `analytics-webhooks-plugins.test.ts`: "retries with backoff" |
| F17 | Delivery attempt records | tested | `003_phase3.sql`: "webhook_attempts", `analytics-webhooks-plugins.test.ts`: "records every attempt" |
| F18 | Delivery status tracking | tested | `003_phase3.sql`: "webhook_deliveries", `analytics-webhooks-plugins.test.ts`: "records every attempt" |
| F19 | Failure handling | tested | `events.ts`: "giveUp", `features.test.ts`: "are turned off after ten lost deliveries in a row" |
| F20 | Timeout handling | tested | `analytics-webhooks-plugins.test.ts`: "times out slow receivers and never sends the same delivery from two workers" |
| F21 | Duplicate-delivery protection guidance | implemented | `WEBHOOKS.md`: "Expect repeats" |
| F22 | Admin webhook management interface | tested | `packages/server/admin/system.js`: "Webhooks", `stores.spec.ts`: "through the webhook" |
| F23 | Tests for successful and failed deliveries | tested | `analytics-webhooks-plugins.test.ts`: "delivers signed order events after commit", "retries with backoff" |

### G. Plugins and adapters

6 tested and 8 implemented, of 14.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| G1 | Plugin interface | implemented | `plugins.ts`: "interface CommercePlugin" |
| G2 | Plugin registration | implemented | `plugins.ts`: "definePlugin", `xevnox.config.mjs` |
| G3 | Plugin lifecycle | tested | `analytics-webhooks-plugins.test.ts`: "closes the rest in reverse order" |
| G4 | Configuration support | tested | `plugins.ts`: "safeParseAsync", `analytics-webhooks-plugins.test.ts`: "stops the server for a broken plugin" |
| G5 | Validation | tested | `analytics-webhooks-plugins.test.ts`: "with a message that never contains the bad value", `features.test.ts`: "cannot register what they did not declare" |
| G6 | Error isolation | tested | `analytics-webhooks-plugins.test.ts`: "a crashing validator blocks checkout, a crashing shipping provider only loses its own rates" |
| G7 | Plugin discovery/documentation | implemented | `docs/extend/plugins.md`, `admin-settings-routes.ts`: "/v1/admin/plugins" |
| G8 | Adapter interface | implemented | `plugins.ts`: "interface PluginContext" |
| G9 | Payment provider adapter contract | implemented | `providers.ts`: "interface PaymentProvider", `packages/commerce-stripe/src/index.ts` |
| G10 | Email provider adapter contract | implemented | `email.ts`: "interface EmailProvider", `packages/commerce-smtp/src/index.ts` |
| G11 | Shipping provider adapter contract | tested | `shipping.ts`: "interface ShippingProvider", `analytics-webhooks-plugins.test.ts`: "offers plugin shipping rates and prices them on the server" |
| G12 | Storage adapter contract where appropriate | implemented | `storage.ts`: "interface StorageProvider" |
| G13 | Tests for plugin registration and failures | tested | `analytics-webhooks-plugins.test.ts`: "refuses reserved or duplicate providers and late registration", "skips a failing optional plugin completely" |
| G14 | Example plugin | implemented | `local-courier.mjs` |

### H. Commerce features

28 tested and 1 implemented, of 29.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| H1 | Product variants and variant management | tested | `catalog.ts`: "addVariant", `commerce.test.ts`: "hides inactive variants" |
| H2 | Collections or tags | tested | `catalog.ts`: "createCollection", `features.test.ts`: "collections keep the store's order" |
| H3 | Better product filtering | tested | `commerce.test.ts`: "searches, filters by tag, price and stock" |
| H4 | Product search | tested | `catalog.ts`, `commerce.test.ts`: "searches, filters by tag, price and stock", `features.test.ts`: "finds products by SKU and barcode" |
| H5 | Product image management improvements | tested | `storage.ts`: "storeImage", `commerce.test.ts`: "stores real images only" |
| H6 | Cart recovery foundation | tested | `cart.ts`: "abandonedCarts", `commerce.test.ts`: "lists abandoned carts of known customers only" |
| H7 | Cart merge after customer login | tested | `commerce.test.ts`: "merges the guest cart at login, capped at stock" |
| H8 | Cart expiration handling | tested | `commerce.test.ts`: "replaces an expired cart and marks old ones in cleanup" |
| H9 | Correct stock/price validation during checkout | tested | `commerce.test.ts`: "quotes exactly what checkout charges and refuses a stale total", `integration.test.ts`: "ignores client-supplied prices" |
| H10 | Promotion rules | tested | `pricing.ts`: "bestPromotions", `commerce.test.ts`: "discounts only matching lines" |
| H11 | Percentage discounts | tested | `unit.test.ts`: "applies discount, then tax on the discounted goods" |
| H12 | Fixed discounts | tested | `pricing.ts`: "fixed", `unit.test.ts`: "never discounts below zero and honours caps" |
| H13 | Coupon usage restrictions | tested | `commerce.test.ts`: "enforces per-customer limits and expiry through the API", `integration.test.ts`: "enforces a coupon usage limit under contention" |
| H14 | Coupon expiry | tested | `unit.test.ts`: "rejects expired and below-minimum coupons" |
| H15 | Gift card foundation if architecture permits | tested | `gift-cards.ts`, `gift-cards.test.ts`: "combines several cards with a card payment" |
| H16 | Shipping methods | tested | `shipping.ts`, `features.test.ts`: "offers a method by region" |
| H17 | Shipment records | tested | `003_phase3.sql`: "shipments", `commerce.test.ts`: "follows the allowed steps and keeps the order in sync" |
| H18 | Tracking information | tested | `orders.ts`: "tracking", `commerce.test.ts`: "follows the allowed steps and keeps the order in sync" |
| H19 | Shipping status transitions | tested | `states.ts`: "shipmentTransitions", `commerce.test.ts`: "follows the allowed steps and keeps the order in sync" |
| H20 | Weight-based shipping foundation if supported by the current data model | tested | `shipping.ts`: "weightGrams", `stores.spec.ts`: "for 600 g" |
| H21 | Saved addresses | tested | `customers.ts`: "saveAddress", `commerce.test.ts`: "manages addresses with exactly one default" |
| H22 | Account profile updates | tested | `customers.ts`: "updateProfile", `commerce.test.ts`: "changes the password and signs out other devices" |
| H23 | Account deletion workflow | tested | `customers.ts`: "deleteAccount", `commerce.test.ts`: "deletes the account but keeps anonymous order totals" |
| H24 | Password reset and verification integration checks | tested | `email-admin.test.ts`: "verifies, resets once, and signs out old sessions", `customer.spec.ts`: "a forgotten password is replaced" |
| H25 | Staff roles | tested | `staff.ts`: "ROLES", `features.test.ts`: "lets a store build its own roles" |
| H26 | Role-based access control | tested | `hardening.test.ts`: "enforces roles on the server", "protects every admin route" |
| H27 | Staff management | tested | `staff.ts`: "changeStaff", `admin.spec.ts`: "staff journey" |
| H28 | Audit logs | implemented | `db.ts`: "export async function audit", `packages/server/admin/system.js`: "Activity" |
| H29 | API key management/rotation foundation | tested | `hardening.test.ts`: "rotates API keys without downtime" |

### I. Security and payment hardening

16 tested and 2 implemented, of 18.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| I1 | Refund webhook state transitions cannot move backwards | tested | `hardening.test.ts`: "never moves backwards and ignores duplicates" |
| I2 | Duplicate refund events are idempotent | tested | `hardening.test.ts`: "never moves backwards and ignores duplicates", "records refunds made in the Stripe dashboard once" |
| I3 | Paid order cancellation cannot silently restock stock without an appropriate refund workflow | tested | `hardening.test.ts`: "does not restock when the refund is declined", "refunds what is left, then restocks" |
| I4 | Mock payment cannot accidentally be enabled in production | tested | `app.ts`: "Mock payments need NODE_ENV", `hardening.test.ts`: "refuses mock payments when NODE_ENV is" |
| I5 | Stripe failed, canceled, pending and succeeded states are mapped correctly | tested | `hardening.test.ts`: "maps every Stripe status" |
| I6 | Payment amount and currency are validated server-side | tested | `payments.test.ts`: "does not trust the provider's answer either when the %s is different there" |
| I7 | Checkout price snapshots cannot be manipulated by clients | tested | `integration.test.ts`: "ignores client-supplied prices", `commerce.test.ts`: "quotes exactly what checkout charges" |
| I8 | Inventory reservations are concurrency-safe | tested | `integration.test.ts`: "does not oversell when many buyers check out at once" |
| I9 | Expired checkout reservations are handled safely | tested | `integration.test.ts`: "expiry releases stock and cancels the intent", `hardening.test.ts`: "keeps the reservation while a payment is still processing" |
| I10 | Old customer sessions are invalidated after password reset | tested | `email-admin.test.ts`: "verifies, resets once, and signs out old sessions" |
| I11 | Password reset tokens are hashed, expiring and single-use | tested | `recovery.ts`: "sha256", `email-admin.test.ts`: "verifies, resets once, and signs out old sessions" |
| I12 | Verification tokens are expiring and single-use | tested | `recovery.ts`, `email-admin.test.ts`: "verifies, resets once, and signs out old sessions" |
| I13 | Admin authorization is checked on the server | tested | `hardening.test.ts`: "protects every admin route", "gives every role exactly the routes its permissions allow" |
| I14 | CSRF protection is addressed wherever cookie-based authentication requires it | implemented | `SECURITY.md`: "CSRF" |
| I15 | Rate limiting is suitable for the deployment architecture | tested | `limits.ts`: "limitAttempts", `hardening.test.ts`: "shares login attempts between server instances" |
| I16 | Secrets never enter frontend bundles | tested | `check-secrets.mjs`, `check-boundaries.mjs` |
| I17 | Sensitive actions are audited | implemented | `db.ts`: "export async function audit", `005_commerce.sql`: "audit" |
| I18 | Transaction rollback failures do not hide the original error | tested | `hardening.test.ts`: "reports the original error even when ROLLBACK fails" |

### J. Testing

11 tested and 5 implemented, of 16.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| J1 | Unit tests for new React hooks | tested | `hooks.test.tsx` |
| J2 | Unit tests for analytics | tested | `analytics-webhooks-plugins.test.ts`: "separates gross, refunded and net, by local day", `reports.test.ts`: "adds up to what really happened" |
| J3 | Unit tests for plugin system | tested | `analytics-webhooks-plugins.test.ts`: "refuses reserved or duplicate providers", `features.test.ts`: "cannot register what they did not declare" |
| J4 | Webhook signature tests | tested | `analytics-webhooks-plugins.test.ts`: "verifies signatures strictly" |
| J5 | Webhook retry tests | tested | `analytics-webhooks-plugins.test.ts`: "retries with backoff, records every attempt" |
| J6 | Authentication tests | tested | `email-admin.test.ts`: "verifies, resets once, and signs out old sessions", `integration.test.ts`: "rate limits login" |
| J7 | Authorization tests | tested | `hardening.test.ts`: "protects every admin route", `security.test.ts`: "lead nowhere on any admin route" |
| J8 | Payment state transition tests | tested | `unit.test.ts`: "blocks invalid transitions", `hardening.test.ts`: "maps every Stripe status" |
| J9 | Refund tests | tested | `payments.test.ts`: "refunds", `hardening.test.ts`: "allows only forward transitions" |
| J10 | Inventory concurrency tests | tested | `integration.test.ts`: "does not oversell when many buyers check out at once", `gift-cards.test.ts`: "many at once" |
| J11 | Integration tests for SDK/backend | tested | `integration.test.ts`: "register, browse, cart, coupon, pay, order, fulfil, refund" |
| J12 | Storefront build verification | implemented | `ci.yml`: "pnpm test:e2e", `package.json`: "build:examples" |
| J13 | Documentation build verification | implemented | `ci.yml`: "pnpm docs:build" |
| J14 | Full monorepo build | implemented | `package.json`: "build" |
| J15 | Full typecheck | implemented | `package.json`: "typecheck", `ci.yml`: "pnpm typecheck" |
| J16 | Full existing test suite | implemented | `TESTING.md`: "Results", `ci.yml`: "pnpm test:integration" |

### K. Developer experience and release

6 tested and 12 implemented, of 18.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| K1 | Verify package naming and exports | tested | `check-packages.mjs`: "publint" |
| K2 | Verify TypeScript declaration generation | tested | `check-packages.mjs`, `packages/commerce/package.json`: "types" |
| K3 | Verify ESM compatibility | tested | `check-packages.mjs`: "esm.mjs" |
| K4 | Verify package build outputs | tested | `check-packages.mjs` |
| K5 | Add useful package READMEs | implemented | `packages/commerce/README.md`, `packages/commerce-jazzcash/README.md`, `packages/server/README.md` |
| K6 | Add root README | implemented | `README.md` |
| K7 | Add ".env.example" files | implemented | `.env.example`, `examples/nextjs-store/.env.example`, `examples/react-store/.env.example` |
| K8 | Add database migration instructions | implemented | `DATABASE.md`: "Migrations" |
| K9 | Add seed instructions | implemented | `ENVIRONMENT_SETUP.md`: "db:seed" |
| K10 | Add Docker setup instructions | tested | `DOCKER.md`, `docker-smoke.mjs` |
| K11 | Add development scripts | implemented | `package.json`: "dev" |
| K12 | Add linting configuration where appropriate | implemented | `biome.json` |
| K13 | Add formatting configuration | implemented | `biome.json`: "formatter" |
| K14 | Add CI workflow for build, typecheck and tests | implemented | `ci.yml` |
| K15 | Add release/versioning preparation | implemented | `.changeset/config.json`, `CI_CD.md`: "Publish to npm" |
| K16 | Add npm publishing configuration without publishing packages automatically | implemented | `release.yml`, `packages/commerce/package.json`: "publishConfig" |
| K17 | Add license and contribution guidance where appropriate | implemented | `LICENSE`, `CONTRIBUTING.md` |
| K18 | Check that no secrets or local environment files are committed | tested | `check-secrets.mjs`, `make-archive.mjs` |

## Part 2: original prompt

### 2. Product architecture

1 tested and 28 implemented, of 33.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P2.1 | Node.js | implemented | `package.json`: "node" |
| P2.2 | TypeScript | implemented | `packages/server/tsconfig.json` |
| P2.3 | pnpm workspaces | implemented | `pnpm-workspace.yaml` |
| P2.4 | Turborepo | not applicable | `ARCHITECTURE.md`: "pnpm scripts instead of Turborepo". Another tool was chosen, as the prompt allows |
| P2.5 | PostgreSQL | implemented | `001_init.sql` |
| P2.6 | Prisma or another well-maintained type-safe ORM | not applicable | `ARCHITECTURE.md`: "SQL instead of an ORM". SQL instead, as explained there |
| P2.7 | Redis for caching and temporary state where necessary | not applicable | `ARCHITECTURE.md`: "No Redis". PostgreSQL does it, as explained there |
| P2.8 | Fastify or NestJS for the backend API | implemented | `app.ts`: "Fastify" |
| P2.9 | Zod for runtime validation | implemented | `storefront-routes.ts`: "strict()" |
| P2.10 | Vitest for unit and integration testing | tested | `packages/server/package.json`, `unit.test.ts` |
| P2.11 | Playwright for browser-based end-to-end testing | implemented | `playwright.config.ts` |
| P2.12 | Docker and Docker Compose | implemented | `Dockerfile`, `docker-compose.yml` |
| P2.13 | Product operations | implemented | `catalog.ts` |
| P2.14 | Cart calculations | implemented | `cart.ts`: "quoteCart" |
| P2.15 | Checkout sessions | implemented | `checkout.ts`: "createCheckout" |
| P2.16 | Payment processing | implemented | `payments.ts` |
| P2.17 | Inventory validation | implemented | `inventory.ts`: "reserve" |
| P2.18 | Order creation | implemented | `orders.ts`: "placeOrder" |
| P2.19 | Authentication | implemented | `customers.ts`, `staff.ts` |
| P2.20 | Customer management | implemented | `customers.ts` |
| P2.21 | Shipping | implemented | `shipping.ts` |
| P2.22 | Taxes | implemented | `tax.ts` |
| P2.23 | Discounts | implemented | `pricing.ts` |
| P2.24 | Refunds | implemented | `payments.ts`: "refundOrder" |
| P2.25 | Webhooks | implemented | `events.ts` |
| P2.26 | Admin operations | implemented | `admin-routes.ts` |
| P2.27 | PostgreSQL | implemented | `db.ts` |
| P2.28 | Redis | not applicable | `ARCHITECTURE.md`: "No Redis". PostgreSQL does it |
| P2.29 | Payment providers | implemented | `providers.ts`: "interface PaymentProvider" |
| P2.30 | Shipping providers | implemented | `shipping.ts`: "interface ShippingProvider" |
| P2.31 | Email providers | implemented | `email.ts`: "interface EmailProvider" |
| P2.32 | Object storage | implemented | `storage.ts`: "interface StorageProvider" |
| P2.33 | External integrations | implemented | `plugins.ts`, `WEBHOOKS.md` |

### 4. Core commerce engine

4 tested and 10 implemented, of 14.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P4.1 | Async operations | implemented | `packages/commerce/src/http.ts`: "async function request" |
| P4.2 | TypeScript autocomplete | tested | `types.ts`: "export interface Product", `check-docs.mjs`: "type-check" |
| P4.3 | Consistent error handling | implemented | `http.ts`: "class CommerceError", `docs/storefront/errors.md` |
| P4.4 | Request timeouts | implemented | `http.ts`: "AbortSignal.timeout" |
| P4.5 | Retry policies where safe | implemented | `http.ts`: "Only reads are retried" |
| P4.6 | Cancellation where appropriate | implemented | `http.ts`: "ABORTED", `docs/storefront/products.md`: "Cancel a request" |
| P4.7 | Configurable API clients | implemented | `http.ts`: "interface HttpOptions", `ENVIRONMENT_SETUP.md`: "SDK options" |
| P4.8 | Request interceptors | implemented | `ENVIRONMENT_SETUP.md`: "Sees every request and answer". Through the option fetch |
| P4.9 | Response interceptors | implemented | `ENVIRONMENT_SETUP.md`: "Sees every request and answer". The same option |
| P4.10 | Pagination | implemented | `routes.ts`: "limit", `types.ts`: "interface Page" |
| P4.11 | Filtering | tested | `commerce.test.ts`: "searches, filters by tag, price and stock" |
| P4.12 | Sorting | tested | `catalog.ts`: "price_asc", `features.test.ts`: "collections keep the store's order" |
| P4.13 | Search | tested | `features.test.ts`: "is found by its newest texts and numbers, whoever changed them" |
| P4.14 | API versioning | implemented | `API_DOCUMENTATION.md`: "a breaking change would get a new prefix" |

### 5. Products engine

19 tested and 16 implemented, of 35.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P5.1 | Create products | tested | `catalog.ts`: "createProduct", `admin.spec.ts`: "admin journey" |
| P5.2 | Update products | tested | `catalog.ts`: "updateProduct", `commerce.test.ts`: "patching one field keeps the others" |
| P5.3 | Delete products | tested | `catalog.ts`: "deleteProduct", `features.test.ts`: "deletes only what nobody bought" |
| P5.4 | Retrieve individual products | implemented | `catalog.ts`: "getProduct" |
| P5.5 | Retrieve all products | implemented | `catalog.ts`: "listProducts" |
| P5.6 | Product categories | implemented | `catalog.ts`: "categories" |
| P5.7 | Product collections | tested | `catalog.ts`: "createCollection", `features.test.ts`: "collections keep the store's order" |
| P5.8 | Product descriptions | implemented | `catalog.ts`: "description" |
| P5.9 | Product images | tested | `storage.ts`: "storeImage", `commerce.test.ts`: "stores real images only" |
| P5.10 | Multiple product images | implemented | `catalog.ts`: "images", `product-pair.tsx` |
| P5.11 | Product pricing | implemented | `catalog.ts`: "price" |
| P5.12 | Compare-at pricing | implemented | `catalog.ts`: "compareAtPrice" |
| P5.13 | SKU management | tested | `catalog.ts`: "sku", `features.test.ts`: "finds products by SKU and barcode" |
| P5.14 | Barcode support | tested | `catalog.ts`: "barcode", `features.test.ts`: "finds products by SKU and barcode" |
| P5.15 | Product variants | tested | `catalog.ts`: "addVariant", `commerce.test.ts`: "hides inactive variants" |
| P5.16 | Product attributes | implemented | `catalog.ts`: "attributes" |
| P5.17 | Product options | implemented | `catalog.ts`: "options" |
| P5.18 | Product metadata | tested | `catalog.ts`: "metadata", `features.test.ts`: "keeps staff fields away from shoppers" |
| P5.19 | Product status: draft, active, archived | tested | `catalog.ts`: "archived", `features.test.ts`: "hide drafts and inactive collections" |
| P5.20 | Product availability | tested | `catalog.ts`: "available", `commerce.test.ts`: "searches, filters by tag, price and stock" |
| P5.21 | Featured products | implemented | `catalog.ts`: "featured" |
| P5.22 | Related products | tested | `catalog.ts`: "relatedProducts", `next.test.ts`: "loads collections, related products and reviews" |
| P5.23 | Product search | tested | `catalog.ts`: "search_text", `features.test.ts`: "is found by its newest texts and numbers" |
| P5.24 | Product filtering | tested | `commerce.test.ts`: "searches, filters by tag, price and stock" |
| P5.25 | Sorting | implemented | `catalog.ts`: "price_desc" |
| P5.26 | Pagination | implemented | `types.ts`: "interface Page", `routes.ts`: "offset" |
| P5.27 | Product tags | tested | `catalog.ts`: "tags", `commerce.test.ts`: "searches, filters by tag" |
| P5.28 | SEO metadata | tested | `catalog.ts`: "seoTitle", `next.test.ts`: "builds metadata" |
| P5.29 | Product weight and dimensions | implemented | `catalog.ts`: "weightGrams", `005_commerce.sql`: "length_mm" |
| P5.30 | Digital products support | tested | `storage.ts`: "storeFile", `features.test.ts`: "are private, limited, and need neither shipping nor stock", `customer.spec.ts`: "a file is sold without an address" |
| P5.31 | Size | tested | `demo-data.mjs`: "sizes", `customer.spec.ts`: "label.choice" |
| P5.32 | Color | implemented | `catalog.ts`: "options". Options are free names and values |
| P5.33 | Material | implemented | `catalog.ts`: "options". The same |
| P5.34 | Storage | implemented | `catalog.ts`: "options". The same |
| P5.35 | Other custom attributes | tested | `catalog.ts`: "options", `stores.spec.ts`: "Tactile" |

### 6. Cart engine

17 tested and 7 implemented, of 24.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P6.1 | Add product to cart | tested | `cart.ts`: "addItem", `integration.test.ts`: "register, browse, cart" |
| P6.2 | Remove product | tested | `cart.ts`: "removeItems", `hooks.test.tsx`: "updates every component" |
| P6.3 | Update quantity | tested | `cart.ts`: "setQuantity", `stores.spec.ts`: "Quantity of" |
| P6.4 | Clear cart | implemented | `cart.ts`: "removeItems", `storefront-routes.ts`: "/v1/carts/:id/items" |
| P6.5 | Retrieve cart | implemented | `cart.ts`: "readCart" |
| P6.6 | Retrieve cart totals | implemented | `cart.ts`: "quoteCart" |
| P6.7 | Multiple product support | implemented | `cart.ts`: "cartLines" |
| P6.8 | Variant selection | tested | `cart.ts`: "variantId", `stores.spec.ts`: "Tactile" |
| P6.9 | Cart item validation | tested | `cart.ts`: "requireCart", `security.test.ts`: "lead nowhere in the shop" |
| P6.10 | Inventory availability validation | implemented | `cart.ts`: "INSUFFICIENT_STOCK" |
| P6.11 | Price recalculation | tested | `commerce.test.ts`: "quotes exactly what checkout charges and refuses a stale total" |
| P6.12 | Automatic subtotal calculation | implemented | `cart.ts`: "subtotal" |
| P6.13 | Discount calculation | tested | `cart.ts`: "quoteCart", `unit.test.ts`: "applies discount, then tax" |
| P6.14 | Tax calculation | tested | `cart.ts`: "quoteCart", `features.test.ts`: "taxes by region and class" |
| P6.15 | Shipping estimate integration | implemented | `cart.ts`: "shippingRequest", `storefront-routes.ts`: "/v1/carts/:id/shipping" |
| P6.16 | Guest carts | tested | `cart.ts`: "createCart", `commerce.test.ts`: "adopts the guest cart when the customer has none" |
| P6.17 | Authenticated customer carts | tested | `commerce.test.ts`: "follows the customer to another device" |
| P6.18 | Cart persistence | tested | `cart.ts`: "expires_at", `commerce.test.ts`: "follows the customer to another device" |
| P6.19 | Cart expiration | tested | `commerce.test.ts`: "replaces an expired cart and marks old ones in cleanup" |
| P6.20 | Cart merging after login | tested | `cart.ts`: "mergeCart", `commerce.test.ts`: "merges the guest cart at login" |
| P6.21 | Cart recovery | tested | `cart.ts`: "abandonedCarts", `commerce.test.ts`: "lists abandoned carts of known customers only" |
| P6.22 | Cart item metadata | tested | `cart.ts`: "itemMetadata", `gift-cards.test.ts`: "emails each code" |
| P6.23 | Server-side price validation | tested | `integration.test.ts`: "ignores client-supplied prices" |
| P6.24 | Concurrency-safe cart updates | tested | `commerce.test.ts`: "concurrent logins on two devices leave one active cart", `hooks.test.tsx`: "applies quick clicks in order" |

### 7. Checkout engine

12 tested and 13 implemented, of 27.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P7.1 | Create checkout session | tested | `checkout.ts`: "createCheckout", `features.test.ts`: "creates one order from a double click" |
| P7.2 | Retrieve checkout session | implemented | `checkout.ts`: "getCheckout" |
| P7.3 | Update checkout information | tested | `checkout.ts`: "updateCheckout", `features.test.ts`: "recalculates everything when address, method or coupon change" |
| P7.4 | Shipping address | implemented | `checkout.ts`: "shippingAddress" |
| P7.5 | Billing address | implemented | `checkout.ts`: "billingAddress" |
| P7.6 | Address validation | implemented | `checkout.ts`: "export const address" |
| P7.7 | Customer information | implemented | `checkout.ts`: "email" |
| P7.8 | Shipping method selection | tested | `checkout.ts`: "shippingMethodId", `features.test.ts`: "offers a method by region" |
| P7.9 | Tax calculation | tested | `features.test.ts`: "taxes by region and class, also on shipping" |
| P7.10 | Discount application | tested | `commerce.test.ts`: "quotes exactly what checkout charges" |
| P7.11 | Coupon validation | tested | `integration.test.ts`: "enforces a coupon usage limit under contention" |
| P7.12 | Payment method selection | implemented | `storefront-routes.ts`: "paymentMethods", `payments.ts`: "offered" |
| P7.13 | Guest checkout | tested | `customer.spec.ts`: "a file is sold without an address, and downloaded by a guest" |
| P7.14 | Authenticated checkout | tested | `checkout.ts`: "customer_id", `customer.spec.ts`: "customer journey" |
| P7.15 | Checkout expiration | tested | `payments.ts`: "expireDue", `integration.test.ts`: "expiry releases stock and cancels the intent" |
| P7.16 | Checkout validation | tested | `checkout.ts`: "checkoutInput", `analytics-webhooks-plugins.test.ts`: "a crashing validator blocks checkout" |
| P7.17 | Stock validation | tested | `integration.test.ts`: "does not oversell when many buyers check out at once" |
| P7.18 | Final order summary | implemented | `types.ts`: "interface Checkout" |
| P7.19 | Secure payment initialization | implemented | `payments.ts`: "begin", `PAYMENT_SECURITY.md` |
| P7.20 | Checkout completion | tested | `orders.ts`: "placeOrder", `payments.test.ts`: "payment journey" |
| P7.21 | Pending | implemented | `states.ts`: "checkoutTransitions" |
| P7.22 | Awaiting payment | implemented | `states.ts`: "awaiting_payment" |
| P7.23 | Processing | not applicable | `states.ts`: "paymentTransitions". A payment that is being processed keeps the checkout in awaiting_payment |
| P7.24 | Completed | implemented | `states.ts`: "completed" |
| P7.25 | Failed | not applicable | `states.ts`: "paymentTransitions". The payment fails, and the checkout stays open for another try |
| P7.26 | Expired | implemented | `states.ts`: "expired" |
| P7.27 | Cancelled | implemented | `states.ts`: "cancelled" |

### 8. Payment engine

19 tested and 4 implemented, of 27.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P8.1 | Stripe | external | `packages/commerce-stripe/src/index.ts`, `contract.test.ts`: "are valid for payments". Built and tested with stand-ins. A real payment needs an account |
| P8.2 | PayPal | missing | `docs/extend/plugins.md`: "Payment provider". No adapter. It was named as a future one. The interface is ready |
| P8.3 | Other international gateways | missing | `docs/extend/plugins.md`: "Payment provider". The same |
| P8.4 | Regional payment providers | external | `packages/commerce-jazzcash/src/index.ts`, `packages/commerce-easypaisa/src/index.ts`, `payments.ts`: "BankTransferProvider". The two gateways need a merchant account for a real payment. Bank transfer needs nothing |
| P8.5 | Payment intent creation | tested | `payments.ts`: "async start", `integration.test.ts`: "retrying payment creation reuses one intent" |
| P8.6 | Payment status retrieval | implemented | `payments.ts`: "async sync", `storefront-routes.ts`: "/v1/checkouts/:id/sync" |
| P8.7 | Payment confirmation | tested | `payments.ts`: "placeOrder", `payments.test.ts`: "payment journey" |
| P8.8 | Payment failure handling | tested | `integration.test.ts`: "a failed payment can be retried", `customer.spec.ts`: "a declined payment can be repeated" |
| P8.9 | Payment cancellation | tested | `payments.ts`: "async close", `payments.test.ts`: "lets the customer switch to another method" |
| P8.10 | Refunds | tested | `payments.ts`: "refundOrder", `payments.test.ts`: "refunds" |
| P8.11 | Partial refunds | tested | `payments.test.ts`: "partial refunds add up to a full refund and one email each" |
| P8.12 | Full refunds | tested | `payments.test.ts`: "partial refunds add up to a full refund", `hardening.test.ts`: "refunds what is left, then restocks" |
| P8.13 | Payment history | tested | `payments.ts`: "getPayment", `payments.test.ts`: "keeps the whole history of a payment" |
| P8.14 | Transaction records | implemented | `004_payment_ledger.sql`: "payment_events", `payments.ts`: "listPayments" |
| P8.15 | Webhook handling | tested | `payments.ts`: "async receive", `payments.test.ts`: "handles five identical webhooks at the same moment once" |
| P8.16 | Payment reconciliation | tested | `reconciliation.ts`, `payments.test.ts`: "finds every kind of difference, repairs the safe ones" |
| P8.17 | Idempotency keys | tested | `payments.ts`: "idempotencyKey", `payments.test.ts`: "needs an idempotency key that is not one of ours" |
| P8.18 | Payment error handling | tested | `payments.ts`: "refuse", `payments.test.ts`: "reports what Stripe says when it refuses" |
| P8.19 | Secure payment metadata | implemented | `payments.ts`: "metadata", `packages/commerce-stripe/src/index.ts`: "metadata" |
| P8.20 | Never expose secret payment keys to the frontend | tested | `check-secrets.mjs`, `card.spec.ts`: "pk_test_stand_in" |
| P8.21 | Never trust frontend payment success callbacks | tested | `integration.test.ts`: "a signed event alone cannot mark an unpaid intent as paid", `card.spec.ts`: "redirect_status=succeeded" |
| P8.22 | Verify payment status on the backend | implemented | `payments.ts`: "retrieveIntent" |
| P8.23 | Verify webhook signatures | tested | `payments.test.ts`: "refuses a missing, wrong or foreign signature and stores nothing" |
| P8.24 | Handle duplicate webhooks safely | tested | `payments.test.ts`: "handles five identical webhooks at the same moment once" |
| P8.25 | Use idempotent payment operations | tested | `payments.test.ts`: "continues after a crash between our row and the provider's payment, without a second charge" |
| P8.26 | Do not store raw card details | tested | `card.spec.ts`: "not.toContain(number)", `PAYMENT_SECURITY.md`: "Card data" |
| P8.27 | Ensure payment and order states remain consistent | tested | `integrity.ts`: "payments of an order add up to its total", `crash.test.ts`: "in the middle of the transaction that creates the order" |

### 9. Order management engine

9 tested and 17 implemented, of 27.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P9.1 | Create order | implemented | `orders.ts`: "placeOrder" |
| P9.2 | Retrieve order | implemented | `orders.ts`: "getOrder" |
| P9.3 | List customer orders | implemented | `orders.ts`: "listOrders", `storefront-routes.ts`: "/v1/orders/mine" |
| P9.4 | List all store orders | implemented | `admin-orders-routes.ts`: "/v1/admin/orders" |
| P9.5 | Order details | implemented | `types.ts`: "interface OrderDetails" |
| P9.6 | Order items | implemented | `types.ts`: "interface OrderItem" |
| P9.7 | Order number generation | tested | `commerce.test.ts`: "numbers orders per store without gaps under load" |
| P9.8 | Order status management | tested | `states.ts`: "orderTransitions", `unit.test.ts`: "blocks invalid transitions" |
| P9.9 | Payment status | implemented | `payments.ts`: "updatePaymentStatus", `integrity.ts`: "payment status of orders follows the refunds" |
| P9.10 | Fulfillment status | implemented | `states.ts`: "fulfillmentTransitions" |
| P9.11 | Shipping details | implemented | `orders.ts`: "createShipment" |
| P9.12 | Tracking number | tested | `orders.ts`: "trackingNumber", `commerce.test.ts`: "follows the allowed steps" |
| P9.13 | Order cancellation | tested | `payments.ts`: "cancelOrder", `hardening.test.ts`: "refunds what is left, then restocks" |
| P9.14 | Refund management | implemented | `payments.ts`: "refundOrder", `returns.ts`: "refundReturn" |
| P9.15 | Order notes | tested | `orders.ts`: "addNote", `features.test.ts`: "collects notes and history, and can be searched" |
| P9.16 | Order metadata | implemented | `checkout.ts`: "metadata" |
| P9.17 | Invoice generation | tested | `invoice.ts`, `features.test.ts`: "lets a guest follow, print and return an order" |
| P9.18 | Order history | tested | `orders.ts`: "timeline", `features.test.ts`: "collects notes and history" |
| P9.19 | Customer order access | tested | `integration.test.ts`: "hides other customers' orders", `features.test.ts`: "lets a guest follow, print and return an order" |
| P9.20 | Admin order management | tested | `packages/server/admin/sales.js`, `admin.spec.ts`: "admin journey" |
| P9.21 | Pending | not applicable | `docs/storefront/orders.md`: "An order exists only when it has been paid". Before that it is a checkout |
| P9.22 | Confirmed | implemented | `states.ts`: "confirmed" |
| P9.23 | Processing | implemented | `states.ts`: "processing" |
| P9.24 | Shipped | implemented | `states.ts`: "shipped" |
| P9.25 | Delivered | implemented | `states.ts`: "delivered" |
| P9.26 | Cancelled | implemented | `states.ts`: "cancelled" |
| P9.27 | Refunded | implemented | `payments.ts`: "partially_refunded", `docs/storefront/orders.md`: "Three separate states" |

### 10. Inventory engine

9 tested and 5 implemented, of 14.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P10.1 | Stock quantity | implemented | `inventory.ts`: "on_hand" |
| P10.2 | Stock updates | implemented | `inventory.ts`: "adjustStock" |
| P10.3 | Stock reservations | tested | `inventory.ts`: "reserve", `crash.test.ts`: "while a checkout reserves stock" |
| P10.4 | Stock release | tested | `checkout.ts`: "releaseCheckout", `integration.test.ts`: "expiry releases stock and cancels the intent" |
| P10.5 | Low-stock alerts | tested | `inventory.ts`: "low_stock", `features.test.ts`: "warns once when stock gets low" |
| P10.6 | Out-of-stock handling | tested | `stores.spec.ts`: "Out of stock", `analytics-webhooks-plugins.test.ts`: "low stock" |
| P10.7 | Inventory history | implemented | `inventory.ts`: "movements" |
| P10.8 | Multiple locations | tested | `inventory.ts`: "transferStock", `features.test.ts`: "sells from the first location, restocks where it came from" |
| P10.9 | Variant-level inventory | implemented | `001_init.sql`: "variants" |
| P10.10 | Inventory adjustments | tested | `inventory.ts`: "adjustStock", `features.test.ts`: "cannot move or remove what customers have reserved" |
| P10.11 | Inventory transactions | implemented | `001_init.sql`: "inventory_transactions" |
| P10.12 | Inventory reporting | tested | `reports.ts`: "inventory", `reports.test.ts`: "daysLeft" |
| P10.13 | Concurrent purchase protection | tested | `integration.test.ts`: "does not oversell when many buyers check out at once", `load-test.mjs`: "scarce" |
| P10.14 | Reservation expiration | tested | `payments.ts`: "expireDue", `integration.test.ts`: "expiry releases stock" |

### 11. Customer engine

12 tested and 6 implemented, of 22.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P11.1 | Customer registration | tested | `customers.ts`: "register", `customer.spec.ts`: "customer journey" |
| P11.2 | Login | implemented | `customers.ts`: "login" |
| P11.3 | Logout | implemented | `storefront-routes.ts`: "/v1/auth/logout" |
| P11.4 | Customer profile | implemented | `customers.ts`: "publicCustomer" |
| P11.5 | Profile updates | tested | `customers.ts`: "updateProfile", `commerce.test.ts`: "changes the password and signs out other devices" |
| P11.6 | Password reset | tested | `recovery.ts`: "confirmReset", `customer.spec.ts`: "a forgotten password is replaced" |
| P11.7 | Email verification | tested | `recovery.ts`: "verifyEmail", `customer.spec.ts`: "Email confirmed" |
| P11.8 | Customer addresses | implemented | `customers.ts`: "listAddresses" |
| P11.9 | Multiple saved addresses | tested | `commerce.test.ts`: "manages addresses with exactly one default" |
| P11.10 | Customer order history | tested | `orders.ts`: "customerId", `customer.spec.ts`: "Order #" |
| P11.11 | Customer cart association | tested | `cart.ts`: "customer_id", `commerce.test.ts`: "follows the customer to another device" |
| P11.12 | Account deletion | tested | `customers.ts`: "deleteAccount", `commerce.test.ts`: "deletes the account but keeps anonymous order totals" |
| P11.13 | Customer metadata | implemented | `customers.ts`: "metadata" |
| P11.14 | Customer roles where applicable | not applicable | `customers.ts`: "tax_exempt". Customers have no roles. They can be tax exempt or blocked. Price groups do not exist |
| P11.15 | Secure session-based authentication | tested | `customers.ts`: "sessionCustomer", `email-admin.test.ts`: "signs out old sessions" |
| P11.16 | Appropriate token-based authentication where needed | implemented | `staff.ts`: "staffSession", `db.ts`: "createApiKey" |
| P11.17 | Refresh token rotation if refresh tokens are used | not applicable | `SECURITY.md`: "Sessions". There are no refresh tokens |
| P11.18 | Password hashing | tested | `passwords.ts`: "scrypt", `security.test.ts`: "from older versions still work" |
| P11.19 | Secure cookie configuration | not applicable | `SECURITY.md`: "There are no cookies". There are no cookies |
| P11.20 | CSRF protection where applicable | not applicable | `SECURITY.md`: "There are no cookies". There are no cookies |
| P11.21 | Rate limiting | tested | `limits.ts`, `integration.test.ts`: "rate limits login", `security.test.ts`: "the password behind a stolen session is limited too" |
| P11.22 | Account recovery | tested | `recovery.ts`: "requestReset", `customer.spec.ts`: "a forgotten password is replaced" |

### 12. Discounts and marketing engine

11 tested and 6 implemented, of 17.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P12.1 | Coupon creation | tested | `admin-routes.ts`: "/v1/admin/coupons", `admin.spec.ts`: "admin journey" |
| P12.2 | Coupon deletion | implemented | `admin-routes.ts`: "coupon.deleted" |
| P12.3 | Coupon activation | implemented | `admin-routes.ts`: "active" |
| P12.4 | Coupon expiration | tested | `pricing.ts`: "expires", `unit.test.ts`: "rejects expired and below-minimum coupons" |
| P12.5 | Percentage discounts | implemented | `pricing.ts`: "percent" |
| P12.6 | Fixed amount discounts | implemented | `pricing.ts`: "fixed" |
| P12.7 | Product-specific discounts | tested | `pricing.ts`: "productIds", `features.test.ts`: "can be limited to products and stacked only when every one of them allows it" |
| P12.8 | Category-specific discounts | tested | `pricing.ts`: "category", `commerce.test.ts`: "discounts only matching lines" |
| P12.9 | Minimum purchase requirements | tested | `pricing.ts`: "minSubtotal", `unit.test.ts`: "rejects expired and below-minimum coupons" |
| P12.10 | Maximum discount limits | tested | `pricing.ts`: "maxDiscount", `unit.test.ts`: "never discounts below zero and honours caps" |
| P12.11 | Usage limits | tested | `integration.test.ts`: "enforces a coupon usage limit under contention" |
| P12.12 | Per-customer usage limits | tested | `commerce.test.ts`: "enforces per-customer limits and expiry through the API" |
| P12.13 | Free shipping coupons | implemented | `pricing.ts`: "free_shipping" |
| P12.14 | Automatic promotions | tested | `commerce.test.ts`: "applies automatic promotions without a code" |
| P12.15 | Sale pricing | implemented | `catalog.ts`: "compareAtPrice", `docs/admin/discounts.md`: "compareAtPrice" |
| P12.16 | Gift cards | tested | `gift-cards.ts`, `GIFT_CARDS.md`, `gift-cards.spec.ts`: "gift card journey" |
| P12.17 | Discount stacking rules | tested | `pricing.ts`: "combinable", `commerce.test.ts`: "applies the single best promotion, and combines only those that allow it" |

### 13. Shipping engine

7 tested and 6 implemented, of 13.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P13.1 | Shipping zones | tested | `admin-settings-routes.ts`: "/v1/admin/shipping-zones", `features.test.ts`: "offers a method by region" |
| P13.2 | Shipping methods | implemented | `admin-settings-routes.ts`: "/v1/admin/shipping-methods" |
| P13.3 | Flat-rate shipping | implemented | `shipping.ts`: "price" |
| P13.4 | Free shipping | tested | `shipping.ts`: "free", `unit.test.ts`: "gives free shipping over the threshold" |
| P13.5 | Weight-based shipping | tested | `shipping.ts`: "weightGrams", `stores.spec.ts`: "for 600 g" |
| P13.6 | Price-based shipping | implemented | `docs/admin/shipping.md`: "freeOver". As free shipping from an amount. Prices that depend on the order value in steps need a plugin |
| P13.7 | Country-based shipping | implemented | `shipping.ts`: "countries" |
| P13.8 | Region-based shipping | tested | `features.test.ts`: "offers a method by region, and the rest of the world only where nothing else matches" |
| P13.9 | Shipping estimates | implemented | `storefront-routes.ts`: "/v1/shipping", `docs/storefront/cart.md`: "shippingOptions" |
| P13.10 | Shipment creation | implemented | `orders.ts`: "createShipment" |
| P13.11 | Tracking information | tested | `orders.ts`: "tracking_url", `customer.spec.ts`: "TCS-778" |
| P13.12 | Fulfillment updates | tested | `orders.ts`: "updateShipment", `commerce.test.ts`: "follows the allowed steps" |
| P13.13 | Shipping provider adapters | tested | `shipping.ts`: "interface ShippingProvider", `analytics-webhooks-plugins.test.ts`: "offers plugin shipping rates" |

### 14. Tax engine

6 tested and 3 implemented, of 9.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P14.1 | Tax configurations | implemented | `admin-settings-routes.ts`: "/v1/admin/tax-rates" |
| P14.2 | Country-based taxes | implemented | `tax.ts`: "country" |
| P14.3 | Region-based taxes | tested | `tax.ts`: "region", `features.test.ts`: "taxes by region and class" |
| P14.4 | Product-specific tax settings | tested | `catalog.ts`: "taxClass", `features.test.ts`: "taxes by region and class" |
| P14.5 | Tax-inclusive pricing | tested | `unit.test.ts`: "extracts tax from inclusive prices" |
| P14.6 | Tax-exclusive pricing | tested | `unit.test.ts`: "applies discount, then tax on the discounted goods" |
| P14.7 | Tax exemptions where applicable | tested | `customers.ts`: "tax_exempt", `features.test.ts`: "not at all for exempt customers" |
| P14.8 | Tax calculation records | implemented | `005_commerce.sql`: "tax_lines" |
| P14.9 | Tax breakdown in checkout and orders | tested | `types.ts`: "interface TaxLine", `reports.test.ts`: "GST" |

### 15. Notification engine

7 tested and 4 implemented, of 12.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P15.1 | Account verification | tested | `email.ts`: "verify_email", `email-admin.test.ts`: "verifies, resets once" |
| P15.2 | Password reset | tested | `email.ts`: "password_reset", `email-admin.test.ts`: "verifies, resets once" |
| P15.3 | Order confirmation | tested | `email.ts`: "order_confirmed", `providers.test.ts`: "carries an order confirmation from the database to the mail server" |
| P15.4 | Payment confirmation | implemented | `email.ts`: "We received your payment". In the same email as the order |
| P15.5 | Payment failure | implemented | `email.ts`: "payment_failed" |
| P15.6 | Shipping confirmation | tested | `email.ts`: "order_shipped", `customer.spec.ts`: "has shipped" |
| P15.7 | Delivery updates | implemented | `email.ts`: "order_delivered" |
| P15.8 | Refund confirmation | tested | `email.ts`: "refund", `payments.test.ts`: "one email each" |
| P15.9 | Order cancellation | implemented | `email.ts`: "order_cancelled" |
| P15.10 | Low inventory alerts | tested | `email.ts`: "low_stock", `features.test.ts`: "warns once when stock gets low" |
| P15.11 | SMTP | tested | `packages/commerce-smtp/src/index.ts`, `providers.test.ts`: "signs in over an encrypted connection" |
| P15.12 | Resend or another suitable provider | external | `email.ts`: "resendEmail", `reports.test.ts`: "sends what Resend documents". A real email needs an API key |

### 16. Webhook engine

6 tested and 5 implemented, of 11.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P16.1 | Webhook registration | implemented | `admin-settings-routes.ts`: "webhook.created" |
| P16.2 | Webhook endpoint management | implemented | `events.ts`: "updateEndpoint", `packages/server/admin/system.js`: "Webhooks" |
| P16.3 | Event subscriptions | implemented | `events.ts`: "EVENT_TYPES" |
| P16.4 | Webhook delivery | tested | `analytics-webhooks-plugins.test.ts`: "delivers signed order events after commit" |
| P16.5 | Signature verification | tested | `packages/commerce/src/webhooks.ts`: "verifyWebhook", `analytics-webhooks-plugins.test.ts`: "verifies signatures strictly" |
| P16.6 | Retry policies | tested | `events.ts`: "backoffSeconds", `analytics-webhooks-plugins.test.ts`: "retries with backoff" |
| P16.7 | Delivery history | implemented | `events.ts`: "listDeliveries" |
| P16.8 | Failed delivery tracking | tested | `features.test.ts`: "are turned off after ten lost deliveries in a row, and the store is told" |
| P16.9 | Webhook replay | tested | `events.ts`: "replayDelivery", `analytics-webhooks-plugins.test.ts`: "can be replayed" |
| P16.10 | Idempotency | tested | `events.ts`: "dedupe_key", `analytics-webhooks-plugins.test.ts`: "never sends the same delivery from two workers" |
| P16.11 | Event versioning | implemented | `events.ts`: "EVENT_VERSION" |

### 17. Analytics engine

6 tested and 7 implemented, of 13.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P17.1 | Total sales | tested | `analytics.ts`: "gross", `reports.test.ts`: "adds up to what really happened" |
| P17.2 | Total orders | implemented | `analytics.ts`: "orders" |
| P17.3 | Revenue over time | implemented | `analytics.ts`: "series" |
| P17.4 | Average order value | implemented | `analytics.ts`: "averageOrderValue" |
| P17.5 | Best-selling products | implemented | `analytics.ts`: "bestSellers" |
| P17.6 | Product performance | tested | `reports.ts`: "product-sales", `reports.test.ts`: "show the sales of one product or category by day" |
| P17.7 | Customer statistics | implemented | `analytics.ts`: "buyers", `reports.ts`: "customers" |
| P17.8 | Conversion-related metrics where measurable | implemented | `analytics.ts`: "conversion", `docs/admin/analytics.md`: "What happens before a checkout is not measured" |
| P17.9 | Refund statistics | implemented | `analytics.ts`: "refunds" |
| P17.10 | Inventory statistics | tested | `reports.ts`: "daysLeft", `reports.test.ts`: "daysLeft" |
| P17.11 | Sales filtering by date | tested | `analytics.ts`: "dateRange", `analytics-webhooks-plugins.test.ts`: "with inclusive ends" |
| P17.12 | Sales filtering by product | tested | `reports.test.ts`: "show the sales of one product or category by day" |
| P17.13 | Sales filtering by category | tested | `reports.test.ts`: "show the sales of one product or category by day" |

### 18. Admin dashboard

8 tested and 33 implemented, of 41.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P18.1 | Revenue overview | tested | `packages/server/admin/app.js`, `admin.spec.ts`: "Overview" |
| P18.2 | Orders overview | implemented | `packages/server/admin/sales.js` |
| P18.3 | Product overview | implemented | `packages/server/admin/app.js` |
| P18.4 | Customer overview | implemented | `packages/server/admin/sales.js` |
| P18.5 | Sales charts | implemented | `packages/server/admin/ui.js`: "chart" |
| P18.6 | Recent orders | implemented | `packages/server/admin/sales.js` |
| P18.7 | Low inventory alerts | implemented | `packages/server/admin/app.js`, `analytics.ts`: "lowStock" |
| P18.8 | Product listing | implemented | `packages/server/admin/catalog.js` |
| P18.9 | Create product | tested | `packages/server/admin/catalog.js`, `admin.spec.ts`: "admin journey" |
| P18.10 | Edit product | tested | `packages/server/admin/catalog.js`, `stores.spec.ts`: "Save product" |
| P18.11 | Delete product | implemented | `packages/server/admin/catalog.js` |
| P18.12 | Variant management | implemented | `packages/server/admin/catalog.js` |
| P18.13 | Image management | implemented | `packages/server/admin/catalog.js` |
| P18.14 | Category management | implemented | `packages/server/admin/catalog.js`: "Collections". Categories are names on products, collections have their own page |
| P18.15 | Inventory management | tested | `packages/server/admin/catalog.js`, `customer.spec.ts`: "Change stock" |
| P18.16 | Order listing | implemented | `packages/server/admin/sales.js` |
| P18.17 | Order details | tested | `packages/server/admin/sales.js`, `customer.spec.ts`: "customer journey" |
| P18.18 | Update order status | implemented | `packages/server/admin/sales.js`: "Mark shipped" |
| P18.19 | Refund management | tested | `packages/server/admin/sales.js`, `customer.spec.ts`: "partially refunded" |
| P18.20 | Shipment management | implemented | `packages/server/admin/sales.js`: "delivered" |
| P18.21 | Customer details | implemented | `packages/server/admin/sales.js` |
| P18.22 | Customer listing | implemented | `packages/server/admin/sales.js`: "Customers" |
| P18.23 | Customer profiles | implemented | `packages/server/admin/sales.js` |
| P18.24 | Customer order history | implemented | `packages/server/admin/sales.js`: "recentOrders" |
| P18.25 | Customer information | implemented | `packages/server/admin/sales.js` |
| P18.26 | Create coupons | tested | `packages/server/admin/catalog.js`: "Discounts", `admin.spec.ts`: "admin journey" |
| P18.27 | Configure promotions | implemented | `packages/server/admin/catalog.js` |
| P18.28 | Manage expiration | implemented | `packages/server/admin/catalog.js` |
| P18.29 | Configure discount rules | implemented | `packages/server/admin/catalog.js` |
| P18.30 | Store settings | implemented | `packages/server/admin/system.js`: "Settings saved" |
| P18.31 | Currency | implemented | `packages/server/src/cli.ts`: "create-store". Fixed when the store is created, because old orders would change their meaning |
| P18.32 | Payment settings | implemented | `packages/server/admin/system.js`: "bankTransfer". Bank details in the dashboard, keys of providers only in the environment |
| P18.33 | Shipping settings | implemented | `packages/server/admin/system.js` |
| P18.34 | Tax settings | implemented | `packages/server/admin/system.js` |
| P18.35 | Notification settings | implemented | `packages/server/admin/system.js`: "Messages to you" |
| P18.36 | API credentials | implemented | `packages/server/admin/system.js`: "API keys" |
| P18.37 | Webhook configuration | implemented | `packages/server/admin/system.js`: "Webhooks" |
| P18.38 | Sales charts | implemented | `packages/server/admin/ui.js`: "chart" |
| P18.39 | Revenue reports | tested | `packages/server/admin/money.js`: "Reports", `admin.spec.ts`: "admin journey" |
| P18.40 | Order reports | implemented | `packages/server/admin/money.js`: "Reports" |
| P18.41 | Product reports | implemented | `packages/server/admin/money.js`: "Reports" |

### 19. Framework integrations

3 tested and 5 implemented, of 8.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P19.1 | App Router | implemented | `examples/nextjs-store/app/layout.tsx` |
| P19.2 | Server Components | implemented | `packages/commerce-next/src/server.ts`, `examples/nextjs-store/app/shop/page.tsx` |
| P19.3 | Client Components | implemented | `packages/commerce-next/src/client.tsx` |
| P19.4 | Server-side data fetching | implemented | `packages/commerce-next/src/server.ts`: "getProducts" |
| P19.5 | Secure server-side API access | tested | `packages/commerce-next/src/server.ts`: "getAdmin", `check-boundaries.mjs` |
| P19.6 | Route handlers where appropriate | implemented | `packages/commerce-next/src/webhooks.ts`, `examples/nextjs-store/app/api/commerce/route.ts` |
| P19.7 | Environment-based configuration | tested | `next.test.ts`: "prefers the private API address and names the variable that is missing" |
| P19.8 | Caching and revalidation strategies | tested | `next.test.ts`: "caches with tags, and can opt out", "refreshes the catalogue for signed product events only" |

### 20. Developer experience

6 tested and 10 implemented, of 16.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P20.1 | Excellent TypeScript types | tested | `types.ts`, `check-docs.mjs`: "type-check" |
| P20.2 | Autocomplete-friendly APIs | implemented | `packages/commerce/src/index.ts` |
| P20.3 | Consistent errors | implemented | `http.ts`: "class CommerceError" |
| P20.4 | Meaningful error codes | implemented | `errors.ts`, `docs/storefront/errors.md` |
| P20.5 | Clear documentation | implemented | `README.md`: "Documentation" |
| P20.6 | Practical examples | tested | `check-docs.mjs`: "type-check", `examples/quickstart.mjs` |
| P20.7 | Configuration validation | tested | `xevnox.config.mjs`: "Also set", `cli.test.ts`: "is set up step by step, and every step says what is wrong" |
| P20.8 | Environment templates | tested | `.env.example`, `cli.test.ts`: "gets a private .env that is never overwritten" |
| P20.9 | Simple initialization | implemented | `docs/guide/quick-start.md` |
| P20.10 | Easy local development | implemented | `ENVIRONMENT_SETUP.md`, `docker-compose.dev.yml` |
| P20.11 | Database migration commands | implemented | `packages/server/src/cli.ts`: "migrate" |
| P20.12 | Seed commands | implemented | `packages/server/src/cli.ts`: "seed" |
| P20.13 | Development mode | tested | `packages/server/src/cli.ts`: "async dev", `cli.test.ts`: "prints emails on a developer's machine" |
| P20.14 | Mock payment provider | implemented | `providers.ts`: "class MockProvider" |
| P20.15 | Debug logging | implemented | `app.ts`: "redact", `DEPLOYMENT.md`: "Logs" |
| P20.16 | Health-check endpoints | tested | `app.ts`: "/health/ready", `features.test.ts`: "reports health and metrics without giving anything away" |

### 21. Plugin and extension architecture

3 tested and 6 implemented, of 9.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P21.1 | Payment gateways | implemented | `plugins.ts`: "addPaymentProvider" |
| P21.2 | Shipping providers | implemented | `plugins.ts`: "addShippingProvider" |
| P21.3 | Tax providers | tested | `plugins.ts`: "setTaxProvider", `features.test.ts`: "can calculate tax and search" |
| P21.4 | Email providers | implemented | `plugins.ts`: "setEmailProvider" |
| P21.5 | Search providers | tested | `plugins.ts`: "setSearchProvider", `features.test.ts`: "can calculate tax and search" |
| P21.6 | Analytics providers | implemented | `docs/extend/plugins.md`: "events:read". As event handlers |
| P21.7 | Custom product fields | implemented | `catalog.ts`: "metadata", "attributes". As metadata and attributes of a product |
| P21.8 | Custom checkout validation | tested | `plugins.ts`: "addCheckoutValidator", `analytics-webhooks-plugins.test.ts`: "a crashing validator blocks checkout" |
| P21.9 | Custom business rules | implemented | `plugins.ts`: "addCheckoutValidator" |

### 22. Database architecture

2 tested and 38 implemented, of 40.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P22.1 | Stores | implemented | `001_init.sql`: "stores" |
| P22.2 | Users | implemented | `002_email_and_admin.sql`: "admin_users" |
| P22.3 | Roles | implemented | `005_commerce.sql`: "staff_roles" |
| P22.4 | Customers | implemented | `001_init.sql`: "customers" |
| P22.5 | Sessions | implemented | `001_init.sql`: "sessions" |
| P22.6 | Products | implemented | `001_init.sql`: "products" |
| P22.7 | Product variants | implemented | `001_init.sql`: "variants" |
| P22.8 | Categories | implemented | `001_init.sql`: "category". A name on the product |
| P22.9 | Collections | implemented | `005_commerce.sql`: "collections" |
| P22.10 | Product images | implemented | `001_init.sql`: "images". A list on the product |
| P22.11 | Product attributes | implemented | `003_phase3.sql`: "attributes". A list on the product |
| P22.12 | Carts | implemented | `001_init.sql`: "carts" |
| P22.13 | Cart items | implemented | `001_init.sql`: "cart_items" |
| P22.14 | Checkout sessions | implemented | `001_init.sql`: "checkouts" |
| P22.15 | Orders | implemented | `001_init.sql`: "orders" |
| P22.16 | Order items | implemented | `001_init.sql`: "order_items" |
| P22.17 | Payments | implemented | `004_payment_ledger.sql`: "payments" |
| P22.18 | Refunds | implemented | `001_init.sql`: "refunds" |
| P22.19 | Inventory | implemented | `005_commerce.sql`: "stock_levels" |
| P22.20 | Inventory reservations | implemented | `001_init.sql`: "reserved". A number on the variant, and the lines of the open checkout |
| P22.21 | Inventory transactions | implemented | `001_init.sql`: "inventory_transactions" |
| P22.22 | Shipping zones | implemented | `005_commerce.sql`: "shipping_zones" |
| P22.23 | Shipping methods | implemented | `001_init.sql`: "shipping_methods" |
| P22.24 | Shipments | implemented | `003_phase3.sql`: "shipments" |
| P22.25 | Coupons | implemented | `001_init.sql`: "coupons" |
| P22.26 | Discounts | implemented | `003_phase3.sql`: "automatic" |
| P22.27 | Gift cards | implemented | `004_payment_ledger.sql`: "gift_card_entries" |
| P22.28 | Addresses | implemented | `003_phase3.sql`: "addresses" |
| P22.29 | Notifications | implemented | `002_email_and_admin.sql`: "emails" |
| P22.30 | Webhook endpoints | implemented | `003_phase3.sql`: "webhook_endpoints" |
| P22.31 | Webhook deliveries | implemented | `003_phase3.sql`: "webhook_deliveries" |
| P22.32 | Audit logs | implemented | `001_init.sql`: "audit_logs", `004_payment_ledger.sql`: "append_only" |
| P22.33 | Appropriate foreign keys | implemented | `DATABASE.md`: "66 foreign keys" |
| P22.34 | Database indexes | implemented | `006_speed.sql`: "CREATE INDEX" |
| P22.35 | Unique constraints | implemented | `DATABASE.md`: "43 unique constraints" |
| P22.36 | Transactions | implemented | `db.ts`: "export async function tx" |
| P22.37 | Consistent timestamps | implemented | `001_init.sql`: "timestamptz" |
| P22.38 | Appropriate decimal handling for monetary values | implemented | `001_init.sql`: "minor units". Whole numbers of the smallest unit, which have no rounding errors |
| P22.39 | Store isolation | tested | `001_init.sql`: "composite foreign keys", `security.test.ts`: "lead nowhere on any admin route, and change nothing in the other store" |
| P22.40 | Migration management | tested | `db.ts`: "export async function migrate", `upgrade.test.ts`: "applies all migrations once and keeps every amount, unit and account" |

### 23. Security requirements

15 tested and 8 implemented, of 24.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P23.1 | Authentication and authorization | implemented | `staff.ts`, `customers.ts`: "sessionCustomer" |
| P23.2 | Role-based access control | tested | `hardening.test.ts`: "enforces roles on the server", `features.test.ts`: "lets a store build its own roles" |
| P23.3 | Store-level access isolation | tested | `security.test.ts`: "lead nowhere on any admin route, and change nothing in the other store" |
| P23.4 | Input validation | tested | `storefront-routes.ts`: "strict()", `security.test.ts`: "with characters that no database can store are refused" |
| P23.5 | Output validation where appropriate | tested | `features.test.ts`: "keeps staff fields away from shoppers", `customers.ts`: "publicCustomer" |
| P23.6 | SQL injection protection | implemented | `SECURITY.md`: "Values are always parameters" |
| P23.7 | XSS protection | implemented | `packages/server/admin/ui.js`: "el(", `SECURITY.md`: "XSS" |
| P23.8 | CSRF protection where applicable | not applicable | `SECURITY.md`: "There are no cookies". There are no cookies |
| P23.9 | Rate limiting | tested | `app.ts`: "rateLimit", `security.test.ts`: "stays slow when the general limit is raised" |
| P23.10 | Secure headers | implemented | `app.ts`: "helmet", `examples/nextjs-store/next.config.ts`: "Content-Security-Policy" |
| P23.11 | CORS configuration | implemented | `app.ts`: "corsOrigins" |
| P23.12 | Password hashing | tested | `passwords.ts`, `security.test.ts`: "are stored in the stronger form after the next login" |
| P23.13 | Secret management | tested | `.env.example`, `check-secrets.mjs` |
| P23.14 | API key management | tested | `hardening.test.ts`: "rotates API keys without downtime", `security.test.ts`: "managing keys does not lead to the rights of a server key" |
| P23.15 | Audit logging | implemented | `db.ts`: "export async function audit" |
| P23.16 | Webhook signature verification | tested | `payments.test.ts`: "refuses a missing, wrong or foreign signature and stores nothing" |
| P23.17 | Idempotency | tested | `payments.test.ts`: "treats the same request sent many times as one refund", `features.test.ts`: "creates one order from a double click" |
| P23.18 | Payment verification | tested | `payments.test.ts`: "does not trust the provider's answer either" |
| P23.19 | Request size limits | tested | `app.ts`: "bodyLimit", `security.test.ts`: "are checked before a large upload is read" |
| P23.20 | Secure error responses | tested | `features.test.ts`: "gives an id instead of details when something breaks" |
| P23.21 | Dependency security checks | implemented | `ci.yml`: "pnpm audit" |
| P23.22 | Public API keys | tested | `db.ts`: "createApiKey", `integration.test.ts`: "rejects bad keys and public keys on admin routes" |
| P23.23 | Secret API keys | implemented | `staff.ts`: "secret_key" |
| P23.24 | Admin credentials | tested | `staff.ts`: "adminLogin", `email-admin.test.ts`: "scopes the session to its store and ends on logout" |

### 24. Performance and reliability

2 tested and 16 implemented, of 20.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P24.1 | Database query optimization | implemented | `TESTING.md`: "What the load test improved" |
| P24.2 | Appropriate indexes | implemented | `006_speed.sql` |
| P24.3 | Pagination | implemented | `routes.ts`: "limit" |
| P24.4 | Caching | implemented | `packages/commerce-next/src/server.ts`: "revalidate", `app.ts`: "max-age=31536000" |
| P24.5 | Redis integration where useful | not applicable | `ARCHITECTURE.md`: "No Redis". Nothing needs it |
| P24.6 | Background job architecture | implemented | `worker.ts`: "createWorker" |
| P24.7 | Retry policies | implemented | `email.ts`: "MAX_EMAIL_ATTEMPTS", `events.ts`: "backoffSeconds" |
| P24.8 | Timeouts | implemented | `db.ts`: "statement_timeout", `http.ts`: "AbortSignal.timeout" |
| P24.9 | Request validation | implemented | `storefront-routes.ts`: "strict()" |
| P24.10 | Efficient product retrieval | implemented | `catalog.ts`: "productsById", `TESTING.md`: "Product list" |
| P24.11 | Efficient analytics aggregation | implemented | `analytics.ts`, `TESTING.md`: "Dashboard, 30 days" |
| P24.12 | Database connection pooling | implemented | `db.ts`: "createPool", `TESTING.md`: "How many database connections" |
| P24.13 | Graceful shutdown | tested | `packages/server/src/cli.ts`: "shutdown", `crash.test.ts`: "finishes the request it is working on and leaves with code 0" |
| P24.14 | Health checks | implemented | `app.ts`: "/health/live" |
| P24.15 | Structured logging | implemented | `app.ts`: "logger" |
| P24.16 | Error monitoring integration points | implemented | `app.ts`: "onError", `metrics.ts` |
| P24.17 | Emails | tested | `worker.ts`: "emails", `hardening.test.ts`: "holds no transaction open while a slow provider sends" |
| P24.18 | Webhook delivery | implemented | `worker.ts`: "webhooks" |
| P24.19 | Certain analytics jobs | not applicable | `admin-orders-routes.ts`: "snapshot". The queries are fast enough to run when asked |
| P24.20 | Long-running integrations | implemented | `worker.ts`: "reconciliation" |

### 25. Cloud and self-hosted deployment

5 tested and 11 implemented, of 19.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P25.1 | Dockerfile | tested | `Dockerfile`, `docker-smoke.mjs` |
| P25.2 | Docker Compose | implemented | `docker-compose.yml`, `docker-compose.dev.yml` |
| P25.3 | PostgreSQL configuration | implemented | `docker-compose.yml`: "postgres:16" |
| P25.4 | Redis configuration | not applicable | `ARCHITECTURE.md`: "No Redis". There is no Redis |
| P25.5 | Environment variables | implemented | `.env.example`, `ENVIRONMENT_SETUP.md`: "Settings" |
| P25.6 | Database migrations | implemented | `docker-compose.yml`: "migrate" |
| P25.7 | Seed scripts | implemented | `packages/server/src/cli.ts`: "seed" |
| P25.8 | Production build | implemented | `Dockerfile`: "deploy --prod" |
| P25.9 | Deployment instructions | implemented | `DEPLOYMENT.md`, `DOCKER.md` |
| P25.10 | Multi-tenancy | tested | `001_init.sql`: "store_id", `integration.test.ts`: "isolates stores" |
| P25.11 | Store provisioning | implemented | `packages/server/src/cli.ts`: "create-store", `db.ts`: "createStore" |
| P25.12 | Isolated store data | tested | `security.test.ts`: "lead nowhere on any admin route, and change nothing in the other store" |
| P25.13 | API key management | implemented | `admin-settings-routes.ts`: "/v1/admin/api-keys" |
| P25.14 | Usage tracking | tested | `005_commerce.sql`: "store_usage", `features.test.ts`: "counts the use of the API per store" |
| P25.15 | Subscription plans | missing | Not built. The prompt says to consider it for a later cloud service |
| P25.16 | Rate limits | implemented | `app.ts`: "rateLimitMax" |
| P25.17 | Billing integration points | partial | `admin-settings-routes.ts`: "/v1/admin/usage". Requests per store and day are counted. There are no plans or invoices |
| P25.18 | Store suspension and activation | tested | `packages/server/src/cli.ts`: "suspend-store", `features.test.ts`: "stops a suspended store's shop but not its staff" |
| P25.19 | Cloud configuration | implemented | `DEPLOYMENT.md`: "More than one server", `packages/server/src/cli.ts`: "WORKER" |

### 26. Documentation website

0 tested and 28 implemented, of 28.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P26.1 | Introduction | implemented | `docs/guide/introduction.md` |
| P26.2 | Installation | implemented | `ENVIRONMENT_SETUP.md` |
| P26.3 | Quick start | implemented | `docs/guide/quick-start.md` |
| P26.4 | Architecture overview | implemented | `ARCHITECTURE.md` |
| P26.5 | Configuration | implemented | `ENVIRONMENT_SETUP.md`: "Settings" |
| P26.6 | Authentication | implemented | `docs/storefront/customers.md` |
| P26.7 | Product management | implemented | `docs/storefront/products.md`, `docs/admin/sdk.md`: "Products" |
| P26.8 | Cart operations | implemented | `docs/storefront/cart.md` |
| P26.9 | Checkout | implemented | `docs/storefront/checkout.md` |
| P26.10 | Payments | implemented | `PAYMENTS.md` |
| P26.11 | Orders | implemented | `docs/storefront/orders.md` |
| P26.12 | Customers | implemented | `docs/storefront/customers.md` |
| P26.13 | Inventory | implemented | `docs/admin/inventory.md` |
| P26.14 | Shipping | implemented | `docs/admin/shipping.md` |
| P26.15 | Taxes | implemented | `docs/admin/taxes.md` |
| P26.16 | Discounts | implemented | `docs/admin/discounts.md` |
| P26.17 | Webhooks | implemented | `WEBHOOKS.md` |
| P26.18 | Notifications | implemented | `docs/admin/emails.md` |
| P26.19 | Admin dashboard | implemented | `docs/admin/dashboard.md` |
| P26.20 | React integration | implemented | `docs/integrations/react.md` |
| P26.21 | Next.js integration | implemented | `docs/integrations/nextjs.md` |
| P26.22 | Vanilla JavaScript integration | implemented | `docs/integrations/vanilla.md` |
| P26.23 | Plugin development | implemented | `docs/extend/plugins.md` |
| P26.24 | Database setup | implemented | `DATABASE.md` |
| P26.25 | Deployment | implemented | `DEPLOYMENT.md` |
| P26.26 | Troubleshooting | implemented | `TROUBLESHOOTING.md` |
| P26.27 | API reference | implemented | `API_DOCUMENTATION.md` |
| P26.28 | Security guidelines | implemented | `SECURITY.md` |

### 27. Example storefronts

0 tested and 8 implemented, of 8.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P27.1 | Homepage | implemented | `examples/nextjs-store/app/page.tsx` |
| P27.2 | Product listing | implemented | `examples/nextjs-store/app/shop/page.tsx` |
| P27.3 | Product details | implemented | `examples/nextjs-store/app/shop/[slug]/page.tsx` |
| P27.4 | Product variants | implemented | `buy-box.tsx` |
| P27.5 | Cart | implemented | `examples/nextjs-store/components/cart.tsx` |
| P27.6 | Checkout | implemented | `examples/nextjs-store/components/checkout.tsx` |
| P27.7 | Customer account | implemented | `examples/nextjs-store/components/account.tsx` |
| P27.8 | Order history | implemented | `examples/nextjs-store/app/account/orders/[id]/page.tsx` |

### 28. Testing requirements

43 tested and 0 implemented, of 43.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P28.1 | Pricing calculations | tested | `unit.test.ts`: "pricing" |
| P28.2 | Discount calculations | tested | `unit.test.ts`: "never discounts below zero and honours caps" |
| P28.3 | Tax calculations | tested | `unit.test.ts`: "extracts tax from inclusive prices" |
| P28.4 | Cart logic | tested | `commerce.test.ts`: "cart" |
| P28.5 | Inventory logic | tested | `integration.test.ts`: "does not oversell" |
| P28.6 | Order state transitions | tested | `unit.test.ts`: "blocks invalid transitions" |
| P28.7 | Payment state transitions | tested | `unit.test.ts`: "blocks invalid transitions", `hardening.test.ts`: "maps every Stripe status" |
| P28.8 | Validation | tested | `security.test.ts`: "cannot smuggle in a prototype", `gift-cards.test.ts`: "checks amounts and dates" |
| P28.9 | Permission checks | tested | `hardening.test.ts`: "gives every role exactly the routes its permissions allow" |
| P28.10 | API endpoints | tested | `integration.test.ts`: "register, browse, cart, coupon, pay, order, fulfil, refund" |
| P28.11 | Database operations | tested | `upgrade.test.ts`: "applies all migrations once" |
| P28.12 | Authentication | tested | `email-admin.test.ts`: "verifies, resets once", `integration.test.ts`: "rate limits login" |
| P28.13 | Cart persistence | tested | `commerce.test.ts`: "follows the customer to another device" |
| P28.14 | Checkout | tested | `features.test.ts`: "starting a checkout" |
| P28.15 | Payment adapters | tested | `contract.test.ts`: "are checked for real", `providers.test.ts`: "JazzCash" |
| P28.16 | Webhooks | tested | `payments.test.ts`: "incoming webhooks" |
| P28.17 | Order creation | tested | `payments.test.ts`: "payment journey" |
| P28.18 | Inventory reservations | tested | `integration.test.ts`: "expiry releases stock" |
| P28.19 | Refunds | tested | `payments.test.ts`: "refunds" |
| P28.20 | Open storefront | tested | `customer.spec.ts`: "page.goto(TAANA)" |
| P28.21 | Browse products | tested | `customer.spec.ts`: "browse and fill the bag as a guest" |
| P28.22 | Open product details | tested | `customer.spec.ts`: "Ajrak kurta" |
| P28.23 | Select a variant | tested | `customer.spec.ts`: "label.choice" |
| P28.24 | Add product to cart | tested | `customer.spec.ts`: "Add to bag" |
| P28.25 | Update quantity | tested | `customer.spec.ts`: "One more Ajrak kurta" |
| P28.26 | Apply coupon | tested | `customer.spec.ts`: "pehla10" |
| P28.27 | Start checkout | tested | `customer.spec.ts`: "Go to checkout" |
| P28.28 | Enter address | tested | `customer.spec.ts`: "lahore" |
| P28.29 | Select shipping | tested | `stores.spec.ts`: "Next day" |
| P28.30 | Complete mock payment | tested | `customer.spec.ts`: "Approve payment" |
| P28.31 | Verify order creation | tested | `customer.spec.ts`: "is confirmed" |
| P28.32 | Verify inventory update | tested | `customer.spec.ts`: "before - 2" |
| P28.33 | Open customer orders | tested | `customer.spec.ts`: "Account" |
| P28.34 | Verify order details | tested | `customer.spec.ts`: "2 x Ajrak kurta" |
| P28.35 | Unauthorized access | tested | `hardening.test.ts`: "protects every admin route" |
| P28.36 | Cross-store access attempts | tested | `integration.test.ts`: "isolates stores", `security.test.ts`: "ids of somebody else" |
| P28.37 | Invalid API keys | tested | `integration.test.ts`: "rejects bad keys and public keys on admin routes" |
| P28.38 | Invalid webhook signatures | tested | `integration.test.ts`: "rejects a forged signature" |
| P28.39 | Price manipulation | tested | `integration.test.ts`: "ignores client-supplied prices" |
| P28.40 | Duplicate payment callbacks | tested | `payments.test.ts`: "creates one order when different messages" |
| P28.41 | Duplicate webhook events | tested | `payments.test.ts`: "handles five identical webhooks" |
| P28.42 | Inventory race conditions | tested | `integration.test.ts`: "does not oversell when many buyers check out at once" |
| P28.43 | Rate limits | tested | `integration.test.ts`: "rate limits login", `security.test.ts`: "stays slow when the general limit is raised" |

### 29. Error handling

1 tested and 4 implemented, of 5.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P29.1 | Error codes | implemented | `errors.ts` |
| P29.2 | Human-readable messages | implemented | `errors.ts`, `docs/storefront/errors.md` |
| P29.3 | Appropriate HTTP statuses | implemented | `errors.ts`: "STATUS" |
| P29.4 | Safe metadata | tested | `errors.ts`: "details", `features.test.ts`: "gives an id instead of details" |
| P29.5 | Consistent response structures | implemented | `app.ts`: "error: { code", `docs/storefront/errors.md` |

### 30. Versioning and npm publishing

4 tested and 8 implemented, of 12.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P30.1 | Independent package metadata | implemented | `packages/commerce/package.json`, `packages/commerce-react/package.json` |
| P30.2 | Correct package exports | tested | `check-packages.mjs`: "publint" |
| P30.3 | ESM support | tested | `check-packages.mjs`: "esm.mjs" |
| P30.4 | CommonJS compatibility where practical | tested | `check-packages.mjs`: "cjs.cjs" |
| P30.5 | TypeScript declaration files | implemented | `packages/commerce/package.json`: "types" |
| P30.6 | Build scripts | implemented | `package.json`: "build" |
| P30.7 | Version management | implemented | `.changeset/config.json` |
| P30.8 | Dependency management | implemented | `pnpm-lock.yaml`, `packages/commerce-react/package.json`: "peerDependencies" |
| P30.9 | Package validation | tested | `check-packages.mjs` |
| P30.10 | Release workflows | implemented | `release.yml` |
| P30.11 | Changelogs | implemented | `packages/server/CHANGELOG.md` |
| P30.12 | License files | implemented | `LICENSE`, `packages/commerce/LICENSE` |

### 31. CI/CD

0 tested and 8 implemented, of 8.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P31.1 | Dependency installation | implemented | `ci.yml`: "pnpm install --frozen-lockfile" |
| P31.2 | Type checking | implemented | `ci.yml`: "pnpm typecheck" |
| P31.3 | Linting | implemented | `ci.yml`: "biome lint" |
| P31.4 | Unit tests | implemented | `ci.yml`: "pnpm test:unit" |
| P31.5 | Integration tests | implemented | `ci.yml`: "pnpm test:integration" |
| P31.6 | Production builds | implemented | `ci.yml`: "pnpm test:e2e" |
| P31.7 | Package validation | implemented | `ci.yml`: "pnpm check" |
| P31.8 | Security auditing | implemented | `ci.yml`: "pnpm audit" |

## Part 3: final directive

### 1. Project identity

0 tested and 1 implemented, of 1.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X1.1 | Establish what the repository is and document it | implemented | `FINAL_PROJECT_SCOPE.md`: "This is B" |

### 2. Contract audit

1 tested and 1 implemented, of 2.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X2.1 | Audit all 225 tasks against the source | tested | `check-docs.mjs`: "master checklist" |
| X2.2 | Explain changes of the count | implemented | `MASTER_CHECKLIST.md`: "How the numbers compare" |

### 3. Payment engine

72 tested and 7 implemented, of 79.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X3.1 | Cart validation | tested | `cart.ts`: "requireCart", `commerce.test.ts`: "quotes exactly what checkout charges" |
| X3.2 | Checkout creation | tested | `checkout.ts`: "createCheckout", `features.test.ts`: "creates one order from a double click" |
| X3.3 | Server-side amount calculation | tested | `pricing.ts`: "calculate", `integration.test.ts`: "ignores client-supplied prices" |
| X3.4 | Payment intent or transaction creation | tested | `payments.ts`: "private begin", `integration.test.ts`: "retrying payment creation reuses one intent" |
| X3.5 | Provider request | tested | `payments.ts`: "createIntent", `contract.test.ts`: "are valid for payments" |
| X3.6 | Provider response | tested | `payments.ts`: "provider_ref", `payments.test.ts`: "finds a payment again whose reference was never saved" |
| X3.7 | Customer payment | tested | `card.spec.ts`: "Kilohertz takes a card", `providers.test.ts`: "is paid in the app" |
| X3.8 | Provider callback | tested | `storefront-routes.ts`: "/payments/:provider/return", `providers.test.ts`: "sends customers to the card page with a signed form" |
| X3.9 | Webhook receipt | tested | `storefront-routes.ts`: "/webhooks/:provider", `payments.test.ts`: "payment journey" |
| X3.10 | Signature verification | tested | `storefront-routes.ts`: "parseWebhook", `payments.test.ts`: "refuses a missing, wrong or foreign signature and stores nothing" |
| X3.11 | Transaction validation | tested | `payments.ts`: "private async apply", `payments.test.ts`: "does not trust the provider's answer either" |
| X3.12 | Payment state transition | tested | `states.ts`: "paymentTransitions", `unit.test.ts`: "blocks invalid transitions" |
| X3.13 | Order confirmation | tested | `orders.ts`: "placeOrder", `payments.test.ts`: "payment journey" |
| X3.14 | Inventory adjustment | tested | `inventory.ts`: "sale", `integration.test.ts`: "does not oversell when many buyers check out at once" |
| X3.15 | Customer notification | tested | `orders.ts`: "order_confirmed", `providers.test.ts`: "carries an order confirmation from the database to the mail server" |
| X3.16 | Refund | tested | `payments.ts`: "private async settle", `payments.test.ts`: "payment journey" |
| X3.17 | Reconciliation | tested | `reconciliation.ts`: "async run", `payments.test.ts`: "payment journey" |
| X3.18 | Provider event IDs | tested | `004_payment_ledger.sql`: "event_id", `payments.test.ts`: "evt_five" |
| X3.19 | Database-level unique constraints | implemented | `004_payment_ledger.sql`: "PRIMARY KEY", `001_init.sql`: "UNIQUE" |
| X3.20 | Atomic transaction processing | tested | `db.ts`: "export async function tx", `crash.test.ts`: "in the middle of the transaction that creates the order" |
| X3.21 | Safe retry handling | tested | `payments.ts`: "MAX_EVENT_ATTEMPTS", `payments.test.ts`: "tries again later when the provider cannot be reached" |
| X3.22 | Durable event processing records | tested | `004_payment_ledger.sql`: "payment_events", `payments.test.ts`: "continues a message that was stored but never acted on" |
| X3.23 | Appropriate locking or conditional state transitions where necessary | tested | `payments.ts`: "FOR UPDATE", `payments.test.ts`: "waits for another change to the same checkout" |
| X3.24 | Only one event processing operation changes the payment/order state | tested | `payments.test.ts`: "duplicates: 4" |
| X3.25 | Duplicate events do not create additional orders | tested | `payments.test.ts`: "handles five identical webhooks at the same moment once" |
| X3.26 | Inventory is not deducted multiple times | tested | `payments.test.ts`: "inventory_transactions WHERE variant_id=$1 AND reason='sale'" |
| X3.27 | Notifications are not duplicated unintentionally | tested | `payments.test.ts`: "One email and one event for each fact" |
| X3.28 | Duplicate callbacks receive the appropriate successful acknowledgement | tested | `payments.test.ts`: "200, 200, 200, 200, 200" |
| X3.29 | The payment remains in a consistent state | tested | `integrity.ts`: "payments of an order add up to its total", `payments.test.ts`: "creates one order when different messages" |
| X3.30 | The server crashes before processing an event | tested | `crash.test.ts`: "after a webhook was stored but before anything was done with it" |
| X3.31 | The server crashes after receiving an event | tested | `crash.test.ts`: "after a webhook was stored but before anything was done with it", `payments.test.ts`: "continues a message that was stored but never acted on" |
| X3.32 | The server crashes during a database transaction | tested | `crash.test.ts`: "in the middle of the transaction that creates the order" |
| X3.33 | The database commits but the response is lost | tested | `crash.test.ts`: "the commit worked, but the server never learns it" |
| X3.34 | The payment provider retries after a timeout | tested | `crash.test.ts`: "it gives up waiting, and sends the message again while the first one is still being handled" |
| X3.35 | The same event is delivered after a deployment restart | tested | `payments.test.ts`: "ignores a duplicate that arrives after the server was restarted" |
| X3.36 | Raw-body signature verification where required by the provider | tested | `app.ts`: "rawBody", `payments.test.ts`: "refuses a missing, wrong or foreign signature and stores nothing" |
| X3.37 | Correct secret selection | tested | `payments.test.ts`: "accepts the old and the new secret while it is being rolled" |
| X3.38 | Timestamp validation where supported | tested | `payments.test.ts`: "refuses a replay that is older than five minutes". Stripe only. JazzCash signs no time of sending |
| X3.39 | Replay protection | tested | `payments.test.ts`: "ignores a fresh copy of an old event", "ignores a duplicate that arrives after the server was restarted" |
| X3.40 | Event ID uniqueness | implemented | `004_payment_ledger.sql`: "PRIMARY KEY" |
| X3.41 | Provider identity validation | tested | `payments.test.ts`: "refuses live events on a test server" |
| X3.42 | Amount validation | tested | `payments.test.ts`: "does not trust the provider's answer either when the %s is different there", `providers.test.ts`: "refuses a paid answer with another amount" |
| X3.43 | Currency validation | tested | `payments.ts`: "currency", `payments.test.ts`: "refuses a signed message with another %s, and tells the store", "does not trust the provider's answer either when the %s is different there" |
| X3.44 | Order reference validation | tested | `payments.ts`: "intent.paymentId", `payments.test.ts`: "never lets a message about one payment touch another customer's order" |
| X3.45 | Transaction reference validation | tested | `payments.test.ts`: "keeps an unknown transaction aside without answering with an error" |
| X3.46 | Customer/order ownership | tested | `payments.test.ts`: "never lets a message about one payment touch another customer's order", `security.test.ts`: "lead nowhere in the shop" |
| X3.47 | Payment status transition validity | tested | `states.ts`: "canTransition", `hardening.test.ts`: "allows only forward transitions" |
| X3.48 | Full refunds | tested | `payments.test.ts`: "partial refunds add up to a full refund", `hardening.test.ts`: "refunds what is left, then restocks" |
| X3.49 | Partial refunds where supported | tested | `payments.test.ts`: "partial refunds add up to a full refund and one email each" |
| X3.50 | Duplicate refund prevention | tested | `payments.test.ts`: "never pays back more than was paid, however many requests arrive at once" |
| X3.51 | Refund idempotency | tested | `payments.test.ts`: "treats the same request sent many times as one refund" |
| X3.52 | Provider refund references | tested | `payments.ts`: "provider_ref=COALESCE", `hardening.test.ts`: "records refunds made in the Stripe dashboard once" |
| X3.53 | Refund status tracking | implemented | `payments.ts`: "refundTransitions" |
| X3.54 | Failed refunds | tested | `payments.test.ts`: "a declined refund changes nothing and is reported", "a cancelled order comes back when its pending refund fails later" |
| X3.55 | Pending refunds | tested | `payments.test.ts`: "a cancelled order waits for a pending refund, and is restocked only when it succeeds" |
| X3.56 | Refund reconciliation | tested | `reconciliation.ts`: "compareRefunds", `payments.test.ts`: "finds every kind of difference" |
| X3.57 | Refund audit history | tested | `payments.ts`: "refund.requested", `payments.test.ts`: "keeps the whole history of a payment" |
| X3.58 | Missing webhooks | tested | `payments.test.ts`: "finds a payment whose webhook never arrived", `reconciliation.ts`: "missing_confirmation" |
| X3.59 | Payments marked pending internally but successful externally | tested | `reconciliation.ts`: "missing_confirmation", `payments.test.ts`: "repairs the safe ones" |
| X3.60 | Failed or reversed payments | tested | `reconciliation.ts`: "reversed", `payments.test.ts`: "finds every kind of difference" |
| X3.61 | Duplicate transactions | tested | `reconciliation.ts`: "duplicate_payment", `payments.test.ts`: "reports money without an order and customers who paid twice" |
| X3.62 | Amount mismatches | tested | `reconciliation.ts`: "amount_mismatch", `payments.test.ts`: "finds every kind of difference" |
| X3.63 | Refund discrepancies | implemented | `reconciliation.ts`: "refund_not_recorded", "refund_state" |
| X3.64 | Five identical concurrent webhook requests | tested | `payments.test.ts`: "handles five identical webhooks at the same moment once" |
| X3.65 | Duplicate webhook after server restart | tested | `payments.test.ts`: "ignores a duplicate that arrives after the server was restarted" |
| X3.66 | Invalid signature | tested | `payments.test.ts`: "refuses a missing, wrong or foreign signature and stores nothing" |
| X3.67 | Altered amount | tested | `payments.test.ts`: "does not trust the provider's answer either when the %s is different there" |
| X3.68 | Altered currency | tested | `payments.test.ts`: "refuses a signed message with another %s, and tells the store", "does not trust the provider's answer either when the %s is different there" |
| X3.69 | Incorrect order reference | tested | `payments.test.ts`: "refuses a signed message with another %s, and tells the store", "does not trust the provider's answer either when the %s is different there", "never lets a message about one payment touch another customer's order" |
| X3.70 | Unknown provider transaction | tested | `payments.test.ts`: "keeps an unknown transaction aside without answering with an error" |
| X3.71 | Replayed event | tested | `payments.test.ts`: "refuses a replay that is older than five minutes, and ignores a fresh copy of an old event" |
| X3.72 | Concurrent refunds | tested | `payments.test.ts`: "never pays back more than was paid, however many requests arrive at once" |
| X3.73 | Duplicate refund request | tested | `payments.test.ts`: "treats the same request sent many times as one refund" |
| X3.74 | Failed refund | tested | `payments.test.ts`: "a declined refund changes nothing and is reported" |
| X3.75 | Database transaction failure | tested | `payments.test.ts`: "rolls everything back when the database transaction fails, and finishes on the next attempt" |
| X3.76 | Process interruption and recovery | tested | `crash.test.ts`: "killing the server", `docker-smoke.mjs`: "the API comes back after a crash" |
| X3.77 | Explain settle and reconcile | implemented | `PAYMENTS.md`: "Names: settle, reconcile, sync" |
| X3.78 | Reconciliation reports | implemented | `reports.ts`: "reconciliation", `packages/server/admin/money.js`: "reconciliation" |
| X3.79 | Safe recovery operations | implemented | `reconciliation.ts`: "never invents money" |

### 4. Gift cards

18 tested and 3 implemented, of 21.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X4.1 | Gift card creation | tested | `gift-cards.ts`: "createGiftCards", `gift-cards.test.ts`: "gives every card its own strong code and stores only its hash" |
| X4.2 | Unique gift card codes | tested | `004_payment_ledger.sql`: "code_hash", `gift-cards.test.ts`: "gives every card its own strong code" |
| X4.3 | Secure code generation | implemented | `gift-cards.ts`: "randomInt" |
| X4.4 | Gift card activation | tested | `gift-cards.ts`: "giftCardTransitions", `gift-cards.spec.ts`: "gift card journey" |
| X4.5 | Gift card balances | tested | `004_payment_ledger.sql`: "gift_card_entry_booked", `gift-cards.test.ts`: "is the only way to change a balance, and cannot be rewritten" |
| X4.6 | Gift card expiry | tested | `gift-cards.test.ts`: "refuses expired, unknown, blocked, inactive and foreign cards", "gives an expired card more time" |
| X4.7 | Gift card redemption | tested | `gift-cards.test.ts`: "covers a whole order without any other payment" |
| X4.8 | Partial redemption | tested | `gift-cards.test.ts`: "is spent in steps until nothing is left, and then refused" |
| X4.9 | Multiple gift card usage where supported | tested | `gift-cards.test.ts`: "combines several cards with a card payment, in the order the customer gave" |
| X4.10 | Gift card transaction history | implemented | `004_payment_ledger.sql`: "gift_card_entries", `packages/server/admin/money.js`: "Gift cards" |
| X4.11 | Gift card cancellation | tested | `gift-cards.ts`: "void", `gift-cards.test.ts`: "cannot cancel a card in the middle of a checkout" |
| X4.12 | Gift card refunds | tested | `gift-cards.test.ts`: "splits a refund: the other payment first, then the card" |
| X4.13 | Admin management | tested | `packages/server/admin/money.js`: "Gift cards", `gift-cards.test.ts`: "adjusts with a reason, replaces a leaked code and finds cards again" |
| X4.14 | Customer gift card management | tested | `gift-cards.test.ts`: "save a card, pay without its code and see its history", `gift-cards.spec.ts`: "is saved in an account" |
| X4.15 | Balance validation | tested | `004_payment_ledger.sql`: "balance", `gift-cards.test.ts`: "never spends more than the balance" |
| X4.16 | Fraud prevention | tested | `gift-cards.test.ts`: "cannot guess codes: wrong tries count even between correct ones", "with one answer that reveals nothing" |
| X4.17 | Concurrency protection | tested | `gift-cards.test.ts`: "never spends more than the balance when many checkouts use one card at the same moment" |
| X4.18 | Gift card balance | implemented | `payments.ts`: "One row in payments pays one part of a checkout" |
| X4.19 | Remaining card payment | tested | `gift-cards.test.ts`: "combines several cards with a card payment" |
| X4.20 | Other supported payment methods | tested | `payments.ts`: "amountDue", `payments.test.ts`: "one order, several payments" |
| X4.21 | Ledger instead of read-then-write | tested | `gift-cards.test.ts`: "is the only way to change a balance, and cannot be rewritten" |

### 5. E-commerce features

53 tested and 7 implemented, of 61.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X5.1 | Taana | tested | `examples/nextjs-store/app/page.tsx`, `stores.spec.ts`: "Taana, the Next.js store", `card.spec.ts`: "Taana takes a card" |
| X5.2 | Kilohertz | tested | `examples/react-store/src/app.tsx`, `stores.spec.ts`: "Kilohertz, the React store", `card.spec.ts`: "Kilohertz takes a card" |
| X5.3 | Nukkar | tested | `examples/vanilla-js-store/src/main.js`, `stores.spec.ts`: "Nukkar, the plain JavaScript store", `card.spec.ts`: "Nukkar takes a card" |
| X5.4 | Registration | tested | `customer.spec.ts`: "Create an account" |
| X5.5 | Login | tested | `integration.test.ts`: "register, browse, cart", `customer.spec.ts`: "a forgotten password is replaced" |
| X5.6 | Account management | tested | `stores.spec.ts`: "an account: confirm the email, forget the password, keep addresses, take the data along, leave" |
| X5.7 | Password reset | tested | `customer.spec.ts`: "a forgotten password is replaced through the link in the email" |
| X5.8 | Product browsing | tested | `customer.spec.ts`: "browse and fill the bag as a guest" |
| X5.9 | Product search | tested | `stores.spec.ts`: "search, collections and sold-out sizes" |
| X5.10 | Category filtering | tested | `customer.spec.ts`: "tops" |
| X5.11 | Product details | tested | `customer.spec.ts`: "Ajrak kurta" |
| X5.12 | Variants | tested | `stores.spec.ts`: "Tactile" |
| X5.13 | Pricing | tested | `stores.spec.ts`: "Subtotal $268.00" |
| X5.14 | Stock availability | tested | `stores.spec.ts`: "Out of stock", "toBeDisabled" |
| X5.15 | Cart | tested | `customer.spec.ts`: "Quantity of Ajrak kurta" |
| X5.16 | Persistent cart | tested | `commerce.test.ts`: "follows the customer to another device" |
| X5.17 | Guest cart | tested | `commerce.test.ts`: "adopts the guest cart when the customer has none" |
| X5.18 | Cart merge after login | tested | `customer.spec.ts`: "the guest bag survives creating an account", `commerce.test.ts`: "merges the guest cart at login" |
| X5.19 | Wishlist if included in requirements | not applicable | `docs/operate/faq.md`: "Is there a wishlist?". Not in any list of requirements, so it was left out |
| X5.20 | Checkout | tested | `customer.spec.ts`: "customer journey" |
| X5.21 | Promotions | tested | `commerce.test.ts`: "applies automatic promotions without a code" |
| X5.22 | Coupons | tested | `stores.spec.ts`: "DESK15", `customer.spec.ts`: "pehla10" |
| X5.23 | Gift cards | tested | `gift-cards.spec.ts`: "gift card journey" |
| X5.24 | Payment selection | tested | `examples/nextjs-store/components/payment.tsx`: "PaymentMethods", `customer.spec.ts`: "a bank transfer waits for staff" |
| X5.25 | Order history | tested | `customer.spec.ts`: "Being packed" |
| X5.26 | Order tracking | tested | `customer.spec.ts`: "the link in the email opens the order without an account" |
| X5.27 | Shipping address management | tested | `stores.spec.ts`: "keep addresses" |
| X5.28 | Returns | tested | `customer.spec.ts`: "Send something back", `features.test.ts`: "goes from request to refund, with restock and emails" |
| X5.29 | Refunds | tested | `customer.spec.ts`: "partially refunded" |
| X5.30 | Reviews | tested | `customer.spec.ts`: "Write a review", `features.test.ts`: "come from buyers only, are checked first, and change the rating" |
| X5.31 | Notifications | tested | `scripts/mailbox.mjs`, `customer.spec.ts`: "has shipped" |
| X5.32 | Product creation | tested | `admin.spec.ts`: "admin journey" |
| X5.33 | Product updates | tested | `stores.spec.ts`: "Save product" |
| X5.34 | Product deletion or archival | tested | `catalog.ts`: "deleteProduct", `features.test.ts`: "deletes only what nobody bought" |
| X5.35 | Product variants | implemented | `catalog.ts`: "addVariant" |
| X5.36 | Images | tested | `storage.ts`: "storeImage", `commerce.test.ts`: "stores real images only" |
| X5.37 | Categories | implemented | `catalog.ts`: "category" |
| X5.38 | Inventory | tested | `inventory.ts`, `features.test.ts`: "sells from the first location" |
| X5.39 | SKU management | tested | `catalog.ts`: "sku", `features.test.ts`: "finds products by SKU and barcode" |
| X5.40 | Pricing | implemented | `catalog.ts`: "compareAtPrice" |
| X5.41 | Promotions | implemented | `admin-routes.ts`: "/v1/admin/coupons" |
| X5.42 | Availability | implemented | `catalog.ts`: "available" |
| X5.43 | Shipping methods | implemented | `admin-settings-routes.ts`: "/v1/admin/shipping-methods" |
| X5.44 | Shipping charges | tested | `shipping.ts`, `stores.spec.ts`: "for 600 g" |
| X5.45 | Shipment creation | tested | `customer.spec.ts`: "Mark shipped" |
| X5.46 | Shipment tracking | tested | `customer.spec.ts`: "TCS-778" |
| X5.47 | Shipment status updates | implemented | `states.ts`: "shipmentTransitions" |
| X5.48 | Delivery status | tested | `customer.spec.ts`: "Mark delivered" |
| X5.49 | Cancellation rules | tested | `payments.ts`: "A shipped order cannot be cancelled", `hardening.test.ts`: "does not restock when the refund is declined" |
| X5.50 | Returns | tested | `returns.ts`, `features.test.ts`: "keeps to the window for customers but not for staff" |
| X5.51 | Refund workflows | tested | `returns.ts`: "refundReturn", `features.test.ts`: "refunds exactly what the items cost, one by one, and never more" |
| X5.52 | Discount codes | tested | `pricing.ts`, `stores.spec.ts`: "DESK15" |
| X5.53 | Percentage discounts | tested | `unit.test.ts`: "applies discount, then tax on the discounted goods" |
| X5.54 | Fixed discounts | tested | `unit.test.ts`: "never discounts below zero and honours caps" |
| X5.55 | Usage limits | tested | `integration.test.ts`: "enforces a coupon usage limit under contention" |
| X5.56 | Expiration | tested | `unit.test.ts`: "rejects expired and below-minimum coupons" |
| X5.57 | Minimum order values | tested | `unit.test.ts`: "rejects expired and below-minimum coupons" |
| X5.58 | Eligible products | tested | `features.test.ts`: "can be limited to products and stacked only when every one of them allows it" |
| X5.59 | Eligible categories | tested | `commerce.test.ts`: "discounts only matching lines" |
| X5.60 | Stacking rules | tested | `commerce.test.ts`: "applies the single best promotion, and combines only those that allow it" |
| X5.61 | Gift card interaction rules | tested | `gift-cards.test.ts`: "does not change discounts, tax or free shipping, because it is money and not a coupon" |

### 6. Admin and staff

19 tested and 1 implemented, of 20.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X6.1 | Admin dashboard | tested | `packages/server/admin/app.js`, `admin.spec.ts`: "admin journey" |
| X6.2 | User management | tested | `packages/server/admin/sales.js`: "Customers", `features.test.ts`: "blocks an account at once, exports its data and erases it" |
| X6.3 | Staff management | tested | `staff.ts`: "changeStaff", `admin.spec.ts`: "staff journey" |
| X6.4 | Role management | tested | `staff.ts`: "saveRole", `features.test.ts`: "lets a store build its own roles, and nobody grant more than they have" |
| X6.5 | Permissions | tested | `staff.ts`: "PERMISSION_LIST", `hardening.test.ts`: "gives every role exactly the routes its permissions allow" |
| X6.6 | Product management | tested | `packages/server/admin/catalog.js`, `admin.spec.ts`: "admin journey" |
| X6.7 | Inventory management | tested | `packages/server/admin/catalog.js`, `features.test.ts`: "cannot move or remove what customers have reserved" |
| X6.8 | Order management | tested | `packages/server/admin/sales.js`, `customer.spec.ts`: "customer journey" |
| X6.9 | Payment management | tested | `packages/server/admin/money.js`, `payments.test.ts`: "keeps the whole history of a payment" |
| X6.10 | Refund management | tested | `packages/server/admin/money.js`, `customer.spec.ts`: "partially refunded" |
| X6.11 | Gift card management | tested | `packages/server/admin/money.js`: "Gift cards", `gift-cards.spec.ts`: "gift card journey" |
| X6.12 | Shipment management | tested | `packages/server/admin/sales.js`: "Mark shipped", `customer.spec.ts`: "customer journey" |
| X6.13 | Promotion management | tested | `packages/server/admin/catalog.js`: "Discounts", `admin.spec.ts`: "admin journey" |
| X6.14 | Webhook management | tested | `packages/server/admin/system.js`: "Webhooks", `stores.spec.ts`: "through the webhook" |
| X6.15 | Plugin management | tested | `packages/server/admin/system.js`: "Plugins", `features.test.ts`: "can be switched off for one store, which is written down" |
| X6.16 | Analytics | tested | `packages/server/admin/app.js`, `admin.spec.ts`: "Overview" |
| X6.17 | Reports | tested | `packages/server/admin/money.js`: "Reports", `admin.spec.ts`: "admin journey" |
| X6.18 | Audit logs | tested | `packages/server/admin/system.js`: "Activity", `customer.spec.ts`: "refund.requested" |
| X6.19 | System settings | implemented | `packages/server/admin/system.js`: "Settings saved" |
| X6.20 | Test unauthorized access with direct requests | tested | `admin.spec.ts`: "the server refuses everything else", `hardening.test.ts`: "protects every admin route" |

### 7. Analytics and reporting

12 tested and 1 implemented, of 13.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X7.1 | Revenue | tested | `analytics.ts`: "gross", `reports.test.ts`: "adds up to what really happened" |
| X7.2 | Orders | tested | `analytics.ts`: "orders", `reports.test.ts`: "adds up to what really happened" |
| X7.3 | Average order value | tested | `analytics.ts`: "averageOrderValue", `reports.test.ts`: "averageOrderValue" |
| X7.4 | Conversion metrics where measurable | tested | `analytics.ts`: "conversion", `reports.test.ts`: "reachedPayment" |
| X7.5 | Refund metrics | tested | `analytics.ts`: "refunds", `reports.test.ts`: "refunded" |
| X7.6 | Payment method distribution | tested | `analytics.ts`: "paymentMethods", `reports.test.ts`: "gift_card" |
| X7.7 | Product performance | tested | `reports.ts`: "product-sales", `reports.test.ts`: "show the sales of one product or category by day" |
| X7.8 | Inventory performance | tested | `reports.ts`: "inventory", `reports.test.ts`: "daysLeft" |
| X7.9 | Customer activity | implemented | `analytics.ts`: "buyers", `reports.ts`: "customers" |
| X7.10 | Shipment performance | tested | `reports.ts`: "shipments", `reports.test.ts`: "delivered" |
| X7.11 | Promotion performance | tested | `reports.ts`: "promotions", `reports.test.ts`: "TEN" |
| X7.12 | Filters and date ranges | tested | `reports.test.ts`: "show the sales of one product or category by day", `analytics.ts`: "dateRange" |
| X7.13 | CSV exports | tested | `reports.ts`: "toCsv", `reports.test.ts`: "come as CSV that a spreadsheet can add up" |

### 8. Webhooks and plugins

15 tested and 8 implemented, of 23.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X8.1 | Webhook creation | implemented | `events.ts`: "createEndpoint" |
| X8.2 | Event subscriptions | implemented | `events.ts`: "EVENT_TYPES" |
| X8.3 | Signing secrets | implemented | `events.ts`: "newSecret" |
| X8.4 | Signed payloads | tested | `events.ts`: "signPayload", `analytics-webhooks-plugins.test.ts`: "verifies signatures strictly" |
| X8.5 | Delivery attempts | tested | `003_phase3.sql`: "webhook_attempts", `analytics-webhooks-plugins.test.ts`: "records every attempt" |
| X8.6 | Retry policies | tested | `events.ts`: "MAX_WEBHOOK_ATTEMPTS", `analytics-webhooks-plugins.test.ts`: "retries with backoff" |
| X8.7 | Exponential backoff | tested | `events.ts`: "backoffSeconds", `analytics-webhooks-plugins.test.ts`: "retries with backoff" |
| X8.8 | Delivery logs | implemented | `events.ts`: "listDeliveries" |
| X8.9 | Failure reporting | tested | `events.ts`: "webhook_failed", `features.test.ts`: "are turned off after ten lost deliveries in a row, and the store is told" |
| X8.10 | Manual retries | tested | `events.ts`: "replayDelivery", `analytics-webhooks-plugins.test.ts`: "can be replayed" |
| X8.11 | Endpoint validation | tested | `events.ts`: "checkTarget", `security.test.ts`: "know every range of addresses that is not the public internet" |
| X8.12 | Secret rotation | tested | `events.ts`: "rotateSecret", `features.test.ts`: "rotate their secret without losing an event" |
| X8.13 | Delivery idempotency | tested | `events.ts`: "dedupe_key", `analytics-webhooks-plugins.test.ts`: "never sends the same delivery from two workers" |
| X8.14 | Plugin registration | implemented | `plugins.ts`: "definePlugin" |
| X8.15 | Plugin metadata | implemented | `plugins.ts`: "interface Loaded" |
| X8.16 | Permission declarations | tested | `plugins.ts`: "PLUGIN_PERMISSIONS", `features.test.ts`: "cannot register what they did not declare" |
| X8.17 | Configuration | implemented | `plugins.ts`: "safeParseAsync" |
| X8.18 | Activation | implemented | `plugins.ts`: "async load" |
| X8.19 | Deactivation | tested | `plugins.ts`: "setEnabled", `features.test.ts`: "can be switched off for one store" |
| X8.20 | Validation | tested | `analytics-webhooks-plugins.test.ts`: "stops the server for a broken plugin" |
| X8.21 | Error isolation | tested | `analytics-webhooks-plugins.test.ts`: "a crashing validator blocks checkout", "retries only the plugin whose handler failed" |
| X8.22 | Audit logs | tested | `features.test.ts`: "can be switched off for one store, which is written down" |
| X8.23 | No unrestricted access of plugins to secrets or personal data | tested | `plugins.ts`: "withoutPersonalData", `features.test.ts`: "see personal data only when they declared it" |

### 9. Campus Eats

0 tested and 0 implemented, of 1.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X9.1 | The 21 workflows of Campus Eats, from student dashboard to reviews | not applicable | `FINAL_PROJECT_SCOPE.md`: "This is B". Not part of this repository. Nothing of it is claimed |

### 10. Database

3 tested and 8 implemented, of 11.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X10.1 | Complete PostgreSQL schemas | implemented | `DATABASE.md`: "Tables", `004_payment_ledger.sql`, `005_commerce.sql` |
| X10.2 | Complete migrations | tested | `upgrade.test.ts`: "applies all migrations once and keeps every amount, unit and account" |
| X10.3 | Add foreign keys | implemented | `DATABASE.md`: "66 foreign keys" |
| X10.4 | Add unique constraints | implemented | `DATABASE.md`: "43 unique constraints" |
| X10.5 | Add indexes | implemented | `006_speed.sql` |
| X10.6 | Add transaction handling | implemented | `db.ts`: "export async function tx" |
| X10.7 | Add connection pooling | implemented | `db.ts`: "createPool", `TESTING.md`: "How many database connections" |
| X10.8 | Add backup and restore procedures | tested | `deploy/backup.sh`, `deploy/restore.sh`, `docker-smoke.mjs`: "restored into another database" |
| X10.9 | Add data integrity checks | implemented | `integrity.ts`, `packages/server/src/cli.ts`: "doctor" |
| X10.10 | One source of truth | implemented | `ARCHITECTURE.md`: "PostgreSQL, and only PostgreSQL" |
| X10.11 | Test migrations on a copied database | tested | `upgrade.test.ts`: "applies all migrations once", `DATABASE.md`: "Before you migrate a live shop" |

### 11. Docker and deployment

9 tested and 11 implemented, of 21.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X11.1 | Inspect Dockerfiles | implemented | `Dockerfile` |
| X11.2 | Inspect docker-compose configuration | implemented | `docker-compose.yml` |
| X11.3 | Fix all configuration problems | tested | `DOCKER.md`: "The test", `docker-smoke.mjs` |
| X11.4 | Build every required image where the environment permits | external | `docker-smoke.mjs`: "the image builds". Built on stand-ins for the official base images, because Docker Hub is blocked here. See `DOCKER.md` |
| X11.5 | Run containers | tested | `docker-smoke.mjs`: "start in the right order" |
| X11.6 | Test service communication | tested | `docker-smoke.mjs`: "a customer buys something" |
| X11.7 | Test database persistence | tested | `docker-smoke.mjs`: "new containers find the old orders and pictures" |
| X11.8 | Test health checks | tested | `Dockerfile`: "HEALTHCHECK", `docker-smoke.mjs`: "--wait" |
| X11.9 | Test restart behavior | tested | `docker-smoke.mjs`: "the API comes back after a crash", "the database comes back after a crash" |
| X11.10 | Test graceful shutdown | tested | `docker-smoke.mjs`: "both stop cleanly", `crash.test.ts`: "finishes the request it is working on" |
| X11.11 | Development configuration | implemented | `docker-compose.dev.yml` |
| X11.12 | Production configuration | implemented | `docker-compose.yml` |
| X11.13 | Environment examples | implemented | `.env.example` |
| X11.14 | Deployment documentation | implemented | `DEPLOYMENT.md`, `DOCKER.md` |
| X11.15 | Health endpoints | implemented | `app.ts`: "/health/live", "/health/ready" |
| X11.16 | Logging | implemented | `app.ts`: "redact", `docker-compose.yml`: "max-size" |
| X11.17 | Monitoring integration points | implemented | `metrics.ts`, `app.ts`: "onError" |
| X11.18 | Backup and restore | tested | `deploy/backup.sh`, `docker-smoke.mjs`: "a backup is written" |
| X11.19 | HTTPS/reverse proxy guidance | tested | `deploy/Caddyfile`, `DEPLOYMENT.md`: "HTTPS and reverse proxy", `docker-smoke.mjs`: "HTTPS works" |
| X11.20 | Secure CORS | implemented | `app.ts`: "corsOrigins" |
| X11.21 | Production build configuration | implemented | `Dockerfile`: "deploy --prod" |

### 12. CI/CD

0 tested and 11 implemented, of 12.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X12.1 | Dependency installation | implemented | `ci.yml`: "pnpm install --frozen-lockfile" |
| X12.2 | Linting | implemented | `ci.yml`: "biome lint" |
| X12.3 | Formatting checks | implemented | `ci.yml`: "biome format" |
| X12.4 | Type checking | implemented | `ci.yml`: "pnpm typecheck" |
| X12.5 | Unit tests | implemented | `ci.yml`: "pnpm test:unit" |
| X12.6 | Integration tests | implemented | `ci.yml`: "pnpm test:integration" |
| X12.7 | Browser E2E tests | implemented | `ci.yml`: "pnpm test:e2e" |
| X12.8 | Production builds | implemented | `ci.yml`: "docker-smoke.mjs", "pnpm test:e2e" |
| X12.9 | Dependency security checks | implemented | `ci.yml`: "pnpm audit" |
| X12.10 | Release archive creation | implemented | `ci.yml`: "make-archive.mjs" |
| X12.11 | Run the workflow locally | implemented | `ci-local.mjs`, `TESTING.md`: "Results" |
| X12.12 | Run it on GitHub | external | `CI_CD.md`: "has never run on GitHub". Needs a repository on GitHub |

### 13. Real account integrations

6 tested and 5 implemented, of 18.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X13.1 | Test mode | external | `packages/commerce-stripe/src/index.ts`, `contract.test.ts`: "are checked for real". Needs STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET |
| X13.2 | Real payment initiation | external | `packages/commerce-stripe/src/index.ts`: "paymentIntents.create", `card.spec.ts`: "Taana takes a card". Needs the same and the publishable key |
| X13.3 | Webhook verification | tested | `packages/commerce-stripe/src/index.ts`: "constructEvent", `payments.test.ts`: "refuses a missing, wrong or foreign signature" |
| X13.4 | Refunds | external | `packages/commerce-stripe/src/index.ts`: "refunds.create", `contract.test.ts`: "are valid for refunds". Needs the same |
| X13.5 | Reconciliation | tested | `packages/commerce-stripe/src/index.ts`: "listTransactions", `payments.test.ts`: "finds every kind of difference" |
| X13.6 | Idempotency | tested | `packages/commerce-stripe/src/index.ts`: "idempotencyKey", `payments.test.ts`: "without a second charge" |
| X13.7 | Email delivery | external | `email.ts`: "resendEmail", `reports.test.ts`: "sends what Resend documents". Needs RESEND_API_KEY and a verified domain |
| X13.8 | Email templates | tested | `email.ts`: "const templates", `payments.test.ts`: "renderEmail" |
| X13.9 | Verification emails | implemented | `email.ts`: "verify_email" |
| X13.10 | Password reset emails | implemented | `email.ts`: "password_reset" |
| X13.11 | Order confirmations | implemented | `email.ts`: "order_confirmed" |
| X13.12 | Shipping notifications | implemented | `email.ts`: "order_shipped" |
| X13.13 | Refund notifications | implemented | `email.ts`: "refund" |
| X13.14 | Error handling | tested | `email.ts`: "MAX_EMAIL_ATTEMPTS", `reports.test.ts`: "explains refusals" |
| X13.15 | JazzCash | external | `packages/commerce-jazzcash/src/index.ts`, `providers.test.ts`: "makes the secure hash exactly like the example in JazzCash's documentation". Needs merchant ID, password and integrity salt |
| X13.16 | Easypaisa | external | `packages/commerce-easypaisa/src/index.ts`, `providers.test.ts`: "is paid in the app and checked with a second question". Needs store ID, account number, user name and password |
| X13.17 | Bank transfer | tested | `payments.ts`: "confirmTransfer", `customer.spec.ts`: "a bank transfer waits for staff" |
| X13.18 | Supported card payment providers | external | `packages/commerce-stripe/src/index.ts`, `packages/commerce-jazzcash/src/index.ts`: "jazzcash-page", `card.spec.ts`: "Kilohertz takes a card". Cards through Stripe or JazzCash's page. Needs an account |

### 14. Security audit

13 tested and 8 implemented, of 22.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X14.1 | Authentication | tested | `passwords.ts`, `security.test.ts`: "guessing" |
| X14.2 | Authorization | tested | `hardening.test.ts`: "gives every role exactly the routes its permissions allow", `security.test.ts`: "nobody gets further than their role" |
| X14.3 | Session management | tested | `email-admin.test.ts`: "signs out old sessions", "scopes the session to its store and ends on logout" |
| X14.4 | Password handling | tested | `passwords.ts`, `security.test.ts`: "from older versions still work" |
| X14.5 | Token handling | implemented | `db.ts`: "newToken", `recovery.ts`: "sha256" |
| X14.6 | Payment security | implemented | `PAYMENT_SECURITY.md` |
| X14.7 | Webhook security | implemented | `PAYMENT_SECURITY.md`, `events.ts`: "isPublicAddress" |
| X14.8 | Database queries | implemented | `SECURITY.md`: "Values are always parameters" |
| X14.9 | Input validation | tested | `security.test.ts`: "cannot smuggle in a prototype", `storefront-routes.ts`: "strict()" |
| X14.10 | File uploads | tested | `security.test.ts`: "are checked before a large upload is read", "for images never reach other files of the storage" |
| X14.11 | Rate limiting | tested | `security.test.ts`: "stays slow when the general limit is raised" |
| X14.12 | CORS | implemented | `app.ts`: "corsOrigins" |
| X14.13 | CSRF where applicable | not applicable | `SECURITY.md`: "There are no cookies". There are no cookies |
| X14.14 | XSS | implemented | `packages/server/admin/ui.js`: "el(", `SECURITY.md`: "XSS" |
| X14.15 | SQL/NoSQL injection | implemented | `SECURITY.md`: "SQL injection" |
| X14.16 | SSRF | tested | `events.ts`: "isPublicAddress", `security.test.ts`: "know every range of addresses" |
| X14.17 | IDOR | tested | `security.test.ts`: "lead nowhere on any admin route", "lead nowhere in the shop" |
| X14.18 | Mass assignment | tested | `storefront-routes.ts`: "strict()", `integration.test.ts`: "ignores client-supplied prices" |
| X14.19 | Sensitive data exposure | tested | `security.test.ts`: "get an answer that no shared cache keeps", `docker-smoke.mjs`: "holds no session" |
| X14.20 | Dependency vulnerabilities | implemented | `ci.yml`: "pnpm audit" |
| X14.21 | Admin privilege escalation | tested | `security.test.ts`: "managing keys does not lead to the rights of a server key", `features.test.ts`: "nobody grant more than they have" |
| X14.22 | Secret exposure in frontend bundles | tested | `check-secrets.mjs`, `check-boundaries.mjs` |

### 15. Testing

12 tested and 8 implemented, of 22.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X15.1 | Duplicate webhooks | tested | `payments.test.ts`: "handles five identical webhooks at the same moment once" |
| X15.2 | Concurrent payment callbacks | tested | `payments.test.ts`: "creates one order when different messages, the returning customer and the worker all come at once" |
| X15.3 | Concurrent refunds | tested | `payments.test.ts`: "never pays back more than was paid, however many requests arrive at once", `gift-cards.test.ts`: "refunds and payments on the same card at the same moment add up" |
| X15.4 | Concurrent gift card redemption | tested | `gift-cards.test.ts`: "never spends more than the balance when many checkouts use one card at the same moment" |
| X15.5 | Concurrent inventory changes | tested | `integration.test.ts`: "does not oversell when many buyers check out at once", `load-test.mjs`: "scarce" |
| X15.6 | Duplicate order submissions | tested | `features.test.ts`: "creates one order from a double click", "can be repeated after a lost answer" |
| X15.7 | Concurrent QR scans | not applicable | `FINAL_PROJECT_SCOPE.md`. There are no QR codes in this project |
| X15.8 | API response times | tested | `TESTING.md`: "Performance", `load-test.mjs` |
| X15.9 | Database query performance | implemented | `TESTING.md`: "What the load test improved" |
| X15.10 | Concurrent checkouts | implemented | `TESTING.md`: "Whole purchase, 7 requests" |
| X15.11 | WebSocket connections | not applicable | `TESTING.md`: "WebSockets". There are no WebSockets in this project |
| X15.12 | Memory usage | implemented | `TESTING.md`: "Memory" |
| X15.13 | CPU usage | implemented | `TESTING.md`: "Processor" |
| X15.14 | Database connection pool | implemented | `TESTING.md`: "How many database connections" |
| X15.15 | Rate limiting | implemented | `TESTING.md`: "Request limit" |
| X15.16 | Unit, integration and browser tests | implemented | `TESTING.md`: "Results" |
| X15.17 | Journey: customer | tested | `customer.spec.ts`: "customer journey" |
| X15.18 | Journey: gift card | tested | `gift-cards.spec.ts`: "gift card journey" |
| X15.19 | Journey: admin | tested | `admin.spec.ts`: "admin journey" |
| X15.20 | Journey: payment | tested | `payments.test.ts`: "payment journey" |
| X15.21 | Journey: staff | tested | `admin.spec.ts`: "staff journey" |
| X15.22 | Do not confuse registered and simultaneous users | implemented | `TESTING.md`: "Registered is not the same as at once" |

### 16. Documentation

5 tested and 14 implemented, of 19.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X16.1 | README.md | implemented | `README.md` |
| X16.2 | FINAL_PROJECT_SCOPE.md | implemented | `FINAL_PROJECT_SCOPE.md` |
| X16.3 | ARCHITECTURE.md | implemented | `ARCHITECTURE.md` |
| X16.4 | DATABASE.md | implemented | `DATABASE.md` |
| X16.5 | API_DOCUMENTATION.md | tested | `API_DOCUMENTATION.md`, `check-docs.mjs`: "API routes" |
| X16.6 | PAYMENTS.md | implemented | `PAYMENTS.md` |
| X16.7 | PAYMENT_SECURITY.md | implemented | `PAYMENT_SECURITY.md` |
| X16.8 | WEBHOOKS.md | tested | `WEBHOOKS.md`, `check-docs.mjs`: "events" |
| X16.9 | GIFT_CARDS.md | implemented | `GIFT_CARDS.md` |
| X16.10 | SECURITY.md | implemented | `SECURITY.md` |
| X16.11 | TESTING.md | implemented | `TESTING.md` |
| X16.12 | DEPLOYMENT.md | implemented | `DEPLOYMENT.md` |
| X16.13 | DOCKER.md | implemented | `DOCKER.md` |
| X16.14 | CI_CD.md | implemented | `CI_CD.md` |
| X16.15 | TROUBLESHOOTING.md | implemented | `TROUBLESHOOTING.md` |
| X16.16 | ENVIRONMENT_SETUP.md | tested | `ENVIRONMENT_SETUP.md`, `check-docs.mjs`: "settings" |
| X16.17 | RELEASE_NOTES.md | implemented | `RELEASE_NOTES.md` |
| X16.18 | Type-check examples | tested | `check-docs.mjs`: "type-check" |
| X16.19 | Remove outdated documentation | tested | `RELEASE_NOTES.md`, `check-docs.mjs`: "leads nowhere" |

### 17. Release archive

1 tested and 19 implemented, of 20.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X17.1 | Complete source code | implemented | `make-archive.mjs`: "packages/commerce/src/index.ts" |
| X17.2 | Frontend applications | implemented | `make-archive.mjs`: "examples/nextjs-store/package.json" |
| X17.3 | Backend | implemented | `make-archive.mjs`: "packages/server/src/payments.ts" |
| X17.4 | Shared packages | implemented | `make-archive.mjs`: "packages/commerce/src/index.ts" |
| X17.5 | Database migrations | implemented | `make-archive.mjs`: "packages/server/migrations/001_init.sql" |
| X17.6 | Seed scripts | implemented | `make-archive.mjs`: "scripts/demo-setup.mjs" |
| X17.7 | Payment integrations | implemented | `make-archive.mjs`: "packages/commerce-stripe/src/index.ts" |
| X17.8 | Tests | implemented | `make-archive.mjs`: "tests/e2e/customer.spec.ts" |
| X17.9 | Documentation | implemented | `make-archive.mjs`: "README.md" |
| X17.10 | Docker configuration | implemented | `make-archive.mjs`: "docker-compose.yml" |
| X17.11 | CI/CD workflows | implemented | `make-archive.mjs`: ".github/workflows/ci.yml" |
| X17.12 | .env.example | implemented | `make-archive.mjs`: ".env.example" |
| X17.13 | Installation instructions | implemented | `ENVIRONMENT_SETUP.md` |
| X17.14 | Without: node_modules | implemented | `make-archive.mjs`: "node_modules" |
| X17.15 | Without: Actual .env secrets | implemented | `make-archive.mjs`: "ls-tree" |
| X17.16 | Without: Credentials | tested | `check-secrets.mjs` |
| X17.17 | Without: Temporary files | implemented | `.gitignore` |
| X17.18 | Without: Build caches | implemented | `make-archive.mjs`: "dist" |
| X17.19 | Without: Unnecessary local artifacts | implemented | `make-archive.mjs`: "ls-tree" |
| X17.20 | Unpack in a new folder, install, build, test | implemented | `ci.yml`: "Unpack, install, build and test", `TESTING.md`: "Archive unpacked" |

## Part 4: second review

| Id | Finding | State | Evidence |
| --- | --- | --- | --- |
| F-01 | Start of a payment | tested | `payments.ts`: "const claim", `audit.test.ts`: "asks the gateway for the money exactly once" |
| F-02 | Downloads and stores | tested | `008_audit.sql`: "downloads_file", `audit.test.ts`: "are found before an existing database is migrated" |
| F-03 | Payments and orders | tested | `008_audit.sql`: "payments_order", `audit.test.ts`: "always belong to the same checkout" |
| F-04 | Stripe refunds beyond the first page | tested | `packages/commerce-stripe/src/index.ts`: "Iterating reads every page", `audit.test.ts`: "is found on the first page and on any other" |
| F-05 | Two-step sign-in | tested | `mfa.ts`, `staff-mfa.test.ts`: "needs the password and a code, and a code works once", `admin.spec.ts`: "two-step sign-in" |
| F-06 | Real providers | external | `PAYMENTS.md`: "Waiting for". Needs merchant accounts |
| F-07 | Proof of payment | tested | `payments.ts`: "amountSignedByUs", `audit.test.ts`: "is not believed when it leaves out", `providers.test.ts`: "does not create an order from an answer that" |
| F-08 | Backups | tested | `backup.sh`, `backup-schedule.sh`, `backup.test.ts`: "are tried out, encrypted for somebody else's key, and come back whole". Copying them off the machine is described and needs a storage account |
| F-09 | GitHub and official images | external | `ci.yml`, `pin-images.mjs`. Needs a repository on GitHub and a network that reaches Docker Hub |
| F-10 | PayPal, subscriptions, invoices | missing | `FINAL_PROJECT_SCOPE.md`: "Named in the original prompt for later". Outside the directive, which puts correctness before features |
