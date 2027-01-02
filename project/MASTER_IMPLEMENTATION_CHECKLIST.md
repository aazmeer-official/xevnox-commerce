# Implementation checklist

Every line of the module inventory of 1 January 2027, 513 in all, with the state it really has. The older and longer list with the evidence for the earlier requirements is [MASTER_CHECKLIST.md](history/MASTER_CHECKLIST.md).

| Status | Means | Lines |
| --- | --- | --- |
| NOT IMPLEMENTED | Does not exist | 2 |
| PARTIALLY IMPLEMENTED | A part exists; the note says what is missing | 14 |
| IMPLEMENTED | Exists, without a test of its own | 29 |
| LOCALLY TESTED | A test ran without a database of its own, or in a browser on one machine | 109 |
| INTEGRATION TESTED | Tested through the HTTP API with a real PostgreSQL. Other companies' services are stand-ins | 349 |
| EXTERNALLY VERIFIED | Also proven outside of the machine where it was made | 9 |
| BLOCKED | Cannot be finished here, see [EXTERNAL_BLOCKERS.md](EXTERNAL_BLOCKERS.md) | 2 |

The tests of this list also run on GitHub, see [TEST_RESULTS.md](TEST_RESULTS.md). That shows that they do not depend on one machine, and nothing about real customers.

## A1 Product Management

Built in `catalog.ts`. Tried by `integration.test.ts`, `commerce.test.ts`, `admin.spec.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| A1.1 | Create products | INTEGRATION TESTED |  |
| A1.2 | Retrieve products | INTEGRATION TESTED |  |
| A1.3 | Update products | INTEGRATION TESTED |  |
| A1.4 | Delete/archive products | INTEGRATION TESTED |  |
| A1.5 | Product status management | INTEGRATION TESTED |  |
| A1.6 | Product descriptions | INTEGRATION TESTED |  |
| A1.7 | Product images and media | INTEGRATION TESTED |  |
| A1.8 | Product metadata | INTEGRATION TESTED |  |
| A1.9 | Product validation | INTEGRATION TESTED |  |
| A1.10 | Product search and filtering | INTEGRATION TESTED |  |
| A1.11 | Pagination | INTEGRATION TESTED |  |
| A1.12 | Product relationships | INTEGRATION TESTED |  |

## A2 Product Variants

Built in `catalog.ts`. Tried by `commerce.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| A2.1 | Variant creation and management | INTEGRATION TESTED |  |
| A2.2 | Variant attributes | INTEGRATION TESTED |  |
| A2.3 | SKU handling | INTEGRATION TESTED |  |
| A2.4 | Variant pricing | INTEGRATION TESTED |  |
| A2.5 | Variant inventory relationships | INTEGRATION TESTED |  |
| A2.6 | Variant availability | INTEGRATION TESTED |  |
| A2.7 | Variant validation | INTEGRATION TESTED |  |

## A3 Categories

Built in `catalog.ts`, `011_categories_keys.sql`. Tried by `categories-keys.test.ts`, `admin.spec.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| A3.1 | Category creation | INTEGRATION TESTED |  |
| A3.2 | Category updates | INTEGRATION TESTED |  |
| A3.3 | Category deletion | INTEGRATION TESTED |  |
| A3.4 | Hierarchical categories where supported | INTEGRATION TESTED |  |
| A3.5 | Product-category relationships | INTEGRATION TESTED |  |
| A3.6 | Category filtering | INTEGRATION TESTED |  |

## A4 Collections and Tags

Built in `catalog.ts`. Tried by `commerce.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| A4.1 | Collection management | INTEGRATION TESTED |  |
| A4.2 | Product assignment | INTEGRATION TESTED |  |
| A4.3 | Tag management | PARTIALLY IMPLEMENTED | Tags are words on a product. There is no page to rename one everywhere |
| A4.4 | Product tagging | INTEGRATION TESTED |  |
| A4.5 | Collection filtering | INTEGRATION TESTED |  |
| A4.6 | Consistent relationships | INTEGRATION TESTED |  |

## A5 Cart System

Built in `cart.ts`. Tried by `integration.test.ts`, `commerce.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| A5.1 | Cart creation | INTEGRATION TESTED |  |
| A5.2 | Cart retrieval | INTEGRATION TESTED |  |
| A5.3 | Add/remove items | INTEGRATION TESTED |  |
| A5.4 | Quantity updates | INTEGRATION TESTED |  |
| A5.5 | Cart totals | INTEGRATION TESTED |  |
| A5.6 | Price validation | INTEGRATION TESTED |  |
| A5.7 | Cart expiration | INTEGRATION TESTED |  |
| A5.8 | Cart persistence | INTEGRATION TESTED |  |
| A5.9 | Cart merge | INTEGRATION TESTED |  |
| A5.10 | Cart recovery | PARTIALLY IMPLEMENTED | Abandoned carts are listed for staff, and a signed-in customer finds the cart on every device. No reminder email is sent |
| A5.11 | Guest and authenticated cart handling | INTEGRATION TESTED |  |

## A6 Checkout

Built in `checkout.ts`, `cart.ts`. Tried by `integration.test.ts`, `payments.test.ts`, `customer.spec.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| A6.1 | Checkout creation | INTEGRATION TESTED |  |
| A6.2 | Checkout validation | INTEGRATION TESTED |  |
| A6.3 | Address handling | INTEGRATION TESTED |  |
| A6.4 | Shipping selection | INTEGRATION TESTED |  |
| A6.5 | Tax calculation | INTEGRATION TESTED |  |
| A6.6 | Discount application | INTEGRATION TESTED |  |
| A6.7 | Inventory validation | INTEGRATION TESTED |  |
| A6.8 | Payment initiation | INTEGRATION TESTED |  |
| A6.9 | Checkout completion | INTEGRATION TESTED |  |
| A6.10 | Failure handling | INTEGRATION TESTED |  |
| A6.11 | Duplicate request protection | INTEGRATION TESTED |  |
| A6.12 | Checkout/order consistency | INTEGRATION TESTED |  |

## A7 Inventory

Built in `inventory.ts`. Tried by `integration.test.ts`, `features.test.ts`, `crash.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| A7.1 | Inventory records | INTEGRATION TESTED |  |
| A7.2 | Stock availability | INTEGRATION TESTED |  |
| A7.3 | Stock adjustments | INTEGRATION TESTED |  |
| A7.4 | Stock reservation | INTEGRATION TESTED |  |
| A7.5 | Stock release | INTEGRATION TESTED |  |
| A7.6 | Low-stock handling | INTEGRATION TESTED |  |
| A7.7 | Concurrent inventory operations | INTEGRATION TESTED |  |
| A7.8 | Overselling prevention | INTEGRATION TESTED |  |
| A7.9 | Inventory auditability | INTEGRATION TESTED |  |

## A8 Orders

Built in `orders.ts`, `states.ts`. Tried by `integration.test.ts`, `features.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| A8.1 | Order creation | INTEGRATION TESTED |  |
| A8.2 | Order retrieval | INTEGRATION TESTED |  |
| A8.3 | Order updates | INTEGRATION TESTED |  |
| A8.4 | Order status transitions | INTEGRATION TESTED |  |
| A8.5 | Order items | INTEGRATION TESTED |  |
| A8.6 | Order totals | INTEGRATION TESTED |  |
| A8.7 | Customer relationships | INTEGRATION TESTED |  |
| A8.8 | Order history | INTEGRATION TESTED |  |
| A8.9 | Cancellation | INTEGRATION TESTED |  |
| A8.10 | Fulfillment relationships | INTEGRATION TESTED |  |
| A8.11 | Order consistency | INTEGRATION TESTED |  |

## B1 Coupons and Discounts

Built in `cart.ts`, `pricing.ts`. Tried by `unit.test.ts`, `commerce.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| B1.1 | Coupon creation | INTEGRATION TESTED |  |
| B1.2 | Coupon validation | INTEGRATION TESTED |  |
| B1.3 | Percentage discounts | INTEGRATION TESTED |  |
| B1.4 | Fixed discounts | INTEGRATION TESTED |  |
| B1.5 | Expiration | INTEGRATION TESTED |  |
| B1.6 | Usage limits | INTEGRATION TESTED |  |
| B1.7 | Customer restrictions | PARTIALLY IMPLEMENTED | A number of uses per customer. Not "only for these customers" |
| B1.8 | Product/category restrictions | INTEGRATION TESTED |  |
| B1.9 | Minimum purchase requirements | INTEGRATION TESTED |  |
| B1.10 | Coupon application and removal | INTEGRATION TESTED |  |
| B1.11 | Abuse prevention | INTEGRATION TESTED |  |

## B2 Promotions

Built in `pricing.ts`. Tried by `unit.test.ts`, `commerce.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| B2.1 | Promotion creation | INTEGRATION TESTED |  |
| B2.2 | Promotion activation | INTEGRATION TESTED |  |
| B2.3 | Promotion expiration | INTEGRATION TESTED |  |
| B2.4 | Product-level promotions | INTEGRATION TESTED |  |
| B2.5 | Cart-level promotions | INTEGRATION TESTED |  |
| B2.6 | Promotion priority and conflict handling | INTEGRATION TESTED |  |

## B3 Gift Cards

Built in `gift-cards.ts`. Tried by `gift-cards.test.ts`, `gift-cards.spec.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| B3.1 | Gift card creation | INTEGRATION TESTED |  |
| B3.2 | Gift card balance | INTEGRATION TESTED |  |
| B3.3 | Redemption | INTEGRATION TESTED |  |
| B3.4 | Expiration | INTEGRATION TESTED |  |
| B3.5 | Partial redemption | INTEGRATION TESTED |  |
| B3.6 | Refund interaction | INTEGRATION TESTED |  |
| B3.7 | Secure redemption validation | INTEGRATION TESTED |  |

## B4 Tax

Built in `tax.ts`, `pricing.ts`. Tried by `unit.test.ts`, `commerce.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| B4.1 | Tax configuration | INTEGRATION TESTED |  |
| B4.2 | Tax calculation | INTEGRATION TESTED |  |
| B4.3 | Tax-inclusive/exclusive handling where supported | INTEGRATION TESTED |  |
| B4.4 | Tax rules | INTEGRATION TESTED |  |
| B4.5 | Tax consistency during checkout | INTEGRATION TESTED |  |
| B4.6 | External tax provider integration points | INTEGRATION TESTED |  |

## B5 Shipping

Built in `shipping.ts`, `orders.ts`. Tried by `commerce.test.ts`, `analytics-webhooks-plugins.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| B5.1 | Shipping methods | INTEGRATION TESTED |  |
| B5.2 | Shipping rates | INTEGRATION TESTED |  |
| B5.3 | Shipping configuration | INTEGRATION TESTED |  |
| B5.4 | Shipping address validation | INTEGRATION TESTED |  |
| B5.5 | Shipping calculation | INTEGRATION TESTED |  |
| B5.6 | Fulfillment status | INTEGRATION TESTED |  |
| B5.7 | Tracking information | INTEGRATION TESTED |  |
| B5.8 | External shipping integration points | INTEGRATION TESTED |  |

## B6 Refunds

Built in `payments.ts`. Tried by `payments.test.ts`, `crash.test.ts`, `audit.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| B6.1 | Full refunds | INTEGRATION TESTED |  |
| B6.2 | Partial refunds | INTEGRATION TESTED |  |
| B6.3 | Refund status | INTEGRATION TESTED |  |
| B6.4 | Payment-provider synchronization | INTEGRATION TESTED | With stand-ins for the providers, see D4 |
| B6.5 | Order synchronization | INTEGRATION TESTED |  |
| B6.6 | Duplicate refund prevention | INTEGRATION TESTED |  |
| B6.7 | Refund audit trail | INTEGRATION TESTED |  |

## B7 Order Tracking

Built in `orders.ts`. Tried by `features.test.ts`, `customer.spec.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| B7.1 | Tracking information | INTEGRATION TESTED |  |
| B7.2 | Shipment status | INTEGRATION TESTED |  |
| B7.3 | Tracking updates | INTEGRATION TESTED |  |
| B7.4 | Customer-facing tracking | INTEGRATION TESTED |  |
| B7.5 | Webhook-based updates where supported | PARTIALLY IMPLEMENTED | Every change is sent out as a webhook. A carrier reports in through the admin API with a limited key; there is no ready adapter for a carrier |

## B8 Analytics

Built in `analytics.ts`, `reports.ts`. Tried by `reports.test.ts`, `security.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| B8.1 | Sales analytics | INTEGRATION TESTED |  |
| B8.2 | Order analytics | INTEGRATION TESTED |  |
| B8.3 | Product performance | INTEGRATION TESTED |  |
| B8.4 | Revenue reporting | INTEGRATION TESTED |  |
| B8.5 | Inventory reporting | INTEGRATION TESTED |  |
| B8.6 | Customer metrics | INTEGRATION TESTED |  |
| B8.7 | Date filtering | INTEGRATION TESTED |  |
| B8.8 | Pagination and performance | INTEGRATION TESTED |  |
| B8.9 | Data access permissions | INTEGRATION TESTED |  |

## C1 Customer Authentication

Built in `customers.ts`, `recovery.ts`, `passwords.ts`. Tried by `email-admin.test.ts`, `security.test.ts`, `customer.spec.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| C1.1 | Registration | INTEGRATION TESTED |  |
| C1.2 | Login | INTEGRATION TESTED |  |
| C1.3 | Logout | INTEGRATION TESTED |  |
| C1.4 | Password hashing | INTEGRATION TESTED |  |
| C1.5 | Password reset | INTEGRATION TESTED |  |
| C1.6 | Email verification | INTEGRATION TESTED |  |
| C1.7 | Session/token management | INTEGRATION TESTED |  |
| C1.8 | Authentication security | INTEGRATION TESTED |  |
| C1.9 | Account management | INTEGRATION TESTED |  |

## C2 Staff Authentication

Built in `staff.ts`, `mfa.ts`, `recovery.ts`. Tried by `staff-mfa.test.ts`, `staff-reset.test.ts`, `admin.spec.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| C2.1 | Staff accounts | INTEGRATION TESTED |  |
| C2.2 | Staff login | INTEGRATION TESTED |  |
| C2.3 | Staff sessions | INTEGRATION TESTED |  |
| C2.4 | Staff 2FA/MFA | INTEGRATION TESTED |  |
| C2.5 | Account recovery | INTEGRATION TESTED |  |
| C2.6 | Staff access restrictions | INTEGRATION TESTED |  |

## C3 Authorization

Built in `staff.ts`, `admin-routes.ts`. Tried by `hardening.test.ts`, `security.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| C3.1 | Role-based access control | INTEGRATION TESTED |  |
| C3.2 | Permission checks | INTEGRATION TESTED |  |
| C3.3 | Customer isolation | INTEGRATION TESTED |  |
| C3.4 | Staff permissions | INTEGRATION TESTED |  |
| C3.5 | Admin permissions | INTEGRATION TESTED |  |
| C3.6 | API-key permissions | INTEGRATION TESTED |  |
| C3.7 | Sensitive operation protection | INTEGRATION TESTED |  |

## C4 Customer Management

Built in `customers.ts`. Tried by `features.test.ts`, `email-admin.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| C4.1 | Customer profiles | INTEGRATION TESTED |  |
| C4.2 | Customer addresses | INTEGRATION TESTED |  |
| C4.3 | Customer orders | INTEGRATION TESTED |  |
| C4.4 | Customer status | INTEGRATION TESTED |  |
| C4.5 | Customer administration | INTEGRATION TESTED |  |

## C5 Staff Management

Built in `staff.ts`. Tried by `hardening.test.ts`, `admin.spec.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| C5.1 | Staff creation | INTEGRATION TESTED |  |
| C5.2 | Staff updates | INTEGRATION TESTED |  |
| C5.3 | Staff removal/deactivation | INTEGRATION TESTED | People are removed. Their entries in the activity log stay |
| C5.4 | Role assignment | INTEGRATION TESTED |  |
| C5.5 | Permission assignment | INTEGRATION TESTED |  |
| C5.6 | Auditability | INTEGRATION TESTED |  |

## C6 API Key Management

Built in `db.ts`, `admin-settings-routes.ts`. Tried by `categories-keys.test.ts`, `security.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| C6.1 | API key creation | INTEGRATION TESTED |  |
| C6.2 | API key revocation | INTEGRATION TESTED |  |
| C6.3 | Key hashing/storage | INTEGRATION TESTED |  |
| C6.4 | Key permissions | INTEGRATION TESTED |  |
| C6.5 | Key expiration where supported | INTEGRATION TESTED |  |
| C6.6 | Rate limiting | INTEGRATION TESTED | Per visitor, not per key |
| C6.7 | Secure authentication | INTEGRATION TESTED |  |
| C6.8 | No plaintext password storage | INTEGRATION TESTED |  |
| C6.9 | No plaintext secret storage | PARTIALLY IMPLEMENTED | Keys, passwords, sessions and codes are hashes. The secrets of webhooks and authenticator apps are readable in the database, because the server has to compute with them |
| C6.10 | No cross-tenant access | INTEGRATION TESTED |  |
| C6.11 | No authorization based only on frontend checks | INTEGRATION TESTED |  |
| C6.12 | Sensitive business logic must remain server-side | INTEGRATION TESTED |  |
| C6.13 | Validate all inputs | INTEGRATION TESTED |  |
| C6.14 | Protect against IDOR and privilege escalation | INTEGRATION TESTED |  |
| C6.15 | Verify session and token expiration | INTEGRATION TESTED |  |
| C6.16 | Review rate limits and abuse prevention | INTEGRATION TESTED |  |

## D1 Payment Core

Built in `payments.ts`. Tried by `payments.test.ts`, `audit.test.ts`, `crash.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| D1.1 | Payment initiation | INTEGRATION TESTED |  |
| D1.2 | Payment status | INTEGRATION TESTED |  |
| D1.3 | Payment verification | INTEGRATION TESTED |  |
| D1.4 | Payment failure handling | INTEGRATION TESTED |  |
| D1.5 | Payment retries | INTEGRATION TESTED |  |
| D1.6 | Idempotency | INTEGRATION TESTED |  |
| D1.7 | Amount validation | INTEGRATION TESTED |  |
| D1.8 | Currency validation | INTEGRATION TESTED |  |
| D1.9 | Provider response validation | INTEGRATION TESTED |  |
| D1.10 | Order synchronization | INTEGRATION TESTED |  |
| D1.11 | Checkout synchronization | INTEGRATION TESTED |  |
| D1.12 | Refund integration | INTEGRATION TESTED |  |

## D2 Existing Providers

Built in `providers.ts`. Tried by `payments.test.ts`, `providers.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| D2.1 | Mock payment provider | INTEGRATION TESTED | Only in development, refused on a live server |
| D2.2 | Stripe | INTEGRATION TESTED | With `stripe-mock` and a stand-in. Real account: BLOCKED |
| D2.3 | JazzCash | INTEGRATION TESTED | With a stand-in. Addresses of the interface are not confirmed by an official page. Real account: BLOCKED |
| D2.4 | Easypaisa | INTEGRATION TESTED | With a stand-in. No official public documentation. Real account: BLOCKED |
| D2.5 | Bank payment integration | INTEGRATION TESTED | Transfers that staff confirm. No connection to a bank |
| D2.6 | Cash on delivery, added later | INTEGRATION TESTED | Staff book the cash. No other company is involved |

## D3 Payment Security

Built in `payments.ts`, `packages/commerce-stripe/src/index.ts`. Tried by `payments.test.ts`, `providers.test.ts`, `contract.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| D3.1 | Signature verification | INTEGRATION TESTED |  |
| D3.2 | Webhook verification | INTEGRATION TESTED |  |
| D3.3 | Duplicate event handling | INTEGRATION TESTED |  |
| D3.4 | Idempotency | INTEGRATION TESTED |  |
| D3.5 | Provider response validation | INTEGRATION TESTED |  |
| D3.6 | Amount mismatch protection | INTEGRATION TESTED |  |
| D3.7 | Currency mismatch protection | INTEGRATION TESTED |  |
| D3.8 | Payment/order relationship integrity | INTEGRATION TESTED |  |
| D3.9 | Secure credential management | INTEGRATION TESTED |  |

## D4 Provider Verification

Built in `contract.test.ts`. Tried by `providers.test.ts`, `contract.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| D4.1 | Unit testing | LOCALLY TESTED |  |
| D4.2 | Mock integration testing | INTEGRATION TESTED |  |
| D4.3 | Provider sandbox testing | BLOCKED | Needs sandbox accounts, see EXTERNAL_BLOCKERS.md |
| D4.4 | Real-account integration verification | BLOCKED | Needs merchant accounts, see EXTERNAL_BLOCKERS.md |

## D5 Additional Payment Capabilities



| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| D5.1 | PayPal | NOT IMPLEMENTED | Deferred: a plugin like the one for Stripe. Not started without an account to try it with |
| D5.2 | Subscription payments | NOT IMPLEMENTED | Deferred: recurring charges need an agreement with a provider first. Plans and invoices of a hosted service exist, see P4 |
| D5.3 | Invoices | INTEGRATION TESTED | Printable invoice for every order (`invoice.ts`), and monthly invoices of a hosted service (`platform.ts`). No tax filing |
| D5.4 | Additional payment providers | IMPLEMENTED | The interface is documented and four plugins use it |

## E1 Email Infrastructure

Built in `email.ts`. Tried by `email-admin.test.ts`, `staff-reset.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| E1.1 | Email service abstraction | INTEGRATION TESTED |  |
| E1.2 | Email templates | INTEGRATION TESTED |  |
| E1.3 | Template rendering | INTEGRATION TESTED |  |
| E1.4 | Email validation | INTEGRATION TESTED |  |
| E1.5 | Error handling | INTEGRATION TESTED |  |
| E1.6 | Retry behavior | INTEGRATION TESTED |  |
| E1.7 | Delivery status | INTEGRATION TESTED |  |
| E1.8 | Logging | INTEGRATION TESTED |  |

## E2 Existing Providers

Built in `email.ts`, `packages/commerce-smtp/src/index.ts`. Tried by `email-admin.test.ts`, `providers.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| E2.1 | Resend | INTEGRATION TESTED | With a stand-in. Real account: BLOCKED |
| E2.2 | SMTP | INTEGRATION TESTED | With a real SMTP server with encryption and sign-in, on the same machine |

## E3 Commerce Emails

Built in `email.ts`. Tried by `email-admin.test.ts`, `features.test.ts`, `customer.spec.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| E3.1 | Customer registration | INTEGRATION TESTED | The email that confirms the address. No separate greeting |
| E3.2 | Email verification | INTEGRATION TESTED |  |
| E3.3 | Password reset | INTEGRATION TESTED |  |
| E3.4 | Order confirmation | INTEGRATION TESTED |  |
| E3.5 | Payment confirmation | INTEGRATION TESTED | Part of the order confirmation |
| E3.6 | Shipping updates | INTEGRATION TESTED |  |
| E3.7 | Refund notifications | INTEGRATION TESTED |  |
| E3.8 | Staff/admin notifications | INTEGRATION TESTED |  |

## E4 Reliability

Built in `email.ts`, `events.ts`. Tried by `email-admin.test.ts`, `analytics-webhooks-plugins.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| E4.1 | Webhook delivery | INTEGRATION TESTED |  |
| E4.2 | Retry mechanism | INTEGRATION TESTED |  |
| E4.3 | Failed delivery handling | INTEGRATION TESTED |  |
| E4.4 | Duplicate delivery protection | INTEGRATION TESTED |  |
| E4.5 | Delivery logs | INTEGRATION TESTED |  |
| E4.6 | Provider error handling | INTEGRATION TESTED |  |

## F Webhook Infrastructure

Built in `events.ts`. Tried by `analytics-webhooks-plugins.test.ts`, `security.test.ts`, `admin.spec.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| F.1 | Webhook registration | INTEGRATION TESTED |  |
| F.2 | Webhook management | INTEGRATION TESTED |  |
| F.3 | Event definitions | INTEGRATION TESTED |  |
| F.4 | Event dispatching | INTEGRATION TESTED |  |
| F.5 | Signature verification | INTEGRATION TESTED |  |
| F.6 | Retry mechanism | INTEGRATION TESTED |  |
| F.7 | Delivery attempts | INTEGRATION TESTED |  |
| F.8 | Failure tracking | INTEGRATION TESTED |  |
| F.9 | Idempotency | INTEGRATION TESTED |  |
| F.10 | Delivery logs | INTEGRATION TESTED |  |
| F.11 | Webhook security | INTEGRATION TESTED |  |
| F.12 | Tenant isolation | INTEGRATION TESTED |  |

## G Admin Dashboard And Admin Apis

Built in `packages/server/admin/app.js`. Tried by `admin.spec.ts`, `hardening.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| G.1 | Dashboard overview | INTEGRATION TESTED |  |
| G.2 | Product management | INTEGRATION TESTED |  |
| G.3 | Variant management | INTEGRATION TESTED |  |
| G.4 | Category management | INTEGRATION TESTED |  |
| G.5 | Collection management | INTEGRATION TESTED |  |
| G.6 | Inventory management | INTEGRATION TESTED |  |
| G.7 | Order management | INTEGRATION TESTED |  |
| G.8 | Customer management | INTEGRATION TESTED |  |
| G.9 | Staff management | INTEGRATION TESTED |  |
| G.10 | Coupon management | INTEGRATION TESTED |  |
| G.11 | Promotion management | INTEGRATION TESTED |  |
| G.12 | Gift card management | INTEGRATION TESTED |  |
| G.13 | Payment management | INTEGRATION TESTED |  |
| G.14 | Refund management | INTEGRATION TESTED |  |
| G.15 | Shipping management | INTEGRATION TESTED |  |
| G.16 | Tax management | INTEGRATION TESTED |  |
| G.17 | Analytics | INTEGRATION TESTED |  |
| G.18 | Webhook management | INTEGRATION TESTED |  |
| G.19 | API-key management | INTEGRATION TESTED |  |
| G.20 | Store settings | INTEGRATION TESTED |  |
| G.21 | Permission-aware access | INTEGRATION TESTED |  |

## H1 Framework-Independent TypeScript SDK

Built in `packages/commerce/src/index.ts`. Tried by `integration.test.ts`, `commerce.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| H1.1 | Client initialization | INTEGRATION TESTED |  |
| H1.2 | Configuration | INTEGRATION TESTED |  |
| H1.3 | Authentication | INTEGRATION TESTED |  |
| H1.4 | Type safety | INTEGRATION TESTED | Every answer in the tests is compared with the types, through `openapi.json` |
| H1.5 | API methods | INTEGRATION TESTED |  |
| H1.6 | Error handling | INTEGRATION TESTED |  |
| H1.7 | Request handling | INTEGRATION TESTED |  |
| H1.8 | Response handling | INTEGRATION TESTED |  |
| H1.9 | Pagination | INTEGRATION TESTED |  |
| H1.10 | Retry behavior | INTEGRATION TESTED |  |
| H1.11 | API compatibility | INTEGRATION TESTED |  |
| H1.12 | Documentation | INTEGRATION TESTED |  |

## H2 React SDK

Built in `packages/commerce-react/src/hooks.ts`. Tried by `hooks.test.tsx`, `stores.spec.ts`, `check-starters.mjs`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| H2.1 | React integration | LOCALLY TESTED |  |
| H2.2 | Hooks | LOCALLY TESTED |  |
| H2.3 | Providers | LOCALLY TESTED |  |
| H2.4 | Context | LOCALLY TESTED |  |
| H2.5 | Cart integration | LOCALLY TESTED |  |
| H2.6 | Product integration | LOCALLY TESTED |  |
| H2.7 | Checkout integration | LOCALLY TESTED |  |
| H2.8 | Authentication integration | LOCALLY TESTED |  |
| H2.9 | Loading states | LOCALLY TESTED |  |
| H2.10 | Error states | LOCALLY TESTED |  |
| H2.11 | Type safety | LOCALLY TESTED |  |

## H3 Next.js Integration

Built in `packages/commerce-next/src/server.ts`. Tried by `next.test.ts`, `stores.spec.ts`, `check-boundaries.mjs`, `check-starters.mjs`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| H3.1 | App Router compatibility | LOCALLY TESTED |  |
| H3.2 | Server-side integration | LOCALLY TESTED |  |
| H3.3 | Client-side integration | LOCALLY TESTED |  |
| H3.4 | Server/client boundaries | LOCALLY TESTED |  |
| H3.5 | Secure environment variables | LOCALLY TESTED |  |
| H3.6 | API routes where required | LOCALLY TESTED |  |
| H3.7 | Caching behavior | LOCALLY TESTED |  |
| H3.8 | Authentication handling | LOCALLY TESTED |  |
| H3.9 | Example applications | LOCALLY TESTED |  |

## H4 SDK Quality

Built in `packages/commerce/src/index.ts`. Tried by `check-packages.mjs`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| H4.1 | Consistent API design | LOCALLY TESTED |  |
| H4.2 | Predictable naming | LOCALLY TESTED |  |
| H4.3 | Strong TypeScript types | LOCALLY TESTED |  |
| H4.4 | Useful error messages | LOCALLY TESTED |  |
| H4.5 | No unnecessary abstraction | IMPLEMENTED | A judgement, not a test |
| H4.6 | Version compatibility | IMPLEMENTED | All packages have the same version. Nobody has used two versions together yet |
| H4.7 | Proper package exports | LOCALLY TESTED |  |
| H4.8 | Tree-shaking compatibility where applicable | LOCALLY TESTED |  |

## I Storefronts And Examples

Built in `examples/nextjs-store/package.json`. Tried by `stores.spec.ts`, `customer.spec.ts`, `card.spec.ts`, `check-starters.mjs`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| I.1 | Product listing | LOCALLY TESTED |  |
| I.2 | Product details | LOCALLY TESTED |  |
| I.3 | Variants | LOCALLY TESTED |  |
| I.4 | Categories | LOCALLY TESTED |  |
| I.5 | Search | LOCALLY TESTED |  |
| I.6 | Cart | LOCALLY TESTED |  |
| I.7 | Cart updates | LOCALLY TESTED |  |
| I.8 | Checkout | LOCALLY TESTED |  |
| I.9 | Payment flow | LOCALLY TESTED |  |
| I.10 | Customer authentication | LOCALLY TESTED |  |
| I.11 | Order history | LOCALLY TESTED |  |
| I.12 | Responsive design | LOCALLY TESTED |  |
| I.13 | Error states | LOCALLY TESTED |  |
| I.14 | Loading states | LOCALLY TESTED |  |
| I.15 | Empty states | LOCALLY TESTED |  |

## J Plugin And Extension System

Built in `plugins.ts`. Tried by `analytics-webhooks-plugins.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| J.1 | Plugin registration | INTEGRATION TESTED |  |
| J.2 | Plugin lifecycle | INTEGRATION TESTED |  |
| J.3 | Plugin configuration | INTEGRATION TESTED |  |
| J.4 | Extension points | INTEGRATION TESTED |  |
| J.5 | Event hooks | INTEGRATION TESTED |  |
| J.6 | Plugin isolation | PARTIALLY IMPLEMENTED | Permissions, time limits and caught errors. Plugins run in the process of the server, so a hostile one could do anything |
| J.7 | Error handling | INTEGRATION TESTED |  |
| J.8 | Version compatibility | PARTIALLY IMPLEMENTED | A plugin names its own version. It cannot say which server it needs, except through npm |
| J.9 | Security boundaries | PARTIALLY IMPLEMENTED | See plugin isolation |
| J.10 | Payment providers | INTEGRATION TESTED |  |
| J.11 | Shipping providers | INTEGRATION TESTED |  |
| J.12 | Tax providers | INTEGRATION TESTED |  |
| J.13 | Email providers | INTEGRATION TESTED |  |
| J.14 | Search providers | INTEGRATION TESTED |  |
| J.15 | Analytics providers | INTEGRATION TESTED | A plugin that listens to events |
| J.16 | Custom business functionality | INTEGRATION TESTED |  |

## K Database And Data Integrity

Built in `packages/server/migrations/001_init.sql`. Tried by `integration.test.ts`, `audit.test.ts`, `upgrade.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| K.1 | Primary keys | INTEGRATION TESTED |  |
| K.2 | Foreign keys | INTEGRATION TESTED |  |
| K.3 | Composite relationships | INTEGRATION TESTED |  |
| K.4 | Unique constraints | INTEGRATION TESTED |  |
| K.5 | Check constraints | INTEGRATION TESTED |  |
| K.6 | Nullable fields | INTEGRATION TESTED |  |
| K.7 | Cascading behavior | INTEGRATION TESTED |  |
| K.8 | Transaction boundaries | INTEGRATION TESTED |  |
| K.9 | Data consistency | INTEGRATION TESTED |  |
| K.10 | Tenant isolation | INTEGRATION TESTED | Foreign keys with the store, and a test that tries every route with ids of another store. No row-level security |
| K.11 | Indexes | INTEGRATION TESTED |  |
| K.12 | Query performance | INTEGRATION TESTED | `load-test.mjs`, see TESTING.md |
| K.13 | Migration ordering | INTEGRATION TESTED |  |
| K.14 | Migration rollback strategy | IMPLEMENTED | Forward only, in one transaction. Going back means restoring the backup; each newer file says how its change is taken back by hand |
| K.15 | Payment/order/checkout relationships | INTEGRATION TESTED |  |
| K.16 | Inventory concurrency | INTEGRATION TESTED |  |
| K.17 | Cart consistency | INTEGRATION TESTED |  |
| K.18 | Refund consistency | INTEGRATION TESTED |  |
| K.19 | Digital download isolation | INTEGRATION TESTED |  |
| K.20 | Store/tenant relationships | INTEGRATION TESTED |  |
| K.21 | Customer and staff ownership | INTEGRATION TESTED |  |

## L1 Docker

Built in `Dockerfile`, `docker-compose.yml`. Tried by `docker-smoke.mjs`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| L1.1 | Dockerfiles | EXTERNALLY VERIFIED |  |
| L1.2 | Docker Compose | EXTERNALLY VERIFIED |  |
| L1.3 | Environment configuration | EXTERNALLY VERIFIED |  |
| L1.4 | Health checks | EXTERNALLY VERIFIED |  |
| L1.5 | Service dependencies | EXTERNALLY VERIFIED |  |
| L1.6 | Persistent storage | EXTERNALLY VERIFIED |  |
| L1.7 | Database startup | EXTERNALLY VERIFIED |  |
| L1.8 | Production configuration | EXTERNALLY VERIFIED |  |
| L1.9 | Container security | EXTERNALLY VERIFIED |  |

## L2 Configuration

Built in `cli.ts`. Tried by `cli.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| L2.1 | Environment variable validation | INTEGRATION TESTED |  |
| L2.2 | Development configuration | INTEGRATION TESTED |  |
| L2.3 | Test configuration | INTEGRATION TESTED |  |
| L2.4 | Production configuration | INTEGRATION TESTED |  |
| L2.5 | Secret management | IMPLEMENTED | Environment variables. A check searches the repository and the browser files for secrets |
| L2.6 | Safe defaults | INTEGRATION TESTED |  |

## L3 Backups

Built in `deploy/backup.sh`, `deploy/restore.sh`. Tried by `backup.test.ts`, `docker-smoke.mjs`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| L3.1 | Local backup | INTEGRATION TESTED |  |
| L3.2 | Backup validation | INTEGRATION TESTED |  |
| L3.3 | PostgreSQL compatibility | INTEGRATION TESTED |  |
| L3.4 | Restore procedure | INTEGRATION TESTED |  |
| L3.5 | Restore testing | INTEGRATION TESTED |  |
| L3.6 | Offsite backup configuration | INTEGRATION TESTED | `deploy/offsite.sh`, with an S3 service on the same machine. A real storage account is the owner's |
| L3.7 | Failure reporting | INTEGRATION TESTED |  |

## L4 Deployment Readiness

Built in `app.ts`, `metrics.ts`. Tried by `crash.test.ts`, `features.test.ts`, `docker-smoke.mjs`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| L4.1 | Production build | INTEGRATION TESTED |  |
| L4.2 | Health endpoints | INTEGRATION TESTED |  |
| L4.3 | Logging | INTEGRATION TESTED |  |
| L4.4 | Monitoring integration points | INTEGRATION TESTED |  |
| L4.5 | Graceful shutdown | INTEGRATION TESTED |  |
| L4.6 | Error reporting | INTEGRATION TESTED |  |
| L4.7 | Resource configuration | IMPLEMENTED | Connections, request limits and bodies can be set. Container limits are left to the operator |
| L4.8 | Database migrations | INTEGRATION TESTED |  |
| L4.9 | Rollback documentation | IMPLEMENTED | `DEPLOYMENT.md`, `DATABASE.md` |

## M Npm Package Ecosystem

Built in `scripts/check-packages.mjs`. Tried by `check-packages.mjs`, `check-starters.mjs`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| M.1 | Core server package | LOCALLY TESTED |  |
| M.2 | TypeScript SDK | LOCALLY TESTED |  |
| M.3 | React SDK | LOCALLY TESTED |  |
| M.4 | Next.js integration | LOCALLY TESTED |  |
| M.5 | Payment adapters | LOCALLY TESTED |  |
| M.6 | Email integrations | LOCALLY TESTED |  |
| M.7 | Plugin packages | LOCALLY TESTED |  |
| M.8 | Shared types | LOCALLY TESTED |  |
| M.9 | Correct package names | LOCALLY TESTED |  |
| M.10 | Correct package exports | LOCALLY TESTED |  |
| M.11 | ESM compatibility | LOCALLY TESTED |  |
| M.12 | CommonJS compatibility where required | LOCALLY TESTED | `require()` works with Node.js 22. There are no separate CommonJS files |
| M.13 | Type declarations | LOCALLY TESTED |  |
| M.14 | Build outputs | LOCALLY TESTED |  |
| M.15 | Package dependencies | LOCALLY TESTED |  |
| M.16 | Peer dependencies | LOCALLY TESTED |  |
| M.17 | Version consistency | LOCALLY TESTED |  |
| M.18 | README files | LOCALLY TESTED |  |
| M.19 | License files | LOCALLY TESTED |  |
| M.20 | Package metadata | LOCALLY TESTED |  |
| M.21 | Clean package installation | LOCALLY TESTED |  |

## N Cli And Project Generator

Built in `packages/create-xevnox-app/bin/create-xevnox-app.js`. Tried by `create.test.ts`, `check-starters.mjs`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| N.1 | Ask for project configuration | LOCALLY TESTED |  |
| N.2 | Generate the appropriate project | LOCALLY TESTED |  |
| N.3 | Support available starter templates | LOCALLY TESTED |  |
| N.4 | Install the required dependencies | LOCALLY TESTED |  |
| N.5 | Configure XEVNOX SDK integration | LOCALLY TESTED |  |
| N.6 | Generate safe environment templates | LOCALLY TESTED |  |
| N.7 | Explain required credentials | LOCALLY TESTED |  |
| N.8 | Provide database setup instructions | LOCALLY TESTED |  |
| N.9 | Provide development commands | LOCALLY TESTED |  |
| N.10 | Validate the generated project | PARTIALLY IMPLEMENTED | The program reports a failed installation, and `doctor` and `build` check the rest. It does not build the project by itself, because that needs the database first |
| N.11 | Provide clear error messages | LOCALLY TESTED |  |
| N.12 | Basic storefront | LOCALLY TESTED |  |
| N.13 | React storefront | LOCALLY TESTED |  |
| N.14 | Next.js storefront | LOCALLY TESTED |  |
| N.15 | Custom frontend with TypeScript SDK | LOCALLY TESTED |  |

## O1 Documentation

Built in `README.md`. Tried by `check-docs.mjs`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| O1.1 | Getting started | IMPLEMENTED |  |
| O1.2 | Installation | IMPLEMENTED |  |
| O1.3 | Architecture overview | IMPLEMENTED |  |
| O1.4 | API reference | LOCALLY TESTED | Routes, permissions and types are compared with the source |
| O1.5 | SDK reference | IMPLEMENTED |  |
| O1.6 | React integration | IMPLEMENTED |  |
| O1.7 | Next.js integration | IMPLEMENTED |  |
| O1.8 | Payment integration | IMPLEMENTED |  |
| O1.9 | Authentication | IMPLEMENTED |  |
| O1.10 | Cart and checkout | IMPLEMENTED |  |
| O1.11 | Product management | IMPLEMENTED |  |
| O1.12 | Order management | IMPLEMENTED |  |
| O1.13 | Admin integration | IMPLEMENTED |  |
| O1.14 | Plugin development | IMPLEMENTED |  |
| O1.15 | Deployment | IMPLEMENTED |  |
| O1.16 | Troubleshooting | IMPLEMENTED |  |
| O1.17 | Error reference | IMPLEMENTED |  |
| O1.18 | Migration guide | IMPLEMENTED | The part "Update" in `RELEASE_NOTES.md` |

## O2 AI-Readable Documentation

Built in `scripts/llms.mjs`, `scripts/openapi.mjs`. Tried by `check-docs.mjs`, `helpers.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| O2.1 | Clear Markdown documentation | LOCALLY TESTED |  |
| O2.2 | Structured API references | LOCALLY TESTED |  |
| O2.3 | Copyable examples | LOCALLY TESTED |  |
| O2.4 | Exact package names | LOCALLY TESTED |  |
| O2.5 | Exact imports | LOCALLY TESTED |  |
| O2.6 | Required environment variables | LOCALLY TESTED |  |
| O2.7 | Request/response examples | IMPLEMENTED | In the guides, and as types in `openapi.json` |
| O2.8 | Error examples | LOCALLY TESTED |  |
| O2.9 | Integration workflows | LOCALLY TESTED |  |
| O2.10 | Version compatibility information | IMPLEMENTED | The files are inside the package, so they belong to the installed version |
| O2.11 | llms.txt | LOCALLY TESTED |  |
| O2.12 | llms-full.txt where practical | LOCALLY TESTED |  |
| O2.13 | AI integration guides | LOCALLY TESTED |  |
| O2.14 | Claude-oriented instructions | LOCALLY TESTED |  |
| O2.15 | Machine-readable API descriptions | LOCALLY TESTED |  |
| O2.16 | OpenAPI specifications where suitable | LOCALLY TESTED |  |

## O3 AI Integration Workflows

Built in `llms.txt`, `docs/guide/ai-assistants.md`. Tried by `acceptance.mjs`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| O3.1 | Understand XEVNOX | LOCALLY TESTED |  |
| O3.2 | Discover available modules | LOCALLY TESTED |  |
| O3.3 | Identify the correct package | LOCALLY TESTED |  |
| O3.4 | Understand the required configuration | LOCALLY TESTED |  |
| O3.5 | Generate a working integration | LOCALLY TESTED |  |
| O3.6 | Use existing APIs | LOCALLY TESTED |  |
| O3.7 | Handle errors correctly | LOCALLY TESTED |  |
| O3.8 | Test the implementation | LOCALLY TESTED |  |
| O3.9 | Avoid reimplementing existing backend functionality | LOCALLY TESTED |  |

## O4 Developer Efficiency Benchmark

Built in `benchmark/TASK.md`. Tried by `acceptance.mjs`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| O4.1 | Development time | LOCALLY TESTED |  |
| O4.2 | AI token/context consumption where measurable | LOCALLY TESTED |  |
| O4.3 | Number of implementation steps | LOCALLY TESTED |  |
| O4.4 | Number of generated backend components | LOCALLY TESTED |  |
| O4.5 | Integration errors | LOCALLY TESTED |  |
| O4.6 | Debugging effort | LOCALLY TESTED |  |
| O4.7 | Functional completeness | LOCALLY TESTED |  |
| O4.8 | Test results | LOCALLY TESTED |  |

## P1 Store Provisioning

Built in `platform.ts`. Tried by `platform.test.ts`, `platform.spec.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| P1.1 | Create store | INTEGRATION TESTED |  |
| P1.2 | Configure store | INTEGRATION TESTED |  |
| P1.3 | Store identification | INTEGRATION TESTED |  |
| P1.4 | Store lifecycle | PARTIALLY IMPLEMENTED | Created, suspended, brought back. Deleting a store for good is not offered |
| P1.5 | Store settings | INTEGRATION TESTED |  |

## P2 Multi-Tenancy

Built in `platform.ts`, `app.ts`. Tried by `platform.test.ts`, `security.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| P2.1 | Tenant isolation | INTEGRATION TESTED |  |
| P2.2 | Store-level data separation | INTEGRATION TESTED |  |
| P2.3 | Tenant-aware APIs | INTEGRATION TESTED |  |
| P2.4 | Tenant-aware authorization | INTEGRATION TESTED |  |
| P2.5 | Tenant-aware storage | PARTIALLY IMPLEMENTED | Uploads are counted per store and sold files checked per store. All lie in one folder or bucket, and pictures of products are public |
| P2.6 | Cross-tenant protection | INTEGRATION TESTED |  |

## P3 Infrastructure Management

Built in `docs/operate/hosted.md`. Tried by `platform.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| P3.1 | Store provisioning | INTEGRATION TESTED |  |
| P3.2 | Database provisioning strategy | IMPLEMENTED | One shared database; a second server for a customer who needs their own. Nothing places stores automatically |
| P3.3 | Deployment strategy | IMPLEMENTED | One server or several with one database, see `DEPLOYMENT.md` |
| P3.4 | Environment configuration | IMPLEMENTED |  |
| P3.5 | Health monitoring | INTEGRATION TESTED | `/metrics`, and the overview of the platform |
| P3.6 | Resource management | PARTIALLY IMPLEMENTED | Limits of a plan. No limits on computing time per store |

## P4 Usage and Billing

Built in `platform.ts`, `012_platform.sql`. Tried by `platform.test.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| P4.1 | Usage metering | INTEGRATION TESTED |  |
| P4.2 | API usage | INTEGRATION TESTED |  |
| P4.3 | Storage usage | INTEGRATION TESTED |  |
| P4.4 | Plan management | INTEGRATION TESTED |  |
| P4.5 | Billing architecture | PARTIALLY IMPLEMENTED | Invoices, due dates and suspension. Collecting money is BLOCKED by a merchant account with recurring payments |
| P4.6 | Subscription lifecycle | INTEGRATION TESTED |  |
| P4.7 | Usage limits | INTEGRATION TESTED |  |

## P5 Platform Administration

Built in `platform-routes.ts`, `packages/server/admin/platform.js`. Tried by `platform.test.ts`, `platform.spec.ts`.

| Id | Requirement | Status | Note |
| --- | --- | --- | --- |
| P5.1 | Platform admin | PARTIALLY IMPLEMENTED | One token for all operators. No personal logins and no second step |
| P5.2 | Store administration | INTEGRATION TESTED |  |
| P5.3 | Account management | INTEGRATION TESTED |  |
| P5.4 | Usage overview | INTEGRATION TESTED |  |
| P5.5 | Billing overview | INTEGRATION TESTED |  |
| P5.6 | System health | INTEGRATION TESTED |  |
