# Master checklist

Every requirement with its state and the evidence for it. `pnpm check` opens every file named here and looks for every quoted test title or word, so a claim cannot outlive its code. It cannot judge whether the evidence is good. For that, open it.

| Source | Requirements | Completed | Partial | Missing | Needs something from outside | Not applicable |
| --- | --: | --: | --: | --: | --: | --: |
| Phase 3 contract | 225 | 225 | 0 | 0 | 0 | 0 |
| Original prompt, sections 2 and 4 to 31 | 579 | 557 | 1 | 3 | 3 | 15 |
| Final directive, sections 1 to 17 | 366 | 352 | 0 | 0 | 9 | 5 |
| **Together** | **1170** | **1134** | **1** | **3** | **12** | **20** |

**Completed** means: built, connected, stored in the database where it has to be, checked on the server, and covered by a test that was run. **Needs something from outside** means: built and tested with a stand-in, but the last step needs an account, a network or a service that was not available. Nothing known is broken.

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
| `H15` Gift card foundation | Not done | Completed, as a full ledger with 28 tests |
| `K10` Docker setup instructions | Partial, the image was never built | Completed. The containers were built and run |
| The other 223 | Complete | Checked again against the source. Two were weaker than reported: the fixed order of one payment per order (`I`, payments) had to be rebuilt for gift cards, and limits, roles and reports had the gaps listed in [Security](SECURITY.md#what-the-audit-found) |

The original prompt never had numbers for its requirements. Here every bullet of its sections 2 and 4 to 31 counts as one. Section 3 is a proposed folder structure, 1 and 32 to 34 describe goals and ways of working.

## Part 1: Phase 3 contract

### A. React SDK

25 of 25 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| A1 | Create the React package inside the existing monorepo | completed | `packages/commerce-react/package.json` |
| A2 | Integrate it with the existing core Commerce SDK | completed | `provider.tsx`: "createCommerce" |
| A3 | Implement CommerceProvider | completed | `provider.tsx`: "CommerceProvider", `hooks.test.tsx`: "explains wrong setup" |
| A4 | Implement useCommerce | completed | `provider.tsx`: "useCommerce" |
| A5 | Implement useProducts | completed | `hooks.ts`: "function useProducts", `hooks.test.tsx`: "shares one request between components" |
| A6 | Implement useProduct | completed | `hooks.ts`: "function useProduct(", `hooks.test.tsx`: "keeps results apart when the id changes quickly" |
| A7 | Implement useCart | completed | `hooks.ts`: "function useCart(", `hooks.test.tsx`: "updates every component and applies quick clicks in order" |
| A8 | Implement useAddToCart | completed | `hooks.ts`: "useAddToCart", `hooks.test.tsx`: "updates every component and applies quick clicks in order" |
| A9 | Implement useUpdateCartItem | completed | `hooks.ts`: "useUpdateCartItem", `hooks.test.tsx`: "updates every component and applies quick clicks in order" |
| A10 | Implement useRemoveFromCart | completed | `hooks.ts`: "useRemoveFromCart", `stores.spec.ts`: "compare, buy a variant with a coupon" |
| A11 | Implement useCheckout | completed | `hooks.ts`: "function useCheckout", `hooks.test.tsx`: "sends it to quote and checkout" |
| A12 | Implement useOrders | completed | `hooks.ts`: "function useOrders", `hooks.test.tsx`: "refreshes an order after a return" |
| A13 | Implement useCustomer | completed | `hooks.ts`: "function useCustomer", `stores.spec.ts`: "an account: confirm the email, forget the password, keep addresses" |
| A14 | Implement useAuth | completed | `hooks.ts`: "function useAuth", `hooks.test.tsx`: "does not call the server for guests" |
| A15 | Implement useCoupons | completed | `hooks.ts`: "function useCoupons", `hooks.test.tsx`: "remembers a valid coupon" |
| A16 | Implement loading states | completed | `query.ts`: "isLoading", `hooks.test.tsx`: "reports errors, not-found and recovers with refetch" |
| A17 | Implement error states | completed | `query.ts`: "error", `hooks.test.tsx`: "reports errors, not-found and recovers with refetch" |
| A18 | Implement proper TypeScript types | completed | `query.ts`: "interface QueryResult", `packages/commerce-react/tsconfig.json` |
| A19 | Prevent unnecessary API requests where practical | completed | `hooks.test.tsx`: "shares one request between components and strict-mode remounts" |
| A20 | Ensure hooks handle asynchronous operations correctly | completed | `hooks.test.tsx`: "keeps results apart when the id changes quickly" |
| A21 | Ensure provider configuration is validated | completed | `hooks.test.tsx`: "explains wrong setup" |
| A22 | Add React package exports | completed | `packages/commerce-react/package.json`: "exports", `check-packages.mjs` |
| A23 | Add build configuration | completed | `packages/commerce-react/tsconfig.json` |
| A24 | Add package-level tests | completed | `hooks.test.tsx` |
| A25 | Add a working React example | completed | `examples/react-store/src/app.tsx`, `stores.spec.ts`: "Kilohertz, the React store" |

### B. Next.js

14 of 14 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| B1 | Next.js integration package | completed | `packages/commerce-next/package.json` |
| B2 | App Router compatibility | completed | `examples/nextjs-store/app/layout.tsx`, `stores.spec.ts`: "Taana, the Next.js store" |
| B3 | Server-side product fetching | completed | `packages/commerce-next/src/server.ts`: "getProducts", `next.test.ts`: "caches with tags, and can opt out" |
| B4 | Client-side cart integration | completed | `packages/commerce-next/src/client.tsx`, `examples/nextjs-store/components/cart.tsx` |
| B5 | Checkout integration | completed | `examples/nextjs-store/components/checkout.tsx`, `customer.spec.ts`: "customer journey" |
| B6 | Product page data helpers | completed | `next.test.ts`: "turns a missing product into null or the not-found page" |
| B7 | Category/product listing helpers | completed | `packages/commerce-next/src/server.ts`: "getCategories", `next.test.ts`: "loads collections, related products and reviews" |
| B8 | Proper environment configuration | completed | `next.test.ts`: "prefers the private API address and names the variable that is missing" |
| B9 | Server-only configuration separation | completed | `packages/commerce-next/src/server.ts`: "server-only" |
| B10 | Client/server boundary protection | completed | `check-boundaries.mjs` |
| B11 | Secure handling of public and private credentials | completed | `next.test.ts`: "refuses to run when a secret key has a NEXT_PUBLIC_ name", `check-secrets.mjs` |
| B12 | TypeScript support | completed | `packages/commerce-next/tsconfig.json` |
| B13 | Build and export configuration | completed | `packages/commerce-next/package.json`: "exports", `check-packages.mjs` |
| B14 | Example Next.js storefront | completed | `examples/nextjs-store/app/page.tsx`, `stores.spec.ts`: "Taana, the Next.js store" |

### C. Storefronts

30 of 30 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| C1 | Homepage | completed | `examples/nextjs-store/app/page.tsx` |
| C2 | Product listing | completed | `examples/nextjs-store/app/shop/page.tsx`, `stores.spec.ts`: "search, collections and sold-out sizes" |
| C3 | Product details | completed | `examples/nextjs-store/app/shop/[slug]/page.tsx`, `customer.spec.ts`: "customer journey" |
| C4 | Product images | completed | `product-pair.tsx`, `demo-data.mjs`: "ajrak-kurta" |
| C5 | Variants where supported | completed | `buy-box.tsx`, `stores.spec.ts`: "search, collections and sold-out sizes" |
| C6 | Cart | completed | `examples/nextjs-store/components/cart.tsx`, `customer.spec.ts`: "customer journey" |
| C7 | Quantity management | completed | `customer.spec.ts`: "One more Ajrak kurta" |
| C8 | Coupon application | completed | `customer.spec.ts`: "a wrong discount code explains itself" |
| C9 | Checkout | completed | `examples/nextjs-store/components/checkout.tsx`, `customer.spec.ts`: "customer journey" |
| C10 | Order confirmation | completed | `examples/nextjs-store/components/order.tsx`, `customer.spec.ts`: "is confirmed" |
| C11 | Customer account/order history where supported | completed | `examples/nextjs-store/components/account.tsx`, `customer.spec.ts`: "Order #" |
| C12 | Responsive mobile layout | completed | `examples/nextjs-store/app/globals.css`: "@media" |
| C13 | Homepage | completed | `examples/react-store/src/app.tsx`, `stores.spec.ts`: "Kilohertz, the React store" |
| C14 | Product categories | completed | `examples/react-store/src/app.tsx`: "useCategories" |
| C15 | Product listing | completed | `range.tsx`, `stores.spec.ts`: "Results for keyboard" |
| C16 | Product details | completed | `range.tsx`, `stores.spec.ts`: "Low-profile keyboard" |
| C17 | Product specifications | completed | `range.tsx`: "attributes" |
| C18 | Cart | completed | `examples/react-store/src/cart.tsx`, `stores.spec.ts`: "Subtotal $268.00" |
| C19 | Checkout | completed | `examples/react-store/src/checkout.tsx`, `stores.spec.ts`: "Place order" |
| C20 | Order confirmation | completed | `examples/react-store/src/payment.tsx`, `stores.spec.ts`: "is confirmed" |
| C21 | Inventory-aware product availability | completed | `stores.spec.ts`: "Out of stock" |
| C22 | Responsive layout | completed | `examples/react-store/src/style.css`: "@media" |
| C23 | Homepage | completed | `shelves.js`, `stores.spec.ts`: "Nukkar, the plain JavaScript store" |
| C24 | Product catalogue | completed | `shelves.js`, `stores.spec.ts`: "9 things on the shelf" |
| C25 | Product details | completed | `shelves.js`, `stores.spec.ts`: "Olive soap" |
| C26 | Search and filtering where supported | completed | `stores.spec.ts`: "Filters live in the address" |
| C27 | Cart | completed | `counter.js`, `stores.spec.ts`: "Put in basket" |
| C28 | Checkout | completed | `counter.js`, `stores.spec.ts`: "Go to the counter" |
| C29 | Order history | completed | `examples/vanilla-js-store/src/account.js`, `stores.spec.ts`: "Your orders" |
| C30 | Responsive layout | completed | `examples/vanilla-js-store/src/style.css`: "@media" |

### D. Documentation website

26 of 26 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| D1 | Introduction | completed | `docs/guide/introduction.md` |
| D2 | What is XEVNOX Commerce? | completed | `docs/guide/introduction.md`: "What is XEVNOX Commerce?" |
| D3 | Architecture overview | completed | `ARCHITECTURE.md` |
| D4 | Installation | completed | `ENVIRONMENT_SETUP.md` |
| D5 | Environment setup | completed | `ENVIRONMENT_SETUP.md`: "Settings" |
| D6 | Backend setup | completed | `ENVIRONMENT_SETUP.md`: "Your own shop" |
| D7 | Database setup | completed | `DATABASE.md`: "Set up" |
| D8 | SDK initialization | completed | `docs/guide/quick-start.md`: "Create the client", `ENVIRONMENT_SETUP.md`: "SDK options" |
| D9 | Products API | completed | `docs/storefront/products.md` |
| D10 | Categories API | completed | `docs/storefront/categories.md` |
| D11 | Cart API | completed | `docs/storefront/cart.md` |
| D12 | Checkout API | completed | `docs/storefront/checkout.md` |
| D13 | Payment integration | completed | `PAYMENTS.md` |
| D14 | Stripe configuration | completed | `docs/payments/stripe.md` |
| D15 | Orders API | completed | `docs/storefront/orders.md` |
| D16 | Customer authentication | completed | `docs/storefront/customers.md` |
| D17 | Admin dashboard | completed | `docs/admin/dashboard.md` |
| D18 | React integration | completed | `docs/integrations/react.md` |
| D19 | Next.js integration | completed | `docs/integrations/nextjs.md` |
| D20 | Webhooks | completed | `WEBHOOKS.md` |
| D21 | Error handling | completed | `docs/storefront/errors.md` |
| D22 | TypeScript examples | completed | `docs/storefront/typescript.md`, `check-docs.mjs`: "type-check" |
| D23 | Deployment | completed | `DEPLOYMENT.md` |
| D24 | Troubleshooting | completed | `TROUBLESHOOTING.md` |
| D25 | Security recommendations | completed | `SECURITY.md` |
| D26 | FAQ | completed | `docs/operate/faq.md` |

### E. Analytics

12 of 12 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| E1 | Total sales | completed | `analytics.ts`: "gross", `reports.test.ts`: "adds up to what really happened" |
| E2 | Total orders | completed | `analytics.ts`, `reports.test.ts`: "adds up to what really happened" |
| E3 | Average order value | completed | `analytics.ts`: "averageOrderValue", `reports.test.ts`: "averageOrderValue" |
| E4 | Revenue over time | completed | `analytics.ts`: "series", `analytics-webhooks-plugins.test.ts`: "separates gross, refunded and net, by local day" |
| E5 | Order status breakdown | completed | `analytics.ts`: "orderStatus", `analytics-webhooks-plugins.test.ts`: "reports status, best sellers, coupons, refunds and low stock" |
| E6 | Best-selling products | completed | `analytics.ts`: "bestSellers", `analytics-webhooks-plugins.test.ts`: "reports status, best sellers, coupons, refunds and low stock" |
| E7 | Low-stock products | completed | `analytics.ts`: "lowStock", `analytics-webhooks-plugins.test.ts`: "reports status, best sellers, coupons, refunds and low stock" |
| E8 | Coupon usage statistics | completed | `analytics.ts`: "coupons", `analytics-webhooks-plugins.test.ts`: "reports status, best sellers, coupons, refunds and low stock" |
| E9 | Refund statistics | completed | `analytics.ts`: "refunds", `analytics-webhooks-plugins.test.ts`: "leaves out refunds of payments without an order" |
| E10 | Date-range filtering | completed | `analytics-webhooks-plugins.test.ts`: "with inclusive ends", "handles a day that is 23 hours long" |
| E11 | Analytics API endpoints | completed | `admin-orders-routes.ts`: "/v1/admin/analytics" |
| E12 | Admin dashboard analytics integration | completed | `packages/server/admin/app.js`, `admin.spec.ts`: "analytics", "Overview" |

### F. Outgoing webhooks

23 of 23 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| F1 | order.created | completed | `analytics-webhooks-plugins.test.ts`: "delivers signed order events after commit" |
| F2 | order.paid | completed | `analytics-webhooks-plugins.test.ts`: "order.paid" |
| F3 | order.cancelled | completed | `orders.ts`: "order.cancelled", `analytics-webhooks-plugins.test.ts`: "delivers signed order events after commit" |
| F4 | order.refunded | completed | `payments.ts`: "order.refunded", `analytics-webhooks-plugins.test.ts`: "delivers signed order events after commit" |
| F5 | order.shipped | completed | `orders.ts`: "order.shipped" |
| F6 | order.delivered | completed | `orders.ts`: "order.delivered" |
| F7 | product.created | completed | `catalog.ts`: "product.created", `analytics-webhooks-plugins.test.ts`: "sends product, inventory and coupon events" |
| F8 | product.updated | completed | `catalog.ts`: "product.updated", `analytics-webhooks-plugins.test.ts`: "sends product, inventory and coupon events" |
| F9 | inventory.updated | completed | `inventory.ts`: "inventory.updated", `analytics-webhooks-plugins.test.ts`: "sends product, inventory and coupon events" |
| F10 | coupon.created | completed | `admin-routes.ts`: "coupon.created", `analytics-webhooks-plugins.test.ts`: "sends product, inventory and coupon events" |
| F11 | Webhook registration | completed | `admin-settings-routes.ts`: "/v1/admin/webhooks" |
| F12 | Webhook secret generation | completed | `events.ts`: "whsec_", `features.test.ts`: "rotate their secret without losing an event" |
| F13 | HMAC signatures | completed | `events.ts`: "signPayload", `analytics-webhooks-plugins.test.ts`: "verifies signatures strictly" |
| F14 | Timestamp verification guidance | completed | `WEBHOOKS.md`: "more than five minutes off", `analytics-webhooks-plugins.test.ts`: "verifies signatures strictly" |
| F15 | Retry mechanism | completed | `analytics-webhooks-plugins.test.ts`: "retries with backoff, records every attempt, gives up, and can be replayed" |
| F16 | Exponential backoff | completed | `events.ts`: "backoffSeconds", `analytics-webhooks-plugins.test.ts`: "retries with backoff" |
| F17 | Delivery attempt records | completed | `003_phase3.sql`: "webhook_attempts", `analytics-webhooks-plugins.test.ts`: "records every attempt" |
| F18 | Delivery status tracking | completed | `003_phase3.sql`: "webhook_deliveries", `analytics-webhooks-plugins.test.ts`: "records every attempt" |
| F19 | Failure handling | completed | `events.ts`: "giveUp", `features.test.ts`: "are turned off after ten lost deliveries in a row" |
| F20 | Timeout handling | completed | `analytics-webhooks-plugins.test.ts`: "times out slow receivers and never sends the same delivery from two workers" |
| F21 | Duplicate-delivery protection guidance | completed | `WEBHOOKS.md`: "Expect repeats" |
| F22 | Admin webhook management interface | completed | `packages/server/admin/system.js`: "Webhooks", `stores.spec.ts`: "through the webhook" |
| F23 | Tests for successful and failed deliveries | completed | `analytics-webhooks-plugins.test.ts`: "delivers signed order events after commit", "retries with backoff" |

### G. Plugins and adapters

14 of 14 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| G1 | Plugin interface | completed | `plugins.ts`: "interface CommercePlugin" |
| G2 | Plugin registration | completed | `plugins.ts`: "definePlugin", `xevnox.config.mjs` |
| G3 | Plugin lifecycle | completed | `analytics-webhooks-plugins.test.ts`: "closes the rest in reverse order" |
| G4 | Configuration support | completed | `plugins.ts`: "safeParseAsync", `analytics-webhooks-plugins.test.ts`: "stops the server for a broken plugin" |
| G5 | Validation | completed | `analytics-webhooks-plugins.test.ts`: "with a message that never contains the bad value", `features.test.ts`: "cannot register what they did not declare" |
| G6 | Error isolation | completed | `analytics-webhooks-plugins.test.ts`: "a crashing validator blocks checkout, a crashing shipping provider only loses its own rates" |
| G7 | Plugin discovery/documentation | completed | `docs/extend/plugins.md`, `admin-settings-routes.ts`: "/v1/admin/plugins" |
| G8 | Adapter interface | completed | `plugins.ts`: "interface PluginContext" |
| G9 | Payment provider adapter contract | completed | `providers.ts`: "interface PaymentProvider", `packages/commerce-stripe/src/index.ts` |
| G10 | Email provider adapter contract | completed | `email.ts`: "interface EmailProvider", `packages/commerce-smtp/src/index.ts` |
| G11 | Shipping provider adapter contract | completed | `shipping.ts`: "interface ShippingProvider", `analytics-webhooks-plugins.test.ts`: "offers plugin shipping rates and prices them on the server" |
| G12 | Storage adapter contract where appropriate | completed | `storage.ts`: "interface StorageProvider" |
| G13 | Tests for plugin registration and failures | completed | `analytics-webhooks-plugins.test.ts`: "refuses reserved or duplicate providers and late registration", "skips a failing optional plugin completely" |
| G14 | Example plugin | completed | `local-courier.mjs` |

### H. Commerce features

29 of 29 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| H1 | Product variants and variant management | completed | `catalog.ts`: "addVariant", `commerce.test.ts`: "hides inactive variants" |
| H2 | Collections or tags | completed | `catalog.ts`: "createCollection", `features.test.ts`: "collections keep the store's order" |
| H3 | Better product filtering | completed | `commerce.test.ts`: "searches, filters by tag, price and stock" |
| H4 | Product search | completed | `catalog.ts`, `commerce.test.ts`: "searches, filters by tag, price and stock", `features.test.ts`: "finds products by SKU and barcode" |
| H5 | Product image management improvements | completed | `storage.ts`: "storeImage", `commerce.test.ts`: "stores real images only" |
| H6 | Cart recovery foundation | completed | `cart.ts`: "abandonedCarts", `commerce.test.ts`: "lists abandoned carts of known customers only" |
| H7 | Cart merge after customer login | completed | `commerce.test.ts`: "merges the guest cart at login, capped at stock" |
| H8 | Cart expiration handling | completed | `commerce.test.ts`: "replaces an expired cart and marks old ones in cleanup" |
| H9 | Correct stock/price validation during checkout | completed | `commerce.test.ts`: "quotes exactly what checkout charges and refuses a stale total", `integration.test.ts`: "ignores client-supplied prices" |
| H10 | Promotion rules | completed | `pricing.ts`: "bestPromotions", `commerce.test.ts`: "discounts only matching lines" |
| H11 | Percentage discounts | completed | `unit.test.ts`: "applies discount, then tax on the discounted goods" |
| H12 | Fixed discounts | completed | `pricing.ts`: "fixed", `unit.test.ts`: "never discounts below zero and honours caps" |
| H13 | Coupon usage restrictions | completed | `commerce.test.ts`: "enforces per-customer limits and expiry through the API", `integration.test.ts`: "enforces a coupon usage limit under contention" |
| H14 | Coupon expiry | completed | `unit.test.ts`: "rejects expired and below-minimum coupons" |
| H15 | Gift card foundation if architecture permits | completed | `gift-cards.ts`, `gift-cards.test.ts`: "combines several cards with a card payment" |
| H16 | Shipping methods | completed | `shipping.ts`, `features.test.ts`: "offers a method by region" |
| H17 | Shipment records | completed | `003_phase3.sql`: "shipments", `commerce.test.ts`: "follows the allowed steps and keeps the order in sync" |
| H18 | Tracking information | completed | `orders.ts`: "tracking", `commerce.test.ts`: "follows the allowed steps and keeps the order in sync" |
| H19 | Shipping status transitions | completed | `states.ts`: "shipmentTransitions", `commerce.test.ts`: "follows the allowed steps and keeps the order in sync" |
| H20 | Weight-based shipping foundation if supported by the current data model | completed | `shipping.ts`: "weightGrams", `stores.spec.ts`: "for 600 g" |
| H21 | Saved addresses | completed | `customers.ts`: "saveAddress", `commerce.test.ts`: "manages addresses with exactly one default" |
| H22 | Account profile updates | completed | `customers.ts`: "updateProfile", `commerce.test.ts`: "changes the password and signs out other devices" |
| H23 | Account deletion workflow | completed | `customers.ts`: "deleteAccount", `commerce.test.ts`: "deletes the account but keeps anonymous order totals" |
| H24 | Password reset and verification integration checks | completed | `email-admin.test.ts`: "verifies, resets once, and signs out old sessions", `customer.spec.ts`: "a forgotten password is replaced" |
| H25 | Staff roles | completed | `staff.ts`: "ROLES", `features.test.ts`: "lets a store build its own roles" |
| H26 | Role-based access control | completed | `hardening.test.ts`: "enforces roles on the server", "protects every admin route" |
| H27 | Staff management | completed | `staff.ts`: "changeStaff", `admin.spec.ts`: "staff journey" |
| H28 | Audit logs | completed | `db.ts`: "export async function audit", `packages/server/admin/system.js`: "Activity" |
| H29 | API key management/rotation foundation | completed | `hardening.test.ts`: "rotates API keys without downtime" |

### I. Security and payment hardening

18 of 18 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| I1 | Refund webhook state transitions cannot move backwards | completed | `hardening.test.ts`: "never moves backwards and ignores duplicates" |
| I2 | Duplicate refund events are idempotent | completed | `hardening.test.ts`: "never moves backwards and ignores duplicates", "records refunds made in the Stripe dashboard once" |
| I3 | Paid order cancellation cannot silently restock stock without an appropriate refund workflow | completed | `hardening.test.ts`: "does not restock when the refund is declined", "refunds what is left, then restocks" |
| I4 | Mock payment cannot accidentally be enabled in production | completed | `app.ts`: "Mock payments need NODE_ENV", `hardening.test.ts`: "refuses mock payments when NODE_ENV is" |
| I5 | Stripe failed, canceled, pending and succeeded states are mapped correctly | completed | `hardening.test.ts`: "maps every Stripe status" |
| I6 | Payment amount and currency are validated server-side | completed | `payments.test.ts`: "does not trust the provider's answer either when the %s is different there" |
| I7 | Checkout price snapshots cannot be manipulated by clients | completed | `integration.test.ts`: "ignores client-supplied prices", `commerce.test.ts`: "quotes exactly what checkout charges" |
| I8 | Inventory reservations are concurrency-safe | completed | `integration.test.ts`: "does not oversell when many buyers check out at once" |
| I9 | Expired checkout reservations are handled safely | completed | `integration.test.ts`: "expiry releases stock and cancels the intent", `hardening.test.ts`: "keeps the reservation while a payment is still processing" |
| I10 | Old customer sessions are invalidated after password reset | completed | `email-admin.test.ts`: "verifies, resets once, and signs out old sessions" |
| I11 | Password reset tokens are hashed, expiring and single-use | completed | `recovery.ts`: "sha256", `email-admin.test.ts`: "verifies, resets once, and signs out old sessions" |
| I12 | Verification tokens are expiring and single-use | completed | `recovery.ts`, `email-admin.test.ts`: "verifies, resets once, and signs out old sessions" |
| I13 | Admin authorization is checked on the server | completed | `hardening.test.ts`: "protects every admin route", "gives every role exactly the routes its permissions allow" |
| I14 | CSRF protection is addressed wherever cookie-based authentication requires it | completed | `SECURITY.md`: "CSRF" |
| I15 | Rate limiting is suitable for the deployment architecture | completed | `limits.ts`: "limitAttempts", `hardening.test.ts`: "shares login attempts between server instances" |
| I16 | Secrets never enter frontend bundles | completed | `check-secrets.mjs`, `check-boundaries.mjs` |
| I17 | Sensitive actions are audited | completed | `db.ts`: "export async function audit", `005_commerce.sql`: "audit" |
| I18 | Transaction rollback failures do not hide the original error | completed | `hardening.test.ts`: "reports the original error even when ROLLBACK fails" |

### J. Testing

16 of 16 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| J1 | Unit tests for new React hooks | completed | `hooks.test.tsx` |
| J2 | Unit tests for analytics | completed | `analytics-webhooks-plugins.test.ts`: "separates gross, refunded and net, by local day", `reports.test.ts`: "adds up to what really happened" |
| J3 | Unit tests for plugin system | completed | `analytics-webhooks-plugins.test.ts`: "refuses reserved or duplicate providers", `features.test.ts`: "cannot register what they did not declare" |
| J4 | Webhook signature tests | completed | `analytics-webhooks-plugins.test.ts`: "verifies signatures strictly" |
| J5 | Webhook retry tests | completed | `analytics-webhooks-plugins.test.ts`: "retries with backoff, records every attempt" |
| J6 | Authentication tests | completed | `email-admin.test.ts`: "verifies, resets once, and signs out old sessions", `integration.test.ts`: "rate limits login" |
| J7 | Authorization tests | completed | `hardening.test.ts`: "protects every admin route", `security.test.ts`: "lead nowhere on any admin route" |
| J8 | Payment state transition tests | completed | `unit.test.ts`: "blocks invalid transitions", `hardening.test.ts`: "maps every Stripe status" |
| J9 | Refund tests | completed | `payments.test.ts`: "refunds", `hardening.test.ts`: "allows only forward transitions" |
| J10 | Inventory concurrency tests | completed | `integration.test.ts`: "does not oversell when many buyers check out at once", `gift-cards.test.ts`: "many at once" |
| J11 | Integration tests for SDK/backend | completed | `integration.test.ts`: "register, browse, cart, coupon, pay, order, fulfil, refund" |
| J12 | Storefront build verification | completed | `ci.yml`: "pnpm test:e2e", `package.json`: "build:examples" |
| J13 | Documentation build verification | completed | `ci.yml`: "pnpm docs:build" |
| J14 | Full monorepo build | completed | `package.json`: "build" |
| J15 | Full typecheck | completed | `package.json`: "typecheck", `ci.yml`: "pnpm typecheck" |
| J16 | Full existing test suite | completed | `TESTING.md`: "Results", `ci.yml`: "pnpm test:integration" |

### K. Developer experience and release

18 of 18 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| K1 | Verify package naming and exports | completed | `check-packages.mjs`: "publint" |
| K2 | Verify TypeScript declaration generation | completed | `check-packages.mjs`, `packages/commerce/package.json`: "types" |
| K3 | Verify ESM compatibility | completed | `check-packages.mjs`: "esm.mjs" |
| K4 | Verify package build outputs | completed | `check-packages.mjs` |
| K5 | Add useful package READMEs | completed | `packages/commerce/README.md`, `packages/commerce-jazzcash/README.md`, `packages/server/README.md` |
| K6 | Add root README | completed | `README.md` |
| K7 | Add ".env.example" files | completed | `.env.example`, `examples/nextjs-store/.env.example`, `examples/react-store/.env.example` |
| K8 | Add database migration instructions | completed | `DATABASE.md`: "Migrations" |
| K9 | Add seed instructions | completed | `ENVIRONMENT_SETUP.md`: "db:seed" |
| K10 | Add Docker setup instructions | completed | `DOCKER.md`, `docker-smoke.mjs` |
| K11 | Add development scripts | completed | `package.json`: "dev" |
| K12 | Add linting configuration where appropriate | completed | `biome.json` |
| K13 | Add formatting configuration | completed | `biome.json`: "formatter" |
| K14 | Add CI workflow for build, typecheck and tests | completed | `ci.yml` |
| K15 | Add release/versioning preparation | completed | `.changeset/config.json`, `CI_CD.md`: "Publish to npm" |
| K16 | Add npm publishing configuration without publishing packages automatically | completed | `release.yml`, `packages/commerce/package.json`: "publishConfig" |
| K17 | Add license and contribution guidance where appropriate | completed | `LICENSE`, `CONTRIBUTING.md` |
| K18 | Check that no secrets or local environment files are committed | completed | `check-secrets.mjs`, `make-archive.mjs` |

## Part 2: original prompt

### 2. Product architecture

29 of 33 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P2.1 | Node.js | completed | `package.json`: "node" |
| P2.2 | TypeScript | completed | `packages/server/tsconfig.json` |
| P2.3 | pnpm workspaces | completed | `pnpm-workspace.yaml` |
| P2.4 | Turborepo | not applicable | `ARCHITECTURE.md`: "pnpm scripts instead of Turborepo". Another tool was chosen, as the prompt allows |
| P2.5 | PostgreSQL | completed | `001_init.sql` |
| P2.6 | Prisma or another well-maintained type-safe ORM | not applicable | `ARCHITECTURE.md`: "SQL instead of an ORM". SQL instead, as explained there |
| P2.7 | Redis for caching and temporary state where necessary | not applicable | `ARCHITECTURE.md`: "No Redis". PostgreSQL does it, as explained there |
| P2.8 | Fastify or NestJS for the backend API | completed | `app.ts`: "Fastify" |
| P2.9 | Zod for runtime validation | completed | `storefront-routes.ts`: "strict()" |
| P2.10 | Vitest for unit and integration testing | completed | `packages/server/package.json`, `unit.test.ts` |
| P2.11 | Playwright for browser-based end-to-end testing | completed | `playwright.config.ts` |
| P2.12 | Docker and Docker Compose | completed | `Dockerfile`, `docker-compose.yml` |
| P2.13 | Product operations | completed | `catalog.ts` |
| P2.14 | Cart calculations | completed | `cart.ts`: "quoteCart" |
| P2.15 | Checkout sessions | completed | `checkout.ts`: "createCheckout" |
| P2.16 | Payment processing | completed | `payments.ts` |
| P2.17 | Inventory validation | completed | `inventory.ts`: "reserve" |
| P2.18 | Order creation | completed | `orders.ts`: "placeOrder" |
| P2.19 | Authentication | completed | `customers.ts`, `staff.ts` |
| P2.20 | Customer management | completed | `customers.ts` |
| P2.21 | Shipping | completed | `shipping.ts` |
| P2.22 | Taxes | completed | `tax.ts` |
| P2.23 | Discounts | completed | `pricing.ts` |
| P2.24 | Refunds | completed | `payments.ts`: "refundOrder" |
| P2.25 | Webhooks | completed | `events.ts` |
| P2.26 | Admin operations | completed | `admin-routes.ts` |
| P2.27 | PostgreSQL | completed | `db.ts` |
| P2.28 | Redis | not applicable | `ARCHITECTURE.md`: "No Redis". PostgreSQL does it |
| P2.29 | Payment providers | completed | `providers.ts`: "interface PaymentProvider" |
| P2.30 | Shipping providers | completed | `shipping.ts`: "interface ShippingProvider" |
| P2.31 | Email providers | completed | `email.ts`: "interface EmailProvider" |
| P2.32 | Object storage | completed | `storage.ts`: "interface StorageProvider" |
| P2.33 | External integrations | completed | `plugins.ts`, `WEBHOOKS.md` |

### 4. Core commerce engine

14 of 14 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P4.1 | Async operations | completed | `packages/commerce/src/http.ts`: "async function request" |
| P4.2 | TypeScript autocomplete | completed | `types.ts`: "export interface Product", `check-docs.mjs`: "type-check" |
| P4.3 | Consistent error handling | completed | `http.ts`: "class CommerceError", `docs/storefront/errors.md` |
| P4.4 | Request timeouts | completed | `http.ts`: "AbortSignal.timeout" |
| P4.5 | Retry policies where safe | completed | `http.ts`: "Only reads are retried" |
| P4.6 | Cancellation where appropriate | completed | `http.ts`: "ABORTED", `docs/storefront/products.md`: "Cancel a request" |
| P4.7 | Configurable API clients | completed | `http.ts`: "interface HttpOptions", `ENVIRONMENT_SETUP.md`: "SDK options" |
| P4.8 | Request interceptors | completed | `ENVIRONMENT_SETUP.md`: "Sees every request and answer". Through the option fetch |
| P4.9 | Response interceptors | completed | `ENVIRONMENT_SETUP.md`: "Sees every request and answer". The same option |
| P4.10 | Pagination | completed | `routes.ts`: "limit", `types.ts`: "interface Page" |
| P4.11 | Filtering | completed | `commerce.test.ts`: "searches, filters by tag, price and stock" |
| P4.12 | Sorting | completed | `catalog.ts`: "price_asc", `features.test.ts`: "collections keep the store's order" |
| P4.13 | Search | completed | `features.test.ts`: "is found by its newest texts and numbers, whoever changed them" |
| P4.14 | API versioning | completed | `API_DOCUMENTATION.md`: "a breaking change would get a new prefix" |

### 5. Products engine

35 of 35 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P5.1 | Create products | completed | `catalog.ts`: "createProduct", `admin.spec.ts`: "admin journey" |
| P5.2 | Update products | completed | `catalog.ts`: "updateProduct", `commerce.test.ts`: "patching one field keeps the others" |
| P5.3 | Delete products | completed | `catalog.ts`: "deleteProduct", `features.test.ts`: "deletes only what nobody bought" |
| P5.4 | Retrieve individual products | completed | `catalog.ts`: "getProduct" |
| P5.5 | Retrieve all products | completed | `catalog.ts`: "listProducts" |
| P5.6 | Product categories | completed | `catalog.ts`: "categories" |
| P5.7 | Product collections | completed | `catalog.ts`: "createCollection", `features.test.ts`: "collections keep the store's order" |
| P5.8 | Product descriptions | completed | `catalog.ts`: "description" |
| P5.9 | Product images | completed | `storage.ts`: "storeImage", `commerce.test.ts`: "stores real images only" |
| P5.10 | Multiple product images | completed | `catalog.ts`: "images", `product-pair.tsx` |
| P5.11 | Product pricing | completed | `catalog.ts`: "price" |
| P5.12 | Compare-at pricing | completed | `catalog.ts`: "compareAtPrice" |
| P5.13 | SKU management | completed | `catalog.ts`: "sku", `features.test.ts`: "finds products by SKU and barcode" |
| P5.14 | Barcode support | completed | `catalog.ts`: "barcode", `features.test.ts`: "finds products by SKU and barcode" |
| P5.15 | Product variants | completed | `catalog.ts`: "addVariant", `commerce.test.ts`: "hides inactive variants" |
| P5.16 | Product attributes | completed | `catalog.ts`: "attributes" |
| P5.17 | Product options | completed | `catalog.ts`: "options" |
| P5.18 | Product metadata | completed | `catalog.ts`: "metadata", `features.test.ts`: "keeps staff fields away from shoppers" |
| P5.19 | Product status: draft, active, archived | completed | `catalog.ts`: "archived", `features.test.ts`: "hide drafts and inactive collections" |
| P5.20 | Product availability | completed | `catalog.ts`: "available", `commerce.test.ts`: "searches, filters by tag, price and stock" |
| P5.21 | Featured products | completed | `catalog.ts`: "featured" |
| P5.22 | Related products | completed | `catalog.ts`: "relatedProducts", `next.test.ts`: "loads collections, related products and reviews" |
| P5.23 | Product search | completed | `catalog.ts`: "search_text", `features.test.ts`: "is found by its newest texts and numbers" |
| P5.24 | Product filtering | completed | `commerce.test.ts`: "searches, filters by tag, price and stock" |
| P5.25 | Sorting | completed | `catalog.ts`: "price_desc" |
| P5.26 | Pagination | completed | `types.ts`: "interface Page", `routes.ts`: "offset" |
| P5.27 | Product tags | completed | `catalog.ts`: "tags", `commerce.test.ts`: "searches, filters by tag" |
| P5.28 | SEO metadata | completed | `catalog.ts`: "seoTitle", `next.test.ts`: "builds metadata" |
| P5.29 | Product weight and dimensions | completed | `catalog.ts`: "weightGrams", `005_commerce.sql`: "length_mm" |
| P5.30 | Digital products support | completed | `storage.ts`: "storeFile", `features.test.ts`: "are private, limited, and need neither shipping nor stock", `customer.spec.ts`: "a file is sold without an address" |
| P5.31 | Size | completed | `demo-data.mjs`: "sizes", `customer.spec.ts`: "label.choice" |
| P5.32 | Color | completed | `catalog.ts`: "options". Options are free names and values |
| P5.33 | Material | completed | `catalog.ts`: "options". The same |
| P5.34 | Storage | completed | `catalog.ts`: "options". The same |
| P5.35 | Other custom attributes | completed | `catalog.ts`: "options", `stores.spec.ts`: "Tactile" |

### 6. Cart engine

24 of 24 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P6.1 | Add product to cart | completed | `cart.ts`: "addItem", `integration.test.ts`: "register, browse, cart" |
| P6.2 | Remove product | completed | `cart.ts`: "removeItems", `hooks.test.tsx`: "updates every component" |
| P6.3 | Update quantity | completed | `cart.ts`: "setQuantity", `stores.spec.ts`: "Quantity of" |
| P6.4 | Clear cart | completed | `cart.ts`: "removeItems", `storefront-routes.ts`: "/v1/carts/:id/items" |
| P6.5 | Retrieve cart | completed | `cart.ts`: "readCart" |
| P6.6 | Retrieve cart totals | completed | `cart.ts`: "quoteCart" |
| P6.7 | Multiple product support | completed | `cart.ts`: "cartLines" |
| P6.8 | Variant selection | completed | `cart.ts`: "variantId", `stores.spec.ts`: "Tactile" |
| P6.9 | Cart item validation | completed | `cart.ts`: "requireCart", `security.test.ts`: "lead nowhere in the shop" |
| P6.10 | Inventory availability validation | completed | `cart.ts`: "INSUFFICIENT_STOCK" |
| P6.11 | Price recalculation | completed | `commerce.test.ts`: "quotes exactly what checkout charges and refuses a stale total" |
| P6.12 | Automatic subtotal calculation | completed | `cart.ts`: "subtotal" |
| P6.13 | Discount calculation | completed | `cart.ts`: "quoteCart", `unit.test.ts`: "applies discount, then tax" |
| P6.14 | Tax calculation | completed | `cart.ts`: "quoteCart", `features.test.ts`: "taxes by region and class" |
| P6.15 | Shipping estimate integration | completed | `cart.ts`: "shippingRequest", `storefront-routes.ts`: "/v1/carts/:id/shipping" |
| P6.16 | Guest carts | completed | `cart.ts`: "createCart", `commerce.test.ts`: "adopts the guest cart when the customer has none" |
| P6.17 | Authenticated customer carts | completed | `commerce.test.ts`: "follows the customer to another device" |
| P6.18 | Cart persistence | completed | `cart.ts`: "expires_at", `commerce.test.ts`: "follows the customer to another device" |
| P6.19 | Cart expiration | completed | `commerce.test.ts`: "replaces an expired cart and marks old ones in cleanup" |
| P6.20 | Cart merging after login | completed | `cart.ts`: "mergeCart", `commerce.test.ts`: "merges the guest cart at login" |
| P6.21 | Cart recovery | completed | `cart.ts`: "abandonedCarts", `commerce.test.ts`: "lists abandoned carts of known customers only" |
| P6.22 | Cart item metadata | completed | `cart.ts`: "itemMetadata", `gift-cards.test.ts`: "emails each code" |
| P6.23 | Server-side price validation | completed | `integration.test.ts`: "ignores client-supplied prices" |
| P6.24 | Concurrency-safe cart updates | completed | `commerce.test.ts`: "concurrent logins on two devices leave one active cart", `hooks.test.tsx`: "applies quick clicks in order" |

### 7. Checkout engine

25 of 27 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P7.1 | Create checkout session | completed | `checkout.ts`: "createCheckout", `features.test.ts`: "creates one order from a double click" |
| P7.2 | Retrieve checkout session | completed | `checkout.ts`: "getCheckout" |
| P7.3 | Update checkout information | completed | `checkout.ts`: "updateCheckout", `features.test.ts`: "recalculates everything when address, method or coupon change" |
| P7.4 | Shipping address | completed | `checkout.ts`: "shippingAddress" |
| P7.5 | Billing address | completed | `checkout.ts`: "billingAddress" |
| P7.6 | Address validation | completed | `checkout.ts`: "export const address" |
| P7.7 | Customer information | completed | `checkout.ts`: "email" |
| P7.8 | Shipping method selection | completed | `checkout.ts`: "shippingMethodId", `features.test.ts`: "offers a method by region" |
| P7.9 | Tax calculation | completed | `features.test.ts`: "taxes by region and class, also on shipping" |
| P7.10 | Discount application | completed | `commerce.test.ts`: "quotes exactly what checkout charges" |
| P7.11 | Coupon validation | completed | `integration.test.ts`: "enforces a coupon usage limit under contention" |
| P7.12 | Payment method selection | completed | `storefront-routes.ts`: "paymentMethods", `payments.ts`: "offered" |
| P7.13 | Guest checkout | completed | `customer.spec.ts`: "a file is sold without an address, and downloaded by a guest" |
| P7.14 | Authenticated checkout | completed | `checkout.ts`: "customer_id", `customer.spec.ts`: "customer journey" |
| P7.15 | Checkout expiration | completed | `payments.ts`: "expireDue", `integration.test.ts`: "expiry releases stock and cancels the intent" |
| P7.16 | Checkout validation | completed | `checkout.ts`: "checkoutInput", `analytics-webhooks-plugins.test.ts`: "a crashing validator blocks checkout" |
| P7.17 | Stock validation | completed | `integration.test.ts`: "does not oversell when many buyers check out at once" |
| P7.18 | Final order summary | completed | `types.ts`: "interface Checkout" |
| P7.19 | Secure payment initialization | completed | `payments.ts`: "begin", `PAYMENT_SECURITY.md` |
| P7.20 | Checkout completion | completed | `orders.ts`: "placeOrder", `payments.test.ts`: "payment journey" |
| P7.21 | Pending | completed | `states.ts`: "checkoutTransitions" |
| P7.22 | Awaiting payment | completed | `states.ts`: "awaiting_payment" |
| P7.23 | Processing | not applicable | `states.ts`: "paymentTransitions". A payment that is being processed keeps the checkout in awaiting_payment |
| P7.24 | Completed | completed | `states.ts`: "completed" |
| P7.25 | Failed | not applicable | `states.ts`: "paymentTransitions". The payment fails, and the checkout stays open for another try |
| P7.26 | Expired | completed | `states.ts`: "expired" |
| P7.27 | Cancelled | completed | `states.ts`: "cancelled" |

### 8. Payment engine

23 of 27 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P8.1 | Stripe | external | `packages/commerce-stripe/src/index.ts`, `contract.test.ts`: "are valid for payments". Built and tested with stand-ins. A real payment needs an account |
| P8.2 | PayPal | missing | `docs/extend/plugins.md`: "Payment provider". No adapter. It was named as a future one. The interface is ready |
| P8.3 | Other international gateways | missing | `docs/extend/plugins.md`: "Payment provider". The same |
| P8.4 | Regional payment providers | external | `packages/commerce-jazzcash/src/index.ts`, `packages/commerce-easypaisa/src/index.ts`, `payments.ts`: "BankTransferProvider". The two gateways need a merchant account for a real payment. Bank transfer needs nothing |
| P8.5 | Payment intent creation | completed | `payments.ts`: "async start", `integration.test.ts`: "retrying payment creation reuses one intent" |
| P8.6 | Payment status retrieval | completed | `payments.ts`: "async sync", `storefront-routes.ts`: "/v1/checkouts/:id/sync" |
| P8.7 | Payment confirmation | completed | `payments.ts`: "placeOrder", `payments.test.ts`: "payment journey" |
| P8.8 | Payment failure handling | completed | `integration.test.ts`: "a failed payment can be retried", `customer.spec.ts`: "a declined payment can be repeated" |
| P8.9 | Payment cancellation | completed | `payments.ts`: "async close", `payments.test.ts`: "lets the customer switch to another method" |
| P8.10 | Refunds | completed | `payments.ts`: "refundOrder", `payments.test.ts`: "refunds" |
| P8.11 | Partial refunds | completed | `payments.test.ts`: "partial refunds add up to a full refund and one email each" |
| P8.12 | Full refunds | completed | `payments.test.ts`: "partial refunds add up to a full refund", `hardening.test.ts`: "refunds what is left, then restocks" |
| P8.13 | Payment history | completed | `payments.ts`: "getPayment", `payments.test.ts`: "keeps the whole history of a payment" |
| P8.14 | Transaction records | completed | `004_payment_ledger.sql`: "payment_events", `payments.ts`: "listPayments" |
| P8.15 | Webhook handling | completed | `payments.ts`: "async receive", `payments.test.ts`: "handles five identical webhooks at the same moment once" |
| P8.16 | Payment reconciliation | completed | `reconciliation.ts`, `payments.test.ts`: "finds every kind of difference, repairs the safe ones" |
| P8.17 | Idempotency keys | completed | `payments.ts`: "idempotencyKey", `payments.test.ts`: "needs an idempotency key that is not one of ours" |
| P8.18 | Payment error handling | completed | `payments.ts`: "refuse", `payments.test.ts`: "reports what Stripe says when it refuses" |
| P8.19 | Secure payment metadata | completed | `payments.ts`: "metadata", `packages/commerce-stripe/src/index.ts`: "metadata" |
| P8.20 | Never expose secret payment keys to the frontend | completed | `check-secrets.mjs`, `card.spec.ts`: "pk_test_stand_in" |
| P8.21 | Never trust frontend payment success callbacks | completed | `integration.test.ts`: "a signed event alone cannot mark an unpaid intent as paid", `card.spec.ts`: "redirect_status=succeeded" |
| P8.22 | Verify payment status on the backend | completed | `payments.ts`: "retrieveIntent" |
| P8.23 | Verify webhook signatures | completed | `payments.test.ts`: "refuses a missing, wrong or foreign signature and stores nothing" |
| P8.24 | Handle duplicate webhooks safely | completed | `payments.test.ts`: "handles five identical webhooks at the same moment once" |
| P8.25 | Use idempotent payment operations | completed | `payments.test.ts`: "continues after a crash between our row and the provider's payment, without a second charge" |
| P8.26 | Do not store raw card details | completed | `card.spec.ts`: "not.toContain(number)", `PAYMENT_SECURITY.md`: "Card data" |
| P8.27 | Ensure payment and order states remain consistent | completed | `integrity.ts`: "payments of an order add up to its total", `crash.test.ts`: "in the middle of the transaction that creates the order" |

### 9. Order management engine

26 of 27 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P9.1 | Create order | completed | `orders.ts`: "placeOrder" |
| P9.2 | Retrieve order | completed | `orders.ts`: "getOrder" |
| P9.3 | List customer orders | completed | `orders.ts`: "listOrders", `storefront-routes.ts`: "/v1/orders/mine" |
| P9.4 | List all store orders | completed | `admin-orders-routes.ts`: "/v1/admin/orders" |
| P9.5 | Order details | completed | `types.ts`: "interface OrderDetails" |
| P9.6 | Order items | completed | `types.ts`: "interface OrderItem" |
| P9.7 | Order number generation | completed | `commerce.test.ts`: "numbers orders per store without gaps under load" |
| P9.8 | Order status management | completed | `states.ts`: "orderTransitions", `unit.test.ts`: "blocks invalid transitions" |
| P9.9 | Payment status | completed | `payments.ts`: "updatePaymentStatus", `integrity.ts`: "payment status of orders follows the refunds" |
| P9.10 | Fulfillment status | completed | `states.ts`: "fulfillmentTransitions" |
| P9.11 | Shipping details | completed | `orders.ts`: "createShipment" |
| P9.12 | Tracking number | completed | `orders.ts`: "trackingNumber", `commerce.test.ts`: "follows the allowed steps" |
| P9.13 | Order cancellation | completed | `payments.ts`: "cancelOrder", `hardening.test.ts`: "refunds what is left, then restocks" |
| P9.14 | Refund management | completed | `payments.ts`: "refundOrder", `returns.ts`: "refundReturn" |
| P9.15 | Order notes | completed | `orders.ts`: "addNote", `features.test.ts`: "collects notes and history, and can be searched" |
| P9.16 | Order metadata | completed | `checkout.ts`: "metadata" |
| P9.17 | Invoice generation | completed | `invoice.ts`, `features.test.ts`: "lets a guest follow, print and return an order" |
| P9.18 | Order history | completed | `orders.ts`: "timeline", `features.test.ts`: "collects notes and history" |
| P9.19 | Customer order access | completed | `integration.test.ts`: "hides other customers' orders", `features.test.ts`: "lets a guest follow, print and return an order" |
| P9.20 | Admin order management | completed | `packages/server/admin/sales.js`, `admin.spec.ts`: "admin journey" |
| P9.21 | Pending | not applicable | `docs/storefront/orders.md`: "An order exists only when it has been paid". Before that it is a checkout |
| P9.22 | Confirmed | completed | `states.ts`: "confirmed" |
| P9.23 | Processing | completed | `states.ts`: "processing" |
| P9.24 | Shipped | completed | `states.ts`: "shipped" |
| P9.25 | Delivered | completed | `states.ts`: "delivered" |
| P9.26 | Cancelled | completed | `states.ts`: "cancelled" |
| P9.27 | Refunded | completed | `payments.ts`: "partially_refunded", `docs/storefront/orders.md`: "Three separate states" |

### 10. Inventory engine

14 of 14 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P10.1 | Stock quantity | completed | `inventory.ts`: "on_hand" |
| P10.2 | Stock updates | completed | `inventory.ts`: "adjustStock" |
| P10.3 | Stock reservations | completed | `inventory.ts`: "reserve", `crash.test.ts`: "while a checkout reserves stock" |
| P10.4 | Stock release | completed | `checkout.ts`: "releaseCheckout", `integration.test.ts`: "expiry releases stock and cancels the intent" |
| P10.5 | Low-stock alerts | completed | `inventory.ts`: "low_stock", `features.test.ts`: "warns once when stock gets low" |
| P10.6 | Out-of-stock handling | completed | `stores.spec.ts`: "Out of stock", `analytics-webhooks-plugins.test.ts`: "low stock" |
| P10.7 | Inventory history | completed | `inventory.ts`: "movements" |
| P10.8 | Multiple locations | completed | `inventory.ts`: "transferStock", `features.test.ts`: "sells from the first location, restocks where it came from" |
| P10.9 | Variant-level inventory | completed | `001_init.sql`: "variants" |
| P10.10 | Inventory adjustments | completed | `inventory.ts`: "adjustStock", `features.test.ts`: "cannot move or remove what customers have reserved" |
| P10.11 | Inventory transactions | completed | `001_init.sql`: "inventory_transactions" |
| P10.12 | Inventory reporting | completed | `reports.ts`: "inventory", `reports.test.ts`: "daysLeft" |
| P10.13 | Concurrent purchase protection | completed | `integration.test.ts`: "does not oversell when many buyers check out at once", `load-test.mjs`: "scarce" |
| P10.14 | Reservation expiration | completed | `payments.ts`: "expireDue", `integration.test.ts`: "expiry releases stock" |

### 11. Customer engine

18 of 22 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P11.1 | Customer registration | completed | `customers.ts`: "register", `customer.spec.ts`: "customer journey" |
| P11.2 | Login | completed | `customers.ts`: "login" |
| P11.3 | Logout | completed | `storefront-routes.ts`: "/v1/auth/logout" |
| P11.4 | Customer profile | completed | `customers.ts`: "publicCustomer" |
| P11.5 | Profile updates | completed | `customers.ts`: "updateProfile", `commerce.test.ts`: "changes the password and signs out other devices" |
| P11.6 | Password reset | completed | `recovery.ts`: "confirmReset", `customer.spec.ts`: "a forgotten password is replaced" |
| P11.7 | Email verification | completed | `recovery.ts`: "verifyEmail", `customer.spec.ts`: "Email confirmed" |
| P11.8 | Customer addresses | completed | `customers.ts`: "listAddresses" |
| P11.9 | Multiple saved addresses | completed | `commerce.test.ts`: "manages addresses with exactly one default" |
| P11.10 | Customer order history | completed | `orders.ts`: "customerId", `customer.spec.ts`: "Order #" |
| P11.11 | Customer cart association | completed | `cart.ts`: "customer_id", `commerce.test.ts`: "follows the customer to another device" |
| P11.12 | Account deletion | completed | `customers.ts`: "deleteAccount", `commerce.test.ts`: "deletes the account but keeps anonymous order totals" |
| P11.13 | Customer metadata | completed | `customers.ts`: "metadata" |
| P11.14 | Customer roles where applicable | not applicable | `customers.ts`: "tax_exempt". Customers have no roles. They can be tax exempt or blocked. Price groups do not exist |
| P11.15 | Secure session-based authentication | completed | `customers.ts`: "sessionCustomer", `email-admin.test.ts`: "signs out old sessions" |
| P11.16 | Appropriate token-based authentication where needed | completed | `staff.ts`: "staffSession", `db.ts`: "createApiKey" |
| P11.17 | Refresh token rotation if refresh tokens are used | not applicable | `SECURITY.md`: "Sessions". There are no refresh tokens |
| P11.18 | Password hashing | completed | `passwords.ts`: "scrypt", `security.test.ts`: "from older versions still work" |
| P11.19 | Secure cookie configuration | not applicable | `SECURITY.md`: "There are no cookies". There are no cookies |
| P11.20 | CSRF protection where applicable | not applicable | `SECURITY.md`: "There are no cookies". There are no cookies |
| P11.21 | Rate limiting | completed | `limits.ts`, `integration.test.ts`: "rate limits login", `security.test.ts`: "the password behind a stolen session is limited too" |
| P11.22 | Account recovery | completed | `recovery.ts`: "requestReset", `customer.spec.ts`: "a forgotten password is replaced" |

### 12. Discounts and marketing engine

17 of 17 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P12.1 | Coupon creation | completed | `admin-routes.ts`: "/v1/admin/coupons", `admin.spec.ts`: "admin journey" |
| P12.2 | Coupon deletion | completed | `admin-routes.ts`: "coupon.deleted" |
| P12.3 | Coupon activation | completed | `admin-routes.ts`: "active" |
| P12.4 | Coupon expiration | completed | `pricing.ts`: "expires", `unit.test.ts`: "rejects expired and below-minimum coupons" |
| P12.5 | Percentage discounts | completed | `pricing.ts`: "percent" |
| P12.6 | Fixed amount discounts | completed | `pricing.ts`: "fixed" |
| P12.7 | Product-specific discounts | completed | `pricing.ts`: "productIds", `features.test.ts`: "can be limited to products and stacked only when every one of them allows it" |
| P12.8 | Category-specific discounts | completed | `pricing.ts`: "category", `commerce.test.ts`: "discounts only matching lines" |
| P12.9 | Minimum purchase requirements | completed | `pricing.ts`: "minSubtotal", `unit.test.ts`: "rejects expired and below-minimum coupons" |
| P12.10 | Maximum discount limits | completed | `pricing.ts`: "maxDiscount", `unit.test.ts`: "never discounts below zero and honours caps" |
| P12.11 | Usage limits | completed | `integration.test.ts`: "enforces a coupon usage limit under contention" |
| P12.12 | Per-customer usage limits | completed | `commerce.test.ts`: "enforces per-customer limits and expiry through the API" |
| P12.13 | Free shipping coupons | completed | `pricing.ts`: "free_shipping" |
| P12.14 | Automatic promotions | completed | `commerce.test.ts`: "applies automatic promotions without a code" |
| P12.15 | Sale pricing | completed | `catalog.ts`: "compareAtPrice", `docs/admin/discounts.md`: "compareAtPrice" |
| P12.16 | Gift cards | completed | `gift-cards.ts`, `GIFT_CARDS.md`, `gift-cards.spec.ts`: "gift card journey" |
| P12.17 | Discount stacking rules | completed | `pricing.ts`: "combinable", `commerce.test.ts`: "applies the single best promotion, and combines only those that allow it" |

### 13. Shipping engine

13 of 13 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P13.1 | Shipping zones | completed | `admin-settings-routes.ts`: "/v1/admin/shipping-zones", `features.test.ts`: "offers a method by region" |
| P13.2 | Shipping methods | completed | `admin-settings-routes.ts`: "/v1/admin/shipping-methods" |
| P13.3 | Flat-rate shipping | completed | `shipping.ts`: "price" |
| P13.4 | Free shipping | completed | `shipping.ts`: "free", `unit.test.ts`: "gives free shipping over the threshold" |
| P13.5 | Weight-based shipping | completed | `shipping.ts`: "weightGrams", `stores.spec.ts`: "for 600 g" |
| P13.6 | Price-based shipping | completed | `docs/admin/shipping.md`: "freeOver". As free shipping from an amount. Prices that depend on the order value in steps need a plugin |
| P13.7 | Country-based shipping | completed | `shipping.ts`: "countries" |
| P13.8 | Region-based shipping | completed | `features.test.ts`: "offers a method by region, and the rest of the world only where nothing else matches" |
| P13.9 | Shipping estimates | completed | `storefront-routes.ts`: "/v1/shipping", `docs/storefront/cart.md`: "shippingOptions" |
| P13.10 | Shipment creation | completed | `orders.ts`: "createShipment" |
| P13.11 | Tracking information | completed | `orders.ts`: "tracking_url", `customer.spec.ts`: "TCS-778" |
| P13.12 | Fulfillment updates | completed | `orders.ts`: "updateShipment", `commerce.test.ts`: "follows the allowed steps" |
| P13.13 | Shipping provider adapters | completed | `shipping.ts`: "interface ShippingProvider", `analytics-webhooks-plugins.test.ts`: "offers plugin shipping rates" |

### 14. Tax engine

9 of 9 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P14.1 | Tax configurations | completed | `admin-settings-routes.ts`: "/v1/admin/tax-rates" |
| P14.2 | Country-based taxes | completed | `tax.ts`: "country" |
| P14.3 | Region-based taxes | completed | `tax.ts`: "region", `features.test.ts`: "taxes by region and class" |
| P14.4 | Product-specific tax settings | completed | `catalog.ts`: "taxClass", `features.test.ts`: "taxes by region and class" |
| P14.5 | Tax-inclusive pricing | completed | `unit.test.ts`: "extracts tax from inclusive prices" |
| P14.6 | Tax-exclusive pricing | completed | `unit.test.ts`: "applies discount, then tax on the discounted goods" |
| P14.7 | Tax exemptions where applicable | completed | `customers.ts`: "tax_exempt", `features.test.ts`: "not at all for exempt customers" |
| P14.8 | Tax calculation records | completed | `005_commerce.sql`: "tax_lines" |
| P14.9 | Tax breakdown in checkout and orders | completed | `types.ts`: "interface TaxLine", `reports.test.ts`: "GST" |

### 15. Notification engine

11 of 12 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P15.1 | Account verification | completed | `email.ts`: "verify_email", `email-admin.test.ts`: "verifies, resets once" |
| P15.2 | Password reset | completed | `email.ts`: "password_reset", `email-admin.test.ts`: "verifies, resets once" |
| P15.3 | Order confirmation | completed | `email.ts`: "order_confirmed", `providers.test.ts`: "carries an order confirmation from the database to the mail server" |
| P15.4 | Payment confirmation | completed | `email.ts`: "We received your payment". In the same email as the order |
| P15.5 | Payment failure | completed | `email.ts`: "payment_failed" |
| P15.6 | Shipping confirmation | completed | `email.ts`: "order_shipped", `customer.spec.ts`: "has shipped" |
| P15.7 | Delivery updates | completed | `email.ts`: "order_delivered" |
| P15.8 | Refund confirmation | completed | `email.ts`: "refund", `payments.test.ts`: "one email each" |
| P15.9 | Order cancellation | completed | `email.ts`: "order_cancelled" |
| P15.10 | Low inventory alerts | completed | `email.ts`: "low_stock", `features.test.ts`: "warns once when stock gets low" |
| P15.11 | SMTP | completed | `packages/commerce-smtp/src/index.ts`, `providers.test.ts`: "signs in over an encrypted connection" |
| P15.12 | Resend or another suitable provider | external | `email.ts`: "resendEmail", `reports.test.ts`: "sends what Resend documents". A real email needs an API key |

### 16. Webhook engine

11 of 11 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P16.1 | Webhook registration | completed | `admin-settings-routes.ts`: "webhook.created" |
| P16.2 | Webhook endpoint management | completed | `events.ts`: "updateEndpoint", `packages/server/admin/system.js`: "Webhooks" |
| P16.3 | Event subscriptions | completed | `events.ts`: "EVENT_TYPES" |
| P16.4 | Webhook delivery | completed | `analytics-webhooks-plugins.test.ts`: "delivers signed order events after commit" |
| P16.5 | Signature verification | completed | `packages/commerce/src/webhooks.ts`: "verifyWebhook", `analytics-webhooks-plugins.test.ts`: "verifies signatures strictly" |
| P16.6 | Retry policies | completed | `events.ts`: "backoffSeconds", `analytics-webhooks-plugins.test.ts`: "retries with backoff" |
| P16.7 | Delivery history | completed | `events.ts`: "listDeliveries" |
| P16.8 | Failed delivery tracking | completed | `features.test.ts`: "are turned off after ten lost deliveries in a row, and the store is told" |
| P16.9 | Webhook replay | completed | `events.ts`: "replayDelivery", `analytics-webhooks-plugins.test.ts`: "can be replayed" |
| P16.10 | Idempotency | completed | `events.ts`: "dedupe_key", `analytics-webhooks-plugins.test.ts`: "never sends the same delivery from two workers" |
| P16.11 | Event versioning | completed | `events.ts`: "EVENT_VERSION" |

### 17. Analytics engine

13 of 13 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P17.1 | Total sales | completed | `analytics.ts`: "gross", `reports.test.ts`: "adds up to what really happened" |
| P17.2 | Total orders | completed | `analytics.ts`: "orders" |
| P17.3 | Revenue over time | completed | `analytics.ts`: "series" |
| P17.4 | Average order value | completed | `analytics.ts`: "averageOrderValue" |
| P17.5 | Best-selling products | completed | `analytics.ts`: "bestSellers" |
| P17.6 | Product performance | completed | `reports.ts`: "product-sales", `reports.test.ts`: "show the sales of one product or category by day" |
| P17.7 | Customer statistics | completed | `analytics.ts`: "buyers", `reports.ts`: "customers" |
| P17.8 | Conversion-related metrics where measurable | completed | `analytics.ts`: "conversion", `docs/admin/analytics.md`: "What happens before a checkout is not measured" |
| P17.9 | Refund statistics | completed | `analytics.ts`: "refunds" |
| P17.10 | Inventory statistics | completed | `reports.ts`: "daysLeft", `reports.test.ts`: "daysLeft" |
| P17.11 | Sales filtering by date | completed | `analytics.ts`: "dateRange", `analytics-webhooks-plugins.test.ts`: "with inclusive ends" |
| P17.12 | Sales filtering by product | completed | `reports.test.ts`: "show the sales of one product or category by day" |
| P17.13 | Sales filtering by category | completed | `reports.test.ts`: "show the sales of one product or category by day" |

### 18. Admin dashboard

41 of 41 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P18.1 | Revenue overview | completed | `packages/server/admin/app.js`, `admin.spec.ts`: "Overview" |
| P18.2 | Orders overview | completed | `packages/server/admin/sales.js` |
| P18.3 | Product overview | completed | `packages/server/admin/app.js` |
| P18.4 | Customer overview | completed | `packages/server/admin/sales.js` |
| P18.5 | Sales charts | completed | `packages/server/admin/ui.js`: "chart" |
| P18.6 | Recent orders | completed | `packages/server/admin/sales.js` |
| P18.7 | Low inventory alerts | completed | `packages/server/admin/app.js`, `analytics.ts`: "lowStock" |
| P18.8 | Product listing | completed | `packages/server/admin/catalog.js` |
| P18.9 | Create product | completed | `packages/server/admin/catalog.js`, `admin.spec.ts`: "admin journey" |
| P18.10 | Edit product | completed | `packages/server/admin/catalog.js`, `stores.spec.ts`: "Save product" |
| P18.11 | Delete product | completed | `packages/server/admin/catalog.js` |
| P18.12 | Variant management | completed | `packages/server/admin/catalog.js` |
| P18.13 | Image management | completed | `packages/server/admin/catalog.js` |
| P18.14 | Category management | completed | `packages/server/admin/catalog.js`: "Collections". Categories are names on products, collections have their own page |
| P18.15 | Inventory management | completed | `packages/server/admin/catalog.js`, `customer.spec.ts`: "Change stock" |
| P18.16 | Order listing | completed | `packages/server/admin/sales.js` |
| P18.17 | Order details | completed | `packages/server/admin/sales.js`, `customer.spec.ts`: "customer journey" |
| P18.18 | Update order status | completed | `packages/server/admin/sales.js`: "Mark shipped" |
| P18.19 | Refund management | completed | `packages/server/admin/sales.js`, `customer.spec.ts`: "partially refunded" |
| P18.20 | Shipment management | completed | `packages/server/admin/sales.js`: "delivered" |
| P18.21 | Customer details | completed | `packages/server/admin/sales.js` |
| P18.22 | Customer listing | completed | `packages/server/admin/sales.js`: "Customers" |
| P18.23 | Customer profiles | completed | `packages/server/admin/sales.js` |
| P18.24 | Customer order history | completed | `packages/server/admin/sales.js`: "recentOrders" |
| P18.25 | Customer information | completed | `packages/server/admin/sales.js` |
| P18.26 | Create coupons | completed | `packages/server/admin/catalog.js`: "Discounts", `admin.spec.ts`: "admin journey" |
| P18.27 | Configure promotions | completed | `packages/server/admin/catalog.js` |
| P18.28 | Manage expiration | completed | `packages/server/admin/catalog.js` |
| P18.29 | Configure discount rules | completed | `packages/server/admin/catalog.js` |
| P18.30 | Store settings | completed | `packages/server/admin/system.js`: "Settings saved" |
| P18.31 | Currency | completed | `packages/server/src/cli.ts`: "create-store". Fixed when the store is created, because old orders would change their meaning |
| P18.32 | Payment settings | completed | `packages/server/admin/system.js`: "bankTransfer". Bank details in the dashboard, keys of providers only in the environment |
| P18.33 | Shipping settings | completed | `packages/server/admin/system.js` |
| P18.34 | Tax settings | completed | `packages/server/admin/system.js` |
| P18.35 | Notification settings | completed | `packages/server/admin/system.js`: "Messages to you" |
| P18.36 | API credentials | completed | `packages/server/admin/system.js`: "API keys" |
| P18.37 | Webhook configuration | completed | `packages/server/admin/system.js`: "Webhooks" |
| P18.38 | Sales charts | completed | `packages/server/admin/ui.js`: "chart" |
| P18.39 | Revenue reports | completed | `packages/server/admin/money.js`: "Reports", `admin.spec.ts`: "admin journey" |
| P18.40 | Order reports | completed | `packages/server/admin/money.js`: "Reports" |
| P18.41 | Product reports | completed | `packages/server/admin/money.js`: "Reports" |

### 19. Framework integrations

8 of 8 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P19.1 | App Router | completed | `examples/nextjs-store/app/layout.tsx` |
| P19.2 | Server Components | completed | `packages/commerce-next/src/server.ts`, `examples/nextjs-store/app/shop/page.tsx` |
| P19.3 | Client Components | completed | `packages/commerce-next/src/client.tsx` |
| P19.4 | Server-side data fetching | completed | `packages/commerce-next/src/server.ts`: "getProducts" |
| P19.5 | Secure server-side API access | completed | `packages/commerce-next/src/server.ts`: "getAdmin", `check-boundaries.mjs` |
| P19.6 | Route handlers where appropriate | completed | `packages/commerce-next/src/webhooks.ts`, `examples/nextjs-store/app/api/commerce/route.ts` |
| P19.7 | Environment-based configuration | completed | `next.test.ts`: "prefers the private API address and names the variable that is missing" |
| P19.8 | Caching and revalidation strategies | completed | `next.test.ts`: "caches with tags, and can opt out", "refreshes the catalogue for signed product events only" |

### 20. Developer experience

16 of 16 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P20.1 | Excellent TypeScript types | completed | `types.ts`, `check-docs.mjs`: "type-check" |
| P20.2 | Autocomplete-friendly APIs | completed | `packages/commerce/src/index.ts` |
| P20.3 | Consistent errors | completed | `http.ts`: "class CommerceError" |
| P20.4 | Meaningful error codes | completed | `errors.ts`, `docs/storefront/errors.md` |
| P20.5 | Clear documentation | completed | `README.md`: "Documentation" |
| P20.6 | Practical examples | completed | `check-docs.mjs`: "type-check", `examples/quickstart.mjs` |
| P20.7 | Configuration validation | completed | `xevnox.config.mjs`: "Also set", `cli.test.ts`: "is set up step by step, and every step says what is wrong" |
| P20.8 | Environment templates | completed | `.env.example`, `cli.test.ts`: "gets a private .env that is never overwritten" |
| P20.9 | Simple initialization | completed | `docs/guide/quick-start.md` |
| P20.10 | Easy local development | completed | `ENVIRONMENT_SETUP.md`, `docker-compose.dev.yml` |
| P20.11 | Database migration commands | completed | `packages/server/src/cli.ts`: "migrate" |
| P20.12 | Seed commands | completed | `packages/server/src/cli.ts`: "seed" |
| P20.13 | Development mode | completed | `packages/server/src/cli.ts`: "async dev", `cli.test.ts`: "prints emails on a developer's machine" |
| P20.14 | Mock payment provider | completed | `providers.ts`: "class MockProvider" |
| P20.15 | Debug logging | completed | `app.ts`: "redact", `DEPLOYMENT.md`: "Logs" |
| P20.16 | Health-check endpoints | completed | `app.ts`: "/health/ready", `features.test.ts`: "reports health and metrics without giving anything away" |

### 21. Plugin and extension architecture

9 of 9 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P21.1 | Payment gateways | completed | `plugins.ts`: "addPaymentProvider" |
| P21.2 | Shipping providers | completed | `plugins.ts`: "addShippingProvider" |
| P21.3 | Tax providers | completed | `plugins.ts`: "setTaxProvider", `features.test.ts`: "can calculate tax and search" |
| P21.4 | Email providers | completed | `plugins.ts`: "setEmailProvider" |
| P21.5 | Search providers | completed | `plugins.ts`: "setSearchProvider", `features.test.ts`: "can calculate tax and search" |
| P21.6 | Analytics providers | completed | `docs/extend/plugins.md`: "events:read". As event handlers |
| P21.7 | Custom product fields | completed | `catalog.ts`: "metadata", "attributes". As metadata and attributes of a product |
| P21.8 | Custom checkout validation | completed | `plugins.ts`: "addCheckoutValidator", `analytics-webhooks-plugins.test.ts`: "a crashing validator blocks checkout" |
| P21.9 | Custom business rules | completed | `plugins.ts`: "addCheckoutValidator" |

### 22. Database architecture

40 of 40 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P22.1 | Stores | completed | `001_init.sql`: "stores" |
| P22.2 | Users | completed | `002_email_and_admin.sql`: "admin_users" |
| P22.3 | Roles | completed | `005_commerce.sql`: "staff_roles" |
| P22.4 | Customers | completed | `001_init.sql`: "customers" |
| P22.5 | Sessions | completed | `001_init.sql`: "sessions" |
| P22.6 | Products | completed | `001_init.sql`: "products" |
| P22.7 | Product variants | completed | `001_init.sql`: "variants" |
| P22.8 | Categories | completed | `001_init.sql`: "category". A name on the product |
| P22.9 | Collections | completed | `005_commerce.sql`: "collections" |
| P22.10 | Product images | completed | `001_init.sql`: "images". A list on the product |
| P22.11 | Product attributes | completed | `003_phase3.sql`: "attributes". A list on the product |
| P22.12 | Carts | completed | `001_init.sql`: "carts" |
| P22.13 | Cart items | completed | `001_init.sql`: "cart_items" |
| P22.14 | Checkout sessions | completed | `001_init.sql`: "checkouts" |
| P22.15 | Orders | completed | `001_init.sql`: "orders" |
| P22.16 | Order items | completed | `001_init.sql`: "order_items" |
| P22.17 | Payments | completed | `004_payment_ledger.sql`: "payments" |
| P22.18 | Refunds | completed | `001_init.sql`: "refunds" |
| P22.19 | Inventory | completed | `005_commerce.sql`: "stock_levels" |
| P22.20 | Inventory reservations | completed | `001_init.sql`: "reserved". A number on the variant, and the lines of the open checkout |
| P22.21 | Inventory transactions | completed | `001_init.sql`: "inventory_transactions" |
| P22.22 | Shipping zones | completed | `005_commerce.sql`: "shipping_zones" |
| P22.23 | Shipping methods | completed | `001_init.sql`: "shipping_methods" |
| P22.24 | Shipments | completed | `003_phase3.sql`: "shipments" |
| P22.25 | Coupons | completed | `001_init.sql`: "coupons" |
| P22.26 | Discounts | completed | `003_phase3.sql`: "automatic" |
| P22.27 | Gift cards | completed | `004_payment_ledger.sql`: "gift_card_entries" |
| P22.28 | Addresses | completed | `003_phase3.sql`: "addresses" |
| P22.29 | Notifications | completed | `002_email_and_admin.sql`: "emails" |
| P22.30 | Webhook endpoints | completed | `003_phase3.sql`: "webhook_endpoints" |
| P22.31 | Webhook deliveries | completed | `003_phase3.sql`: "webhook_deliveries" |
| P22.32 | Audit logs | completed | `001_init.sql`: "audit_logs", `004_payment_ledger.sql`: "append_only" |
| P22.33 | Appropriate foreign keys | completed | `DATABASE.md`: "66 foreign keys" |
| P22.34 | Database indexes | completed | `006_speed.sql`: "CREATE INDEX" |
| P22.35 | Unique constraints | completed | `DATABASE.md`: "43 unique constraints" |
| P22.36 | Transactions | completed | `db.ts`: "export async function tx" |
| P22.37 | Consistent timestamps | completed | `001_init.sql`: "timestamptz" |
| P22.38 | Appropriate decimal handling for monetary values | completed | `001_init.sql`: "minor units". Whole numbers of the smallest unit, which have no rounding errors |
| P22.39 | Store isolation | completed | `001_init.sql`: "composite foreign keys", `security.test.ts`: "lead nowhere on any admin route, and change nothing in the other store" |
| P22.40 | Migration management | completed | `db.ts`: "export async function migrate", `upgrade.test.ts`: "applies all migrations once and keeps every amount, unit and account" |

### 23. Security requirements

23 of 24 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P23.1 | Authentication and authorization | completed | `staff.ts`, `customers.ts`: "sessionCustomer" |
| P23.2 | Role-based access control | completed | `hardening.test.ts`: "enforces roles on the server", `features.test.ts`: "lets a store build its own roles" |
| P23.3 | Store-level access isolation | completed | `security.test.ts`: "lead nowhere on any admin route, and change nothing in the other store" |
| P23.4 | Input validation | completed | `storefront-routes.ts`: "strict()", `security.test.ts`: "with characters that no database can store are refused" |
| P23.5 | Output validation where appropriate | completed | `features.test.ts`: "keeps staff fields away from shoppers", `customers.ts`: "publicCustomer" |
| P23.6 | SQL injection protection | completed | `SECURITY.md`: "Values are always parameters" |
| P23.7 | XSS protection | completed | `packages/server/admin/ui.js`: "el(", `SECURITY.md`: "XSS" |
| P23.8 | CSRF protection where applicable | not applicable | `SECURITY.md`: "There are no cookies". There are no cookies |
| P23.9 | Rate limiting | completed | `app.ts`: "rateLimit", `security.test.ts`: "stays slow when the general limit is raised" |
| P23.10 | Secure headers | completed | `app.ts`: "helmet", `examples/nextjs-store/next.config.ts`: "Content-Security-Policy" |
| P23.11 | CORS configuration | completed | `app.ts`: "corsOrigins" |
| P23.12 | Password hashing | completed | `passwords.ts`, `security.test.ts`: "are stored in the stronger form after the next login" |
| P23.13 | Secret management | completed | `.env.example`, `check-secrets.mjs` |
| P23.14 | API key management | completed | `hardening.test.ts`: "rotates API keys without downtime", `security.test.ts`: "managing keys does not lead to the rights of a server key" |
| P23.15 | Audit logging | completed | `db.ts`: "export async function audit" |
| P23.16 | Webhook signature verification | completed | `payments.test.ts`: "refuses a missing, wrong or foreign signature and stores nothing" |
| P23.17 | Idempotency | completed | `payments.test.ts`: "treats the same request sent many times as one refund", `features.test.ts`: "creates one order from a double click" |
| P23.18 | Payment verification | completed | `payments.test.ts`: "does not trust the provider's answer either" |
| P23.19 | Request size limits | completed | `app.ts`: "bodyLimit", `security.test.ts`: "are checked before a large upload is read" |
| P23.20 | Secure error responses | completed | `features.test.ts`: "gives an id instead of details when something breaks" |
| P23.21 | Dependency security checks | completed | `ci.yml`: "pnpm audit" |
| P23.22 | Public API keys | completed | `db.ts`: "createApiKey", `integration.test.ts`: "rejects bad keys and public keys on admin routes" |
| P23.23 | Secret API keys | completed | `staff.ts`: "secret_key" |
| P23.24 | Admin credentials | completed | `staff.ts`: "adminLogin", `email-admin.test.ts`: "scopes the session to its store and ends on logout" |

### 24. Performance and reliability

18 of 20 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P24.1 | Database query optimization | completed | `TESTING.md`: "What the load test improved" |
| P24.2 | Appropriate indexes | completed | `006_speed.sql` |
| P24.3 | Pagination | completed | `routes.ts`: "limit" |
| P24.4 | Caching | completed | `packages/commerce-next/src/server.ts`: "revalidate", `app.ts`: "max-age=31536000" |
| P24.5 | Redis integration where useful | not applicable | `ARCHITECTURE.md`: "No Redis". Nothing needs it |
| P24.6 | Background job architecture | completed | `worker.ts`: "createWorker" |
| P24.7 | Retry policies | completed | `email.ts`: "MAX_EMAIL_ATTEMPTS", `events.ts`: "backoffSeconds" |
| P24.8 | Timeouts | completed | `db.ts`: "statement_timeout", `http.ts`: "AbortSignal.timeout" |
| P24.9 | Request validation | completed | `storefront-routes.ts`: "strict()" |
| P24.10 | Efficient product retrieval | completed | `catalog.ts`: "productsById", `TESTING.md`: "Product list" |
| P24.11 | Efficient analytics aggregation | completed | `analytics.ts`, `TESTING.md`: "Dashboard, 30 days" |
| P24.12 | Database connection pooling | completed | `db.ts`: "createPool", `TESTING.md`: "How many database connections" |
| P24.13 | Graceful shutdown | completed | `packages/server/src/cli.ts`: "shutdown", `crash.test.ts`: "finishes the request it is working on and leaves with code 0" |
| P24.14 | Health checks | completed | `app.ts`: "/health/live" |
| P24.15 | Structured logging | completed | `app.ts`: "logger" |
| P24.16 | Error monitoring integration points | completed | `app.ts`: "onError", `metrics.ts` |
| P24.17 | Emails | completed | `worker.ts`: "emails", `hardening.test.ts`: "holds no transaction open while a slow provider sends" |
| P24.18 | Webhook delivery | completed | `worker.ts`: "webhooks" |
| P24.19 | Certain analytics jobs | not applicable | `admin-orders-routes.ts`: "snapshot". The queries are fast enough to run when asked |
| P24.20 | Long-running integrations | completed | `worker.ts`: "reconciliation" |

### 25. Cloud and self-hosted deployment

16 of 19 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P25.1 | Dockerfile | completed | `Dockerfile`, `docker-smoke.mjs` |
| P25.2 | Docker Compose | completed | `docker-compose.yml`, `docker-compose.dev.yml` |
| P25.3 | PostgreSQL configuration | completed | `docker-compose.yml`: "postgres:16" |
| P25.4 | Redis configuration | not applicable | `ARCHITECTURE.md`: "No Redis". There is no Redis |
| P25.5 | Environment variables | completed | `.env.example`, `ENVIRONMENT_SETUP.md`: "Settings" |
| P25.6 | Database migrations | completed | `docker-compose.yml`: "migrate" |
| P25.7 | Seed scripts | completed | `packages/server/src/cli.ts`: "seed" |
| P25.8 | Production build | completed | `Dockerfile`: "deploy --prod" |
| P25.9 | Deployment instructions | completed | `DEPLOYMENT.md`, `DOCKER.md` |
| P25.10 | Multi-tenancy | completed | `001_init.sql`: "store_id", `integration.test.ts`: "isolates stores" |
| P25.11 | Store provisioning | completed | `packages/server/src/cli.ts`: "create-store", `db.ts`: "createStore" |
| P25.12 | Isolated store data | completed | `security.test.ts`: "lead nowhere on any admin route, and change nothing in the other store" |
| P25.13 | API key management | completed | `admin-settings-routes.ts`: "/v1/admin/api-keys" |
| P25.14 | Usage tracking | completed | `005_commerce.sql`: "store_usage", `features.test.ts`: "counts the use of the API per store" |
| P25.15 | Subscription plans | missing | Not built. The prompt says to consider it for a later cloud service |
| P25.16 | Rate limits | completed | `app.ts`: "rateLimitMax" |
| P25.17 | Billing integration points | partial | `admin-settings-routes.ts`: "/v1/admin/usage". Requests per store and day are counted. There are no plans or invoices |
| P25.18 | Store suspension and activation | completed | `packages/server/src/cli.ts`: "suspend-store", `features.test.ts`: "stops a suspended store's shop but not its staff" |
| P25.19 | Cloud configuration | completed | `DEPLOYMENT.md`: "More than one server", `packages/server/src/cli.ts`: "WORKER" |

### 26. Documentation website

28 of 28 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P26.1 | Introduction | completed | `docs/guide/introduction.md` |
| P26.2 | Installation | completed | `ENVIRONMENT_SETUP.md` |
| P26.3 | Quick start | completed | `docs/guide/quick-start.md` |
| P26.4 | Architecture overview | completed | `ARCHITECTURE.md` |
| P26.5 | Configuration | completed | `ENVIRONMENT_SETUP.md`: "Settings" |
| P26.6 | Authentication | completed | `docs/storefront/customers.md` |
| P26.7 | Product management | completed | `docs/storefront/products.md`, `docs/admin/sdk.md`: "Products" |
| P26.8 | Cart operations | completed | `docs/storefront/cart.md` |
| P26.9 | Checkout | completed | `docs/storefront/checkout.md` |
| P26.10 | Payments | completed | `PAYMENTS.md` |
| P26.11 | Orders | completed | `docs/storefront/orders.md` |
| P26.12 | Customers | completed | `docs/storefront/customers.md` |
| P26.13 | Inventory | completed | `docs/admin/inventory.md` |
| P26.14 | Shipping | completed | `docs/admin/shipping.md` |
| P26.15 | Taxes | completed | `docs/admin/taxes.md` |
| P26.16 | Discounts | completed | `docs/admin/discounts.md` |
| P26.17 | Webhooks | completed | `WEBHOOKS.md` |
| P26.18 | Notifications | completed | `docs/admin/emails.md` |
| P26.19 | Admin dashboard | completed | `docs/admin/dashboard.md` |
| P26.20 | React integration | completed | `docs/integrations/react.md` |
| P26.21 | Next.js integration | completed | `docs/integrations/nextjs.md` |
| P26.22 | Vanilla JavaScript integration | completed | `docs/integrations/vanilla.md` |
| P26.23 | Plugin development | completed | `docs/extend/plugins.md` |
| P26.24 | Database setup | completed | `DATABASE.md` |
| P26.25 | Deployment | completed | `DEPLOYMENT.md` |
| P26.26 | Troubleshooting | completed | `TROUBLESHOOTING.md` |
| P26.27 | API reference | completed | `API_DOCUMENTATION.md` |
| P26.28 | Security guidelines | completed | `SECURITY.md` |

### 27. Example storefronts

8 of 8 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P27.1 | Homepage | completed | `examples/nextjs-store/app/page.tsx` |
| P27.2 | Product listing | completed | `examples/nextjs-store/app/shop/page.tsx` |
| P27.3 | Product details | completed | `examples/nextjs-store/app/shop/[slug]/page.tsx` |
| P27.4 | Product variants | completed | `buy-box.tsx` |
| P27.5 | Cart | completed | `examples/nextjs-store/components/cart.tsx` |
| P27.6 | Checkout | completed | `examples/nextjs-store/components/checkout.tsx` |
| P27.7 | Customer account | completed | `examples/nextjs-store/components/account.tsx` |
| P27.8 | Order history | completed | `examples/nextjs-store/app/account/orders/[id]/page.tsx` |

### 28. Testing requirements

43 of 43 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P28.1 | Pricing calculations | completed | `unit.test.ts`: "pricing" |
| P28.2 | Discount calculations | completed | `unit.test.ts`: "never discounts below zero and honours caps" |
| P28.3 | Tax calculations | completed | `unit.test.ts`: "extracts tax from inclusive prices" |
| P28.4 | Cart logic | completed | `commerce.test.ts`: "cart" |
| P28.5 | Inventory logic | completed | `integration.test.ts`: "does not oversell" |
| P28.6 | Order state transitions | completed | `unit.test.ts`: "blocks invalid transitions" |
| P28.7 | Payment state transitions | completed | `unit.test.ts`: "blocks invalid transitions", `hardening.test.ts`: "maps every Stripe status" |
| P28.8 | Validation | completed | `security.test.ts`: "cannot smuggle in a prototype", `gift-cards.test.ts`: "checks amounts and dates" |
| P28.9 | Permission checks | completed | `hardening.test.ts`: "gives every role exactly the routes its permissions allow" |
| P28.10 | API endpoints | completed | `integration.test.ts`: "register, browse, cart, coupon, pay, order, fulfil, refund" |
| P28.11 | Database operations | completed | `upgrade.test.ts`: "applies all migrations once" |
| P28.12 | Authentication | completed | `email-admin.test.ts`: "verifies, resets once", `integration.test.ts`: "rate limits login" |
| P28.13 | Cart persistence | completed | `commerce.test.ts`: "follows the customer to another device" |
| P28.14 | Checkout | completed | `features.test.ts`: "starting a checkout" |
| P28.15 | Payment adapters | completed | `contract.test.ts`: "are checked for real", `providers.test.ts`: "JazzCash" |
| P28.16 | Webhooks | completed | `payments.test.ts`: "incoming webhooks" |
| P28.17 | Order creation | completed | `payments.test.ts`: "payment journey" |
| P28.18 | Inventory reservations | completed | `integration.test.ts`: "expiry releases stock" |
| P28.19 | Refunds | completed | `payments.test.ts`: "refunds" |
| P28.20 | Open storefront | completed | `customer.spec.ts`: "page.goto(TAANA)" |
| P28.21 | Browse products | completed | `customer.spec.ts`: "browse and fill the bag as a guest" |
| P28.22 | Open product details | completed | `customer.spec.ts`: "Ajrak kurta" |
| P28.23 | Select a variant | completed | `customer.spec.ts`: "label.choice" |
| P28.24 | Add product to cart | completed | `customer.spec.ts`: "Add to bag" |
| P28.25 | Update quantity | completed | `customer.spec.ts`: "One more Ajrak kurta" |
| P28.26 | Apply coupon | completed | `customer.spec.ts`: "pehla10" |
| P28.27 | Start checkout | completed | `customer.spec.ts`: "Go to checkout" |
| P28.28 | Enter address | completed | `customer.spec.ts`: "lahore" |
| P28.29 | Select shipping | completed | `stores.spec.ts`: "Next day" |
| P28.30 | Complete mock payment | completed | `customer.spec.ts`: "Approve payment" |
| P28.31 | Verify order creation | completed | `customer.spec.ts`: "is confirmed" |
| P28.32 | Verify inventory update | completed | `customer.spec.ts`: "before - 2" |
| P28.33 | Open customer orders | completed | `customer.spec.ts`: "Account" |
| P28.34 | Verify order details | completed | `customer.spec.ts`: "2 x Ajrak kurta" |
| P28.35 | Unauthorized access | completed | `hardening.test.ts`: "protects every admin route" |
| P28.36 | Cross-store access attempts | completed | `integration.test.ts`: "isolates stores", `security.test.ts`: "ids of somebody else" |
| P28.37 | Invalid API keys | completed | `integration.test.ts`: "rejects bad keys and public keys on admin routes" |
| P28.38 | Invalid webhook signatures | completed | `integration.test.ts`: "rejects a forged signature" |
| P28.39 | Price manipulation | completed | `integration.test.ts`: "ignores client-supplied prices" |
| P28.40 | Duplicate payment callbacks | completed | `payments.test.ts`: "creates one order when different messages" |
| P28.41 | Duplicate webhook events | completed | `payments.test.ts`: "handles five identical webhooks" |
| P28.42 | Inventory race conditions | completed | `integration.test.ts`: "does not oversell when many buyers check out at once" |
| P28.43 | Rate limits | completed | `integration.test.ts`: "rate limits login", `security.test.ts`: "stays slow when the general limit is raised" |

### 29. Error handling

5 of 5 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P29.1 | Error codes | completed | `errors.ts` |
| P29.2 | Human-readable messages | completed | `errors.ts`, `docs/storefront/errors.md` |
| P29.3 | Appropriate HTTP statuses | completed | `errors.ts`: "STATUS" |
| P29.4 | Safe metadata | completed | `errors.ts`: "details", `features.test.ts`: "gives an id instead of details" |
| P29.5 | Consistent response structures | completed | `app.ts`: "error: { code", `docs/storefront/errors.md` |

### 30. Versioning and npm publishing

12 of 12 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P30.1 | Independent package metadata | completed | `packages/commerce/package.json`, `packages/commerce-react/package.json` |
| P30.2 | Correct package exports | completed | `check-packages.mjs`: "publint" |
| P30.3 | ESM support | completed | `check-packages.mjs`: "esm.mjs" |
| P30.4 | CommonJS compatibility where practical | completed | `check-packages.mjs`: "cjs.cjs" |
| P30.5 | TypeScript declaration files | completed | `packages/commerce/package.json`: "types" |
| P30.6 | Build scripts | completed | `package.json`: "build" |
| P30.7 | Version management | completed | `.changeset/config.json` |
| P30.8 | Dependency management | completed | `pnpm-lock.yaml`, `packages/commerce-react/package.json`: "peerDependencies" |
| P30.9 | Package validation | completed | `check-packages.mjs` |
| P30.10 | Release workflows | completed | `release.yml` |
| P30.11 | Changelogs | completed | `packages/server/CHANGELOG.md` |
| P30.12 | License files | completed | `LICENSE`, `packages/commerce/LICENSE` |

### 31. CI/CD

8 of 8 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| P31.1 | Dependency installation | completed | `ci.yml`: "pnpm install --frozen-lockfile" |
| P31.2 | Type checking | completed | `ci.yml`: "pnpm typecheck" |
| P31.3 | Linting | completed | `ci.yml`: "biome lint" |
| P31.4 | Unit tests | completed | `ci.yml`: "pnpm test:unit" |
| P31.5 | Integration tests | completed | `ci.yml`: "pnpm test:integration" |
| P31.6 | Production builds | completed | `ci.yml`: "pnpm test:e2e" |
| P31.7 | Package validation | completed | `ci.yml`: "pnpm check" |
| P31.8 | Security auditing | completed | `ci.yml`: "pnpm audit" |

## Part 3: final directive

### 1. Project identity

1 of 1 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X1.1 | Establish what the repository is and document it | completed | `FINAL_PROJECT_SCOPE.md`: "This is B" |

### 2. Contract audit

2 of 2 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X2.1 | Audit all 225 tasks against the source | completed | `check-docs.mjs`: "master checklist" |
| X2.2 | Explain changes of the count | completed | `MASTER_CHECKLIST.md`: "How the numbers compare" |

### 3. Payment engine

79 of 79 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X3.1 | Cart validation | completed | `cart.ts`: "requireCart", `commerce.test.ts`: "quotes exactly what checkout charges" |
| X3.2 | Checkout creation | completed | `checkout.ts`: "createCheckout", `features.test.ts`: "creates one order from a double click" |
| X3.3 | Server-side amount calculation | completed | `pricing.ts`: "calculate", `integration.test.ts`: "ignores client-supplied prices" |
| X3.4 | Payment intent or transaction creation | completed | `payments.ts`: "private begin", `integration.test.ts`: "retrying payment creation reuses one intent" |
| X3.5 | Provider request | completed | `payments.ts`: "createIntent", `contract.test.ts`: "are valid for payments" |
| X3.6 | Provider response | completed | `payments.ts`: "provider_ref", `payments.test.ts`: "finds a payment again whose reference was never saved" |
| X3.7 | Customer payment | completed | `card.spec.ts`: "Kilohertz takes a card", `providers.test.ts`: "is paid in the app" |
| X3.8 | Provider callback | completed | `storefront-routes.ts`: "/payments/:provider/return", `providers.test.ts`: "sends customers to the card page with a signed form" |
| X3.9 | Webhook receipt | completed | `storefront-routes.ts`: "/webhooks/:provider", `payments.test.ts`: "payment journey" |
| X3.10 | Signature verification | completed | `storefront-routes.ts`: "parseWebhook", `payments.test.ts`: "refuses a missing, wrong or foreign signature and stores nothing" |
| X3.11 | Transaction validation | completed | `payments.ts`: "private async apply", `payments.test.ts`: "does not trust the provider's answer either" |
| X3.12 | Payment state transition | completed | `states.ts`: "paymentTransitions", `unit.test.ts`: "blocks invalid transitions" |
| X3.13 | Order confirmation | completed | `orders.ts`: "placeOrder", `payments.test.ts`: "payment journey" |
| X3.14 | Inventory adjustment | completed | `inventory.ts`: "sale", `integration.test.ts`: "does not oversell when many buyers check out at once" |
| X3.15 | Customer notification | completed | `orders.ts`: "order_confirmed", `providers.test.ts`: "carries an order confirmation from the database to the mail server" |
| X3.16 | Refund | completed | `payments.ts`: "private async settle", `payments.test.ts`: "payment journey" |
| X3.17 | Reconciliation | completed | `reconciliation.ts`: "async run", `payments.test.ts`: "payment journey" |
| X3.18 | Provider event IDs | completed | `004_payment_ledger.sql`: "event_id", `payments.test.ts`: "evt_five" |
| X3.19 | Database-level unique constraints | completed | `004_payment_ledger.sql`: "PRIMARY KEY", `001_init.sql`: "UNIQUE" |
| X3.20 | Atomic transaction processing | completed | `db.ts`: "export async function tx", `crash.test.ts`: "in the middle of the transaction that creates the order" |
| X3.21 | Safe retry handling | completed | `payments.ts`: "MAX_EVENT_ATTEMPTS", `payments.test.ts`: "tries again later when the provider cannot be reached" |
| X3.22 | Durable event processing records | completed | `004_payment_ledger.sql`: "payment_events", `payments.test.ts`: "continues a message that was stored but never acted on" |
| X3.23 | Appropriate locking or conditional state transitions where necessary | completed | `payments.ts`: "FOR UPDATE", `payments.test.ts`: "waits for another change to the same checkout" |
| X3.24 | Only one event processing operation changes the payment/order state | completed | `payments.test.ts`: "duplicates: 4" |
| X3.25 | Duplicate events do not create additional orders | completed | `payments.test.ts`: "handles five identical webhooks at the same moment once" |
| X3.26 | Inventory is not deducted multiple times | completed | `payments.test.ts`: "inventory_transactions WHERE variant_id=$1 AND reason='sale'" |
| X3.27 | Notifications are not duplicated unintentionally | completed | `payments.test.ts`: "One email and one event for each fact" |
| X3.28 | Duplicate callbacks receive the appropriate successful acknowledgement | completed | `payments.test.ts`: "200, 200, 200, 200, 200" |
| X3.29 | The payment remains in a consistent state | completed | `integrity.ts`: "payments of an order add up to its total", `payments.test.ts`: "creates one order when different messages" |
| X3.30 | The server crashes before processing an event | completed | `crash.test.ts`: "after a webhook was stored but before anything was done with it" |
| X3.31 | The server crashes after receiving an event | completed | `crash.test.ts`: "after a webhook was stored but before anything was done with it", `payments.test.ts`: "continues a message that was stored but never acted on" |
| X3.32 | The server crashes during a database transaction | completed | `crash.test.ts`: "in the middle of the transaction that creates the order" |
| X3.33 | The database commits but the response is lost | completed | `crash.test.ts`: "the commit worked, but the server never learns it" |
| X3.34 | The payment provider retries after a timeout | completed | `crash.test.ts`: "it gives up waiting, and sends the message again while the first one is still being handled" |
| X3.35 | The same event is delivered after a deployment restart | completed | `payments.test.ts`: "ignores a duplicate that arrives after the server was restarted" |
| X3.36 | Raw-body signature verification where required by the provider | completed | `app.ts`: "rawBody", `payments.test.ts`: "refuses a missing, wrong or foreign signature and stores nothing" |
| X3.37 | Correct secret selection | completed | `payments.test.ts`: "accepts the old and the new secret while it is being rolled" |
| X3.38 | Timestamp validation where supported | completed | `payments.test.ts`: "refuses a replay that is older than five minutes". Stripe only. JazzCash signs no time of sending |
| X3.39 | Replay protection | completed | `payments.test.ts`: "ignores a fresh copy of an old event", "ignores a duplicate that arrives after the server was restarted" |
| X3.40 | Event ID uniqueness | completed | `004_payment_ledger.sql`: "PRIMARY KEY" |
| X3.41 | Provider identity validation | completed | `payments.test.ts`: "refuses live events on a test server" |
| X3.42 | Amount validation | completed | `payments.test.ts`: "does not trust the provider's answer either when the %s is different there", `providers.test.ts`: "refuses a paid answer with another amount" |
| X3.43 | Currency validation | completed | `payments.ts`: "currency", `payments.test.ts`: "refuses a signed message with another %s, and tells the store", "does not trust the provider's answer either when the %s is different there" |
| X3.44 | Order reference validation | completed | `payments.ts`: "intent.paymentId", `payments.test.ts`: "never lets a message about one payment touch another customer's order" |
| X3.45 | Transaction reference validation | completed | `payments.test.ts`: "keeps an unknown transaction aside without answering with an error" |
| X3.46 | Customer/order ownership | completed | `payments.test.ts`: "never lets a message about one payment touch another customer's order", `security.test.ts`: "lead nowhere in the shop" |
| X3.47 | Payment status transition validity | completed | `states.ts`: "canTransition", `hardening.test.ts`: "allows only forward transitions" |
| X3.48 | Full refunds | completed | `payments.test.ts`: "partial refunds add up to a full refund", `hardening.test.ts`: "refunds what is left, then restocks" |
| X3.49 | Partial refunds where supported | completed | `payments.test.ts`: "partial refunds add up to a full refund and one email each" |
| X3.50 | Duplicate refund prevention | completed | `payments.test.ts`: "never pays back more than was paid, however many requests arrive at once" |
| X3.51 | Refund idempotency | completed | `payments.test.ts`: "treats the same request sent many times as one refund" |
| X3.52 | Provider refund references | completed | `payments.ts`: "provider_ref=COALESCE", `hardening.test.ts`: "records refunds made in the Stripe dashboard once" |
| X3.53 | Refund status tracking | completed | `payments.ts`: "refundTransitions" |
| X3.54 | Failed refunds | completed | `payments.test.ts`: "a declined refund changes nothing and is reported", "a cancelled order comes back when its pending refund fails later" |
| X3.55 | Pending refunds | completed | `payments.test.ts`: "a cancelled order waits for a pending refund, and is restocked only when it succeeds" |
| X3.56 | Refund reconciliation | completed | `reconciliation.ts`: "compareRefunds", `payments.test.ts`: "finds every kind of difference" |
| X3.57 | Refund audit history | completed | `payments.ts`: "refund.requested", `payments.test.ts`: "keeps the whole history of a payment" |
| X3.58 | Missing webhooks | completed | `payments.test.ts`: "finds a payment whose webhook never arrived", `reconciliation.ts`: "missing_confirmation" |
| X3.59 | Payments marked pending internally but successful externally | completed | `reconciliation.ts`: "missing_confirmation", `payments.test.ts`: "repairs the safe ones" |
| X3.60 | Failed or reversed payments | completed | `reconciliation.ts`: "reversed", `payments.test.ts`: "finds every kind of difference" |
| X3.61 | Duplicate transactions | completed | `reconciliation.ts`: "duplicate_payment", `payments.test.ts`: "reports money without an order and customers who paid twice" |
| X3.62 | Amount mismatches | completed | `reconciliation.ts`: "amount_mismatch", `payments.test.ts`: "finds every kind of difference" |
| X3.63 | Refund discrepancies | completed | `reconciliation.ts`: "refund_not_recorded", "refund_state" |
| X3.64 | Five identical concurrent webhook requests | completed | `payments.test.ts`: "handles five identical webhooks at the same moment once" |
| X3.65 | Duplicate webhook after server restart | completed | `payments.test.ts`: "ignores a duplicate that arrives after the server was restarted" |
| X3.66 | Invalid signature | completed | `payments.test.ts`: "refuses a missing, wrong or foreign signature and stores nothing" |
| X3.67 | Altered amount | completed | `payments.test.ts`: "does not trust the provider's answer either when the %s is different there" |
| X3.68 | Altered currency | completed | `payments.test.ts`: "refuses a signed message with another %s, and tells the store", "does not trust the provider's answer either when the %s is different there" |
| X3.69 | Incorrect order reference | completed | `payments.test.ts`: "refuses a signed message with another %s, and tells the store", "does not trust the provider's answer either when the %s is different there", "never lets a message about one payment touch another customer's order" |
| X3.70 | Unknown provider transaction | completed | `payments.test.ts`: "keeps an unknown transaction aside without answering with an error" |
| X3.71 | Replayed event | completed | `payments.test.ts`: "refuses a replay that is older than five minutes, and ignores a fresh copy of an old event" |
| X3.72 | Concurrent refunds | completed | `payments.test.ts`: "never pays back more than was paid, however many requests arrive at once" |
| X3.73 | Duplicate refund request | completed | `payments.test.ts`: "treats the same request sent many times as one refund" |
| X3.74 | Failed refund | completed | `payments.test.ts`: "a declined refund changes nothing and is reported" |
| X3.75 | Database transaction failure | completed | `payments.test.ts`: "rolls everything back when the database transaction fails, and finishes on the next attempt" |
| X3.76 | Process interruption and recovery | completed | `crash.test.ts`: "killing the server", `docker-smoke.mjs`: "the API comes back after a crash" |
| X3.77 | Explain settle and reconcile | completed | `PAYMENTS.md`: "Names: settle, reconcile, sync" |
| X3.78 | Reconciliation reports | completed | `reports.ts`: "reconciliation", `packages/server/admin/money.js`: "reconciliation" |
| X3.79 | Safe recovery operations | completed | `reconciliation.ts`: "never invents money" |

### 4. Gift cards

21 of 21 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X4.1 | Gift card creation | completed | `gift-cards.ts`: "createGiftCards", `gift-cards.test.ts`: "gives every card its own strong code and stores only its hash" |
| X4.2 | Unique gift card codes | completed | `004_payment_ledger.sql`: "code_hash", `gift-cards.test.ts`: "gives every card its own strong code" |
| X4.3 | Secure code generation | completed | `gift-cards.ts`: "randomInt" |
| X4.4 | Gift card activation | completed | `gift-cards.ts`: "giftCardTransitions", `gift-cards.spec.ts`: "gift card journey" |
| X4.5 | Gift card balances | completed | `004_payment_ledger.sql`: "gift_card_entry_booked", `gift-cards.test.ts`: "is the only way to change a balance, and cannot be rewritten" |
| X4.6 | Gift card expiry | completed | `gift-cards.test.ts`: "refuses expired, unknown, blocked, inactive and foreign cards", "gives an expired card more time" |
| X4.7 | Gift card redemption | completed | `gift-cards.test.ts`: "covers a whole order without any other payment" |
| X4.8 | Partial redemption | completed | `gift-cards.test.ts`: "is spent in steps until nothing is left, and then refused" |
| X4.9 | Multiple gift card usage where supported | completed | `gift-cards.test.ts`: "combines several cards with a card payment, in the order the customer gave" |
| X4.10 | Gift card transaction history | completed | `004_payment_ledger.sql`: "gift_card_entries", `packages/server/admin/money.js`: "Gift cards" |
| X4.11 | Gift card cancellation | completed | `gift-cards.ts`: "void", `gift-cards.test.ts`: "cannot cancel a card in the middle of a checkout" |
| X4.12 | Gift card refunds | completed | `gift-cards.test.ts`: "splits a refund: the other payment first, then the card" |
| X4.13 | Admin management | completed | `packages/server/admin/money.js`: "Gift cards", `gift-cards.test.ts`: "adjusts with a reason, replaces a leaked code and finds cards again" |
| X4.14 | Customer gift card management | completed | `gift-cards.test.ts`: "save a card, pay without its code and see its history", `gift-cards.spec.ts`: "is saved in an account" |
| X4.15 | Balance validation | completed | `004_payment_ledger.sql`: "balance", `gift-cards.test.ts`: "never spends more than the balance" |
| X4.16 | Fraud prevention | completed | `gift-cards.test.ts`: "cannot guess codes: wrong tries count even between correct ones", "with one answer that reveals nothing" |
| X4.17 | Concurrency protection | completed | `gift-cards.test.ts`: "never spends more than the balance when many checkouts use one card at the same moment" |
| X4.18 | Gift card balance | completed | `payments.ts`: "One row in payments pays one part of a checkout" |
| X4.19 | Remaining card payment | completed | `gift-cards.test.ts`: "combines several cards with a card payment" |
| X4.20 | Other supported payment methods | completed | `payments.ts`: "amountDue", `payments.test.ts`: "one order, several payments" |
| X4.21 | Ledger instead of read-then-write | completed | `gift-cards.test.ts`: "is the only way to change a balance, and cannot be rewritten" |

### 5. E-commerce features

60 of 61 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X5.1 | Taana | completed | `examples/nextjs-store/app/page.tsx`, `stores.spec.ts`: "Taana, the Next.js store", `card.spec.ts`: "Taana takes a card" |
| X5.2 | Kilohertz | completed | `examples/react-store/src/app.tsx`, `stores.spec.ts`: "Kilohertz, the React store", `card.spec.ts`: "Kilohertz takes a card" |
| X5.3 | Nukkar | completed | `examples/vanilla-js-store/src/main.js`, `stores.spec.ts`: "Nukkar, the plain JavaScript store", `card.spec.ts`: "Nukkar takes a card" |
| X5.4 | Registration | completed | `customer.spec.ts`: "Create an account" |
| X5.5 | Login | completed | `integration.test.ts`: "register, browse, cart", `customer.spec.ts`: "a forgotten password is replaced" |
| X5.6 | Account management | completed | `stores.spec.ts`: "an account: confirm the email, forget the password, keep addresses, take the data along, leave" |
| X5.7 | Password reset | completed | `customer.spec.ts`: "a forgotten password is replaced through the link in the email" |
| X5.8 | Product browsing | completed | `customer.spec.ts`: "browse and fill the bag as a guest" |
| X5.9 | Product search | completed | `stores.spec.ts`: "search, collections and sold-out sizes" |
| X5.10 | Category filtering | completed | `customer.spec.ts`: "tops" |
| X5.11 | Product details | completed | `customer.spec.ts`: "Ajrak kurta" |
| X5.12 | Variants | completed | `stores.spec.ts`: "Tactile" |
| X5.13 | Pricing | completed | `stores.spec.ts`: "Subtotal $268.00" |
| X5.14 | Stock availability | completed | `stores.spec.ts`: "Out of stock", "toBeDisabled" |
| X5.15 | Cart | completed | `customer.spec.ts`: "Quantity of Ajrak kurta" |
| X5.16 | Persistent cart | completed | `commerce.test.ts`: "follows the customer to another device" |
| X5.17 | Guest cart | completed | `commerce.test.ts`: "adopts the guest cart when the customer has none" |
| X5.18 | Cart merge after login | completed | `customer.spec.ts`: "the guest bag survives creating an account", `commerce.test.ts`: "merges the guest cart at login" |
| X5.19 | Wishlist if included in requirements | not applicable | `docs/operate/faq.md`: "Is there a wishlist?". Not in any list of requirements, so it was left out |
| X5.20 | Checkout | completed | `customer.spec.ts`: "customer journey" |
| X5.21 | Promotions | completed | `commerce.test.ts`: "applies automatic promotions without a code" |
| X5.22 | Coupons | completed | `stores.spec.ts`: "DESK15", `customer.spec.ts`: "pehla10" |
| X5.23 | Gift cards | completed | `gift-cards.spec.ts`: "gift card journey" |
| X5.24 | Payment selection | completed | `examples/nextjs-store/components/payment.tsx`: "PaymentMethods", `customer.spec.ts`: "a bank transfer waits for staff" |
| X5.25 | Order history | completed | `customer.spec.ts`: "Being packed" |
| X5.26 | Order tracking | completed | `customer.spec.ts`: "the link in the email opens the order without an account" |
| X5.27 | Shipping address management | completed | `stores.spec.ts`: "keep addresses" |
| X5.28 | Returns | completed | `customer.spec.ts`: "Send something back", `features.test.ts`: "goes from request to refund, with restock and emails" |
| X5.29 | Refunds | completed | `customer.spec.ts`: "partially refunded" |
| X5.30 | Reviews | completed | `customer.spec.ts`: "Write a review", `features.test.ts`: "come from buyers only, are checked first, and change the rating" |
| X5.31 | Notifications | completed | `scripts/mailbox.mjs`, `customer.spec.ts`: "has shipped" |
| X5.32 | Product creation | completed | `admin.spec.ts`: "admin journey" |
| X5.33 | Product updates | completed | `stores.spec.ts`: "Save product" |
| X5.34 | Product deletion or archival | completed | `catalog.ts`: "deleteProduct", `features.test.ts`: "deletes only what nobody bought" |
| X5.35 | Product variants | completed | `catalog.ts`: "addVariant" |
| X5.36 | Images | completed | `storage.ts`: "storeImage", `commerce.test.ts`: "stores real images only" |
| X5.37 | Categories | completed | `catalog.ts`: "category" |
| X5.38 | Inventory | completed | `inventory.ts`, `features.test.ts`: "sells from the first location" |
| X5.39 | SKU management | completed | `catalog.ts`: "sku", `features.test.ts`: "finds products by SKU and barcode" |
| X5.40 | Pricing | completed | `catalog.ts`: "compareAtPrice" |
| X5.41 | Promotions | completed | `admin-routes.ts`: "/v1/admin/coupons" |
| X5.42 | Availability | completed | `catalog.ts`: "available" |
| X5.43 | Shipping methods | completed | `admin-settings-routes.ts`: "/v1/admin/shipping-methods" |
| X5.44 | Shipping charges | completed | `shipping.ts`, `stores.spec.ts`: "for 600 g" |
| X5.45 | Shipment creation | completed | `customer.spec.ts`: "Mark shipped" |
| X5.46 | Shipment tracking | completed | `customer.spec.ts`: "TCS-778" |
| X5.47 | Shipment status updates | completed | `states.ts`: "shipmentTransitions" |
| X5.48 | Delivery status | completed | `customer.spec.ts`: "Mark delivered" |
| X5.49 | Cancellation rules | completed | `payments.ts`: "A shipped order cannot be cancelled", `hardening.test.ts`: "does not restock when the refund is declined" |
| X5.50 | Returns | completed | `returns.ts`, `features.test.ts`: "keeps to the window for customers but not for staff" |
| X5.51 | Refund workflows | completed | `returns.ts`: "refundReturn", `features.test.ts`: "refunds exactly what the items cost, one by one, and never more" |
| X5.52 | Discount codes | completed | `pricing.ts`, `stores.spec.ts`: "DESK15" |
| X5.53 | Percentage discounts | completed | `unit.test.ts`: "applies discount, then tax on the discounted goods" |
| X5.54 | Fixed discounts | completed | `unit.test.ts`: "never discounts below zero and honours caps" |
| X5.55 | Usage limits | completed | `integration.test.ts`: "enforces a coupon usage limit under contention" |
| X5.56 | Expiration | completed | `unit.test.ts`: "rejects expired and below-minimum coupons" |
| X5.57 | Minimum order values | completed | `unit.test.ts`: "rejects expired and below-minimum coupons" |
| X5.58 | Eligible products | completed | `features.test.ts`: "can be limited to products and stacked only when every one of them allows it" |
| X5.59 | Eligible categories | completed | `commerce.test.ts`: "discounts only matching lines" |
| X5.60 | Stacking rules | completed | `commerce.test.ts`: "applies the single best promotion, and combines only those that allow it" |
| X5.61 | Gift card interaction rules | completed | `gift-cards.test.ts`: "does not change discounts, tax or free shipping, because it is money and not a coupon" |

### 6. Admin and staff

20 of 20 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X6.1 | Admin dashboard | completed | `packages/server/admin/app.js`, `admin.spec.ts`: "admin journey" |
| X6.2 | User management | completed | `packages/server/admin/sales.js`: "Customers", `features.test.ts`: "blocks an account at once, exports its data and erases it" |
| X6.3 | Staff management | completed | `staff.ts`: "changeStaff", `admin.spec.ts`: "staff journey" |
| X6.4 | Role management | completed | `staff.ts`: "saveRole", `features.test.ts`: "lets a store build its own roles, and nobody grant more than they have" |
| X6.5 | Permissions | completed | `staff.ts`: "PERMISSION_LIST", `hardening.test.ts`: "gives every role exactly the routes its permissions allow" |
| X6.6 | Product management | completed | `packages/server/admin/catalog.js`, `admin.spec.ts`: "admin journey" |
| X6.7 | Inventory management | completed | `packages/server/admin/catalog.js`, `features.test.ts`: "cannot move or remove what customers have reserved" |
| X6.8 | Order management | completed | `packages/server/admin/sales.js`, `customer.spec.ts`: "customer journey" |
| X6.9 | Payment management | completed | `packages/server/admin/money.js`, `payments.test.ts`: "keeps the whole history of a payment" |
| X6.10 | Refund management | completed | `packages/server/admin/money.js`, `customer.spec.ts`: "partially refunded" |
| X6.11 | Gift card management | completed | `packages/server/admin/money.js`: "Gift cards", `gift-cards.spec.ts`: "gift card journey" |
| X6.12 | Shipment management | completed | `packages/server/admin/sales.js`: "Mark shipped", `customer.spec.ts`: "customer journey" |
| X6.13 | Promotion management | completed | `packages/server/admin/catalog.js`: "Discounts", `admin.spec.ts`: "admin journey" |
| X6.14 | Webhook management | completed | `packages/server/admin/system.js`: "Webhooks", `stores.spec.ts`: "through the webhook" |
| X6.15 | Plugin management | completed | `packages/server/admin/system.js`: "Plugins", `features.test.ts`: "can be switched off for one store, which is written down" |
| X6.16 | Analytics | completed | `packages/server/admin/app.js`, `admin.spec.ts`: "Overview" |
| X6.17 | Reports | completed | `packages/server/admin/money.js`: "Reports", `admin.spec.ts`: "admin journey" |
| X6.18 | Audit logs | completed | `packages/server/admin/system.js`: "Activity", `customer.spec.ts`: "refund.requested" |
| X6.19 | System settings | completed | `packages/server/admin/system.js`: "Settings saved" |
| X6.20 | Test unauthorized access with direct requests | completed | `admin.spec.ts`: "the server refuses everything else", `hardening.test.ts`: "protects every admin route" |

### 7. Analytics and reporting

13 of 13 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X7.1 | Revenue | completed | `analytics.ts`: "gross", `reports.test.ts`: "adds up to what really happened" |
| X7.2 | Orders | completed | `analytics.ts`: "orders", `reports.test.ts`: "adds up to what really happened" |
| X7.3 | Average order value | completed | `analytics.ts`: "averageOrderValue", `reports.test.ts`: "averageOrderValue" |
| X7.4 | Conversion metrics where measurable | completed | `analytics.ts`: "conversion", `reports.test.ts`: "reachedPayment" |
| X7.5 | Refund metrics | completed | `analytics.ts`: "refunds", `reports.test.ts`: "refunded" |
| X7.6 | Payment method distribution | completed | `analytics.ts`: "paymentMethods", `reports.test.ts`: "gift_card" |
| X7.7 | Product performance | completed | `reports.ts`: "product-sales", `reports.test.ts`: "show the sales of one product or category by day" |
| X7.8 | Inventory performance | completed | `reports.ts`: "inventory", `reports.test.ts`: "daysLeft" |
| X7.9 | Customer activity | completed | `analytics.ts`: "buyers", `reports.ts`: "customers" |
| X7.10 | Shipment performance | completed | `reports.ts`: "shipments", `reports.test.ts`: "delivered" |
| X7.11 | Promotion performance | completed | `reports.ts`: "promotions", `reports.test.ts`: "TEN" |
| X7.12 | Filters and date ranges | completed | `reports.test.ts`: "show the sales of one product or category by day", `analytics.ts`: "dateRange" |
| X7.13 | CSV exports | completed | `reports.ts`: "toCsv", `reports.test.ts`: "come as CSV that a spreadsheet can add up" |

### 8. Webhooks and plugins

23 of 23 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X8.1 | Webhook creation | completed | `events.ts`: "createEndpoint" |
| X8.2 | Event subscriptions | completed | `events.ts`: "EVENT_TYPES" |
| X8.3 | Signing secrets | completed | `events.ts`: "newSecret" |
| X8.4 | Signed payloads | completed | `events.ts`: "signPayload", `analytics-webhooks-plugins.test.ts`: "verifies signatures strictly" |
| X8.5 | Delivery attempts | completed | `003_phase3.sql`: "webhook_attempts", `analytics-webhooks-plugins.test.ts`: "records every attempt" |
| X8.6 | Retry policies | completed | `events.ts`: "MAX_WEBHOOK_ATTEMPTS", `analytics-webhooks-plugins.test.ts`: "retries with backoff" |
| X8.7 | Exponential backoff | completed | `events.ts`: "backoffSeconds", `analytics-webhooks-plugins.test.ts`: "retries with backoff" |
| X8.8 | Delivery logs | completed | `events.ts`: "listDeliveries" |
| X8.9 | Failure reporting | completed | `events.ts`: "webhook_failed", `features.test.ts`: "are turned off after ten lost deliveries in a row, and the store is told" |
| X8.10 | Manual retries | completed | `events.ts`: "replayDelivery", `analytics-webhooks-plugins.test.ts`: "can be replayed" |
| X8.11 | Endpoint validation | completed | `events.ts`: "checkTarget", `security.test.ts`: "know every range of addresses that is not the public internet" |
| X8.12 | Secret rotation | completed | `events.ts`: "rotateSecret", `features.test.ts`: "rotate their secret without losing an event" |
| X8.13 | Delivery idempotency | completed | `events.ts`: "dedupe_key", `analytics-webhooks-plugins.test.ts`: "never sends the same delivery from two workers" |
| X8.14 | Plugin registration | completed | `plugins.ts`: "definePlugin" |
| X8.15 | Plugin metadata | completed | `plugins.ts`: "interface Loaded" |
| X8.16 | Permission declarations | completed | `plugins.ts`: "PLUGIN_PERMISSIONS", `features.test.ts`: "cannot register what they did not declare" |
| X8.17 | Configuration | completed | `plugins.ts`: "safeParseAsync" |
| X8.18 | Activation | completed | `plugins.ts`: "async load" |
| X8.19 | Deactivation | completed | `plugins.ts`: "setEnabled", `features.test.ts`: "can be switched off for one store" |
| X8.20 | Validation | completed | `analytics-webhooks-plugins.test.ts`: "stops the server for a broken plugin" |
| X8.21 | Error isolation | completed | `analytics-webhooks-plugins.test.ts`: "a crashing validator blocks checkout", "retries only the plugin whose handler failed" |
| X8.22 | Audit logs | completed | `features.test.ts`: "can be switched off for one store, which is written down" |
| X8.23 | No unrestricted access of plugins to secrets or personal data | completed | `plugins.ts`: "withoutPersonalData", `features.test.ts`: "see personal data only when they declared it" |

### 9. Campus Eats

0 of 1 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X9.1 | The 21 workflows of Campus Eats, from student dashboard to reviews | not applicable | `FINAL_PROJECT_SCOPE.md`: "This is B". Not part of this repository. Nothing of it is claimed |

### 10. Database

11 of 11 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X10.1 | Complete PostgreSQL schemas | completed | `DATABASE.md`: "Tables", `004_payment_ledger.sql`, `005_commerce.sql` |
| X10.2 | Complete migrations | completed | `upgrade.test.ts`: "applies all migrations once and keeps every amount, unit and account" |
| X10.3 | Add foreign keys | completed | `DATABASE.md`: "66 foreign keys" |
| X10.4 | Add unique constraints | completed | `DATABASE.md`: "43 unique constraints" |
| X10.5 | Add indexes | completed | `006_speed.sql` |
| X10.6 | Add transaction handling | completed | `db.ts`: "export async function tx" |
| X10.7 | Add connection pooling | completed | `db.ts`: "createPool", `TESTING.md`: "How many database connections" |
| X10.8 | Add backup and restore procedures | completed | `deploy/backup.sh`, `deploy/restore.sh`, `docker-smoke.mjs`: "restored into another database" |
| X10.9 | Add data integrity checks | completed | `integrity.ts`, `packages/server/src/cli.ts`: "doctor" |
| X10.10 | One source of truth | completed | `ARCHITECTURE.md`: "PostgreSQL, and only PostgreSQL" |
| X10.11 | Test migrations on a copied database | completed | `upgrade.test.ts`: "applies all migrations once", `DATABASE.md`: "Before you migrate a live shop" |

### 11. Docker and deployment

20 of 21 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X11.1 | Inspect Dockerfiles | completed | `Dockerfile` |
| X11.2 | Inspect docker-compose configuration | completed | `docker-compose.yml` |
| X11.3 | Fix all configuration problems | completed | `DOCKER.md`: "The test", `docker-smoke.mjs` |
| X11.4 | Build every required image where the environment permits | external | `docker-smoke.mjs`: "the image builds". Built on stand-ins for the official base images, because Docker Hub is blocked here. See `DOCKER.md` |
| X11.5 | Run containers | completed | `docker-smoke.mjs`: "start in the right order" |
| X11.6 | Test service communication | completed | `docker-smoke.mjs`: "a customer buys something" |
| X11.7 | Test database persistence | completed | `docker-smoke.mjs`: "new containers find the old orders and pictures" |
| X11.8 | Test health checks | completed | `Dockerfile`: "HEALTHCHECK", `docker-smoke.mjs`: "--wait" |
| X11.9 | Test restart behavior | completed | `docker-smoke.mjs`: "the API comes back after a crash", "the database comes back after a crash" |
| X11.10 | Test graceful shutdown | completed | `docker-smoke.mjs`: "both stop cleanly", `crash.test.ts`: "finishes the request it is working on" |
| X11.11 | Development configuration | completed | `docker-compose.dev.yml` |
| X11.12 | Production configuration | completed | `docker-compose.yml` |
| X11.13 | Environment examples | completed | `.env.example` |
| X11.14 | Deployment documentation | completed | `DEPLOYMENT.md`, `DOCKER.md` |
| X11.15 | Health endpoints | completed | `app.ts`: "/health/live", "/health/ready" |
| X11.16 | Logging | completed | `app.ts`: "redact", `docker-compose.yml`: "max-size" |
| X11.17 | Monitoring integration points | completed | `metrics.ts`, `app.ts`: "onError" |
| X11.18 | Backup and restore | completed | `deploy/backup.sh`, `docker-smoke.mjs`: "a backup is written" |
| X11.19 | HTTPS/reverse proxy guidance | completed | `deploy/Caddyfile`, `DEPLOYMENT.md`: "HTTPS and reverse proxy", `docker-smoke.mjs`: "HTTPS works" |
| X11.20 | Secure CORS | completed | `app.ts`: "corsOrigins" |
| X11.21 | Production build configuration | completed | `Dockerfile`: "deploy --prod" |

### 12. CI/CD

11 of 12 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X12.1 | Dependency installation | completed | `ci.yml`: "pnpm install --frozen-lockfile" |
| X12.2 | Linting | completed | `ci.yml`: "biome lint" |
| X12.3 | Formatting checks | completed | `ci.yml`: "biome format" |
| X12.4 | Type checking | completed | `ci.yml`: "pnpm typecheck" |
| X12.5 | Unit tests | completed | `ci.yml`: "pnpm test:unit" |
| X12.6 | Integration tests | completed | `ci.yml`: "pnpm test:integration" |
| X12.7 | Browser E2E tests | completed | `ci.yml`: "pnpm test:e2e" |
| X12.8 | Production builds | completed | `ci.yml`: "docker-smoke.mjs", "pnpm test:e2e" |
| X12.9 | Dependency security checks | completed | `ci.yml`: "pnpm audit" |
| X12.10 | Release archive creation | completed | `ci.yml`: "make-archive.mjs" |
| X12.11 | Run the workflow locally | completed | `ci-local.mjs`, `TESTING.md`: "Results" |
| X12.12 | Run it on GitHub | external | `CI_CD.md`: "has never run on GitHub". Needs a repository on GitHub |

### 13. Real account integrations

11 of 18 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X13.1 | Test mode | external | `packages/commerce-stripe/src/index.ts`, `contract.test.ts`: "are checked for real". Needs STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET |
| X13.2 | Real payment initiation | external | `packages/commerce-stripe/src/index.ts`: "paymentIntents.create", `card.spec.ts`: "Taana takes a card". Needs the same and the publishable key |
| X13.3 | Webhook verification | completed | `packages/commerce-stripe/src/index.ts`: "constructEvent", `payments.test.ts`: "refuses a missing, wrong or foreign signature" |
| X13.4 | Refunds | external | `packages/commerce-stripe/src/index.ts`: "refunds.create", `contract.test.ts`: "are valid for refunds". Needs the same |
| X13.5 | Reconciliation | completed | `packages/commerce-stripe/src/index.ts`: "listTransactions", `payments.test.ts`: "finds every kind of difference" |
| X13.6 | Idempotency | completed | `packages/commerce-stripe/src/index.ts`: "idempotencyKey", `payments.test.ts`: "without a second charge" |
| X13.7 | Email delivery | external | `email.ts`: "resendEmail", `reports.test.ts`: "sends what Resend documents". Needs RESEND_API_KEY and a verified domain |
| X13.8 | Email templates | completed | `email.ts`: "const templates", `payments.test.ts`: "renderEmail" |
| X13.9 | Verification emails | completed | `email.ts`: "verify_email" |
| X13.10 | Password reset emails | completed | `email.ts`: "password_reset" |
| X13.11 | Order confirmations | completed | `email.ts`: "order_confirmed" |
| X13.12 | Shipping notifications | completed | `email.ts`: "order_shipped" |
| X13.13 | Refund notifications | completed | `email.ts`: "refund" |
| X13.14 | Error handling | completed | `email.ts`: "MAX_EMAIL_ATTEMPTS", `reports.test.ts`: "explains refusals" |
| X13.15 | JazzCash | external | `packages/commerce-jazzcash/src/index.ts`, `providers.test.ts`: "makes the secure hash exactly like the example in JazzCash's documentation". Needs merchant ID, password and integrity salt |
| X13.16 | Easypaisa | external | `packages/commerce-easypaisa/src/index.ts`, `providers.test.ts`: "is paid in the app and checked with a second question". Needs store ID, account number, user name and password |
| X13.17 | Bank transfer | completed | `payments.ts`: "confirmTransfer", `customer.spec.ts`: "a bank transfer waits for staff" |
| X13.18 | Supported card payment providers | external | `packages/commerce-stripe/src/index.ts`, `packages/commerce-jazzcash/src/index.ts`: "jazzcash-page", `card.spec.ts`: "Kilohertz takes a card". Cards through Stripe or JazzCash's page. Needs an account |

### 14. Security audit

21 of 22 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X14.1 | Authentication | completed | `passwords.ts`, `security.test.ts`: "guessing" |
| X14.2 | Authorization | completed | `hardening.test.ts`: "gives every role exactly the routes its permissions allow", `security.test.ts`: "nobody gets further than their role" |
| X14.3 | Session management | completed | `email-admin.test.ts`: "signs out old sessions", "scopes the session to its store and ends on logout" |
| X14.4 | Password handling | completed | `passwords.ts`, `security.test.ts`: "from older versions still work" |
| X14.5 | Token handling | completed | `db.ts`: "newToken", `recovery.ts`: "sha256" |
| X14.6 | Payment security | completed | `PAYMENT_SECURITY.md` |
| X14.7 | Webhook security | completed | `PAYMENT_SECURITY.md`, `events.ts`: "isPublicAddress" |
| X14.8 | Database queries | completed | `SECURITY.md`: "Values are always parameters" |
| X14.9 | Input validation | completed | `security.test.ts`: "cannot smuggle in a prototype", `storefront-routes.ts`: "strict()" |
| X14.10 | File uploads | completed | `security.test.ts`: "are checked before a large upload is read", "for images never reach other files of the storage" |
| X14.11 | Rate limiting | completed | `security.test.ts`: "stays slow when the general limit is raised" |
| X14.12 | CORS | completed | `app.ts`: "corsOrigins" |
| X14.13 | CSRF where applicable | not applicable | `SECURITY.md`: "There are no cookies". There are no cookies |
| X14.14 | XSS | completed | `packages/server/admin/ui.js`: "el(", `SECURITY.md`: "XSS" |
| X14.15 | SQL/NoSQL injection | completed | `SECURITY.md`: "SQL injection" |
| X14.16 | SSRF | completed | `events.ts`: "isPublicAddress", `security.test.ts`: "know every range of addresses" |
| X14.17 | IDOR | completed | `security.test.ts`: "lead nowhere on any admin route", "lead nowhere in the shop" |
| X14.18 | Mass assignment | completed | `storefront-routes.ts`: "strict()", `integration.test.ts`: "ignores client-supplied prices" |
| X14.19 | Sensitive data exposure | completed | `security.test.ts`: "get an answer that no shared cache keeps", `docker-smoke.mjs`: "holds no session" |
| X14.20 | Dependency vulnerabilities | completed | `ci.yml`: "pnpm audit" |
| X14.21 | Admin privilege escalation | completed | `security.test.ts`: "managing keys does not lead to the rights of a server key", `features.test.ts`: "nobody grant more than they have" |
| X14.22 | Secret exposure in frontend bundles | completed | `check-secrets.mjs`, `check-boundaries.mjs` |

### 15. Testing

20 of 22 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X15.1 | Duplicate webhooks | completed | `payments.test.ts`: "handles five identical webhooks at the same moment once" |
| X15.2 | Concurrent payment callbacks | completed | `payments.test.ts`: "creates one order when different messages, the returning customer and the worker all come at once" |
| X15.3 | Concurrent refunds | completed | `payments.test.ts`: "never pays back more than was paid, however many requests arrive at once", `gift-cards.test.ts`: "refunds and payments on the same card at the same moment add up" |
| X15.4 | Concurrent gift card redemption | completed | `gift-cards.test.ts`: "never spends more than the balance when many checkouts use one card at the same moment" |
| X15.5 | Concurrent inventory changes | completed | `integration.test.ts`: "does not oversell when many buyers check out at once", `load-test.mjs`: "scarce" |
| X15.6 | Duplicate order submissions | completed | `features.test.ts`: "creates one order from a double click", "can be repeated after a lost answer" |
| X15.7 | Concurrent QR scans | not applicable | `FINAL_PROJECT_SCOPE.md`. There are no QR codes in this project |
| X15.8 | API response times | completed | `TESTING.md`: "Performance", `load-test.mjs` |
| X15.9 | Database query performance | completed | `TESTING.md`: "What the load test improved" |
| X15.10 | Concurrent checkouts | completed | `TESTING.md`: "Whole purchase, 7 requests" |
| X15.11 | WebSocket connections | not applicable | `TESTING.md`: "WebSockets". There are no WebSockets in this project |
| X15.12 | Memory usage | completed | `TESTING.md`: "Memory" |
| X15.13 | CPU usage | completed | `TESTING.md`: "Processor" |
| X15.14 | Database connection pool | completed | `TESTING.md`: "How many database connections" |
| X15.15 | Rate limiting | completed | `TESTING.md`: "Request limit" |
| X15.16 | Unit, integration and browser tests | completed | `TESTING.md`: "Results" |
| X15.17 | Journey: customer | completed | `customer.spec.ts`: "customer journey" |
| X15.18 | Journey: gift card | completed | `gift-cards.spec.ts`: "gift card journey" |
| X15.19 | Journey: admin | completed | `admin.spec.ts`: "admin journey" |
| X15.20 | Journey: payment | completed | `payments.test.ts`: "payment journey" |
| X15.21 | Journey: staff | completed | `admin.spec.ts`: "staff journey" |
| X15.22 | Do not confuse registered and simultaneous users | completed | `TESTING.md`: "Registered is not the same as at once" |

### 16. Documentation

19 of 19 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X16.1 | README.md | completed | `README.md` |
| X16.2 | FINAL_PROJECT_SCOPE.md | completed | `FINAL_PROJECT_SCOPE.md` |
| X16.3 | ARCHITECTURE.md | completed | `ARCHITECTURE.md` |
| X16.4 | DATABASE.md | completed | `DATABASE.md` |
| X16.5 | API_DOCUMENTATION.md | completed | `API_DOCUMENTATION.md`, `check-docs.mjs`: "API routes" |
| X16.6 | PAYMENTS.md | completed | `PAYMENTS.md` |
| X16.7 | PAYMENT_SECURITY.md | completed | `PAYMENT_SECURITY.md` |
| X16.8 | WEBHOOKS.md | completed | `WEBHOOKS.md`, `check-docs.mjs`: "events" |
| X16.9 | GIFT_CARDS.md | completed | `GIFT_CARDS.md` |
| X16.10 | SECURITY.md | completed | `SECURITY.md` |
| X16.11 | TESTING.md | completed | `TESTING.md` |
| X16.12 | DEPLOYMENT.md | completed | `DEPLOYMENT.md` |
| X16.13 | DOCKER.md | completed | `DOCKER.md` |
| X16.14 | CI_CD.md | completed | `CI_CD.md` |
| X16.15 | TROUBLESHOOTING.md | completed | `TROUBLESHOOTING.md` |
| X16.16 | ENVIRONMENT_SETUP.md | completed | `ENVIRONMENT_SETUP.md`, `check-docs.mjs`: "settings" |
| X16.17 | RELEASE_NOTES.md | completed | `RELEASE_NOTES.md` |
| X16.18 | Type-check examples | completed | `check-docs.mjs`: "type-check" |
| X16.19 | Remove outdated documentation | completed | `RELEASE_NOTES.md`, `check-docs.mjs`: "leads nowhere" |

### 17. Release archive

20 of 20 completed.

| Id | Requirement | State | Evidence |
| --- | --- | --- | --- |
| X17.1 | Complete source code | completed | `make-archive.mjs`: "packages/commerce/src/index.ts" |
| X17.2 | Frontend applications | completed | `make-archive.mjs`: "examples/nextjs-store/package.json" |
| X17.3 | Backend | completed | `make-archive.mjs`: "packages/server/src/payments.ts" |
| X17.4 | Shared packages | completed | `make-archive.mjs`: "packages/commerce/src/index.ts" |
| X17.5 | Database migrations | completed | `make-archive.mjs`: "packages/server/migrations/001_init.sql" |
| X17.6 | Seed scripts | completed | `make-archive.mjs`: "scripts/demo-setup.mjs" |
| X17.7 | Payment integrations | completed | `make-archive.mjs`: "packages/commerce-stripe/src/index.ts" |
| X17.8 | Tests | completed | `make-archive.mjs`: "tests/e2e/customer.spec.ts" |
| X17.9 | Documentation | completed | `make-archive.mjs`: "README.md" |
| X17.10 | Docker configuration | completed | `make-archive.mjs`: "docker-compose.yml" |
| X17.11 | CI/CD workflows | completed | `make-archive.mjs`: ".github/workflows/ci.yml" |
| X17.12 | .env.example | completed | `make-archive.mjs`: ".env.example" |
| X17.13 | Installation instructions | completed | `ENVIRONMENT_SETUP.md` |
| X17.14 | Without: node_modules | completed | `make-archive.mjs`: "node_modules" |
| X17.15 | Without: Actual .env secrets | completed | `make-archive.mjs`: "ls-tree" |
| X17.16 | Without: Credentials | completed | `check-secrets.mjs` |
| X17.17 | Without: Temporary files | completed | `.gitignore` |
| X17.18 | Without: Build caches | completed | `make-archive.mjs`: "dist" |
| X17.19 | Without: Unnecessary local artifacts | completed | `make-archive.mjs`: "ls-tree" |
| X17.20 | Unpack in a new folder, install, build, test | completed | `ci.yml`: "Unpack, install, build and test", `TESTING.md`: "Archive unpacked" |
