<!-- Made by scripts/reference.mjs from the comments in the source. Change them there. -->
# SDK for your own servers

Every method of `createAdmin()` from `@xevnox/commerce/admin`. It needs a secret key, so it never belongs in a browser. Start with the [guide](../admin/sdk.md). Which permission each call needs is in the [HTTP API](../../API_DOCUMENTATION.md). `Paging` is `{ limit?: number; offset?: number }`.

## products

### products.list

Products of every status, with the same filters as the shop and `status`.

```typescript
products.list(query: ProductQuery & { status?: Product["status"] } = {}): Promise<Page<AdminProduct>>
```

Types: [ProductQuery](types.md#productquery), [Product](types.md#product), [Page](types.md#page), [AdminProduct](types.md#adminproduct)

### products.get

One product of any status, with the stock and the files of its variants.

```typescript
products.get(idOrSlug: string): Promise<AdminProduct>
```

Types: [AdminProduct](types.md#adminproduct)

### products.create

Creates a product with at least one variant. Without `status: "active"` it is a draft that nobody sees.

```typescript
products.create(body: NewProduct): Promise<AdminProduct>
```

Types: [NewProduct](types.md#newproduct), [AdminProduct](types.md#adminproduct)

### products.update

Changes the given fields. Variants have methods of their own.

```typescript
products.update(productId: string, body: Partial<Omit<NewProduct, "variants" | "kind">>): Promise<AdminProduct>
```

Types: [NewProduct](types.md#newproduct), [AdminProduct](types.md#adminproduct)

### products.remove

Only for products nobody has ordered. Throws CONFLICT otherwise: set status "archived" instead.

```typescript
products.remove(productId: string): Promise<{ ok: true }>
```

### products.addVariant

Adds a variant, for example another size.

```typescript
products.addVariant(productId: string, body: NewVariant): Promise<AdminProduct>
```

Types: [NewVariant](types.md#newvariant), [AdminProduct](types.md#adminproduct)

### products.updateVariant

Set active: false to stop selling a variant. Variants are kept because past orders refer to them.

```typescript
products.updateVariant(variantId: string, body: Partial<Omit<NewVariant, "stock">> & { active?: boolean }): Promise<AdminProduct>
```

Types: [NewVariant](types.md#newvariant), [AdminProduct](types.md#adminproduct)

### products.addFile

Adds a file (up to 50 MB) to a variant of a digital product. Buyers get their own download links.

```typescript
products.addFile(variantId: string, filename: string, file: Uint8Array | Blob): Promise<{ id: string; filename: string; size: number }>
```

### products.removeFile

Removes a file. Customers who bought it can no longer download it.

```typescript
products.removeFile(fileId: string): Promise<{ ok: true }>
```

## media

### media.upload

Uploads a PNG, JPEG, GIF or WebP image (up to 5 MB) and returns its URL for product images.

```typescript
media.upload(image: Uint8Array | Blob): Promise<{ url: string }>
```

## emails

### emails.list

What was sent to whom. The contents are not kept.

```typescript
emails.list(query: Paging & { status?: EmailRecord["status"]; search?: string } = {}): Promise<EmailRecord[]>
```

Types: [EmailRecord](types.md#emailrecord)

## categories

### categories.list

All of them, also empty ones. The counts include drafts.

```typescript
categories.list(): Promise<Category[]>
```

Types: [Category](types.md#category)

### categories.create

Creates a category, with `parentId` below another one.

```typescript
categories.create(body: NewCategory): Promise<{ id: string }>
```

Types: [NewCategory](types.md#newcategory)

### categories.update

A new name reaches the products and discounts of the category by itself.

```typescript
categories.update(categoryId: string, body: Partial<NewCategory>): Promise<{ ok: true }>
```

Types: [NewCategory](types.md#newcategory)

### categories.remove

Only when no product, discount or other category uses it.

```typescript
categories.remove(categoryId: string): Promise<{ ok: true }>
```

## collections

### collections.list

All collections, also inactive ones, with the ids of their products.

```typescript
collections.list(): Promise<(Collection & { active: boolean; position: number; productIds: string[] })[]>
```

Types: [Collection](types.md#collection)

### collections.create

Creates an empty collection. Fill it with `setProducts`.

```typescript
collections.create(body: NewCollection): Promise<{ id: string }>
```

Types: [NewCollection](types.md#newcollection)

### collections.update

Changes the given fields of a collection.

```typescript
collections.update(collectionId: string, body: Partial<NewCollection>): Promise<{ ok: true }>
```

Types: [NewCollection](types.md#newcollection)

### collections.setProducts

Replaces all products of the collection. Their order here is their order in the shop.

```typescript
collections.setProducts(collectionId: string, productIds: string[]): Promise<{ ok: true }>
```

### collections.remove

Deletes the collection. Its products stay.

```typescript
collections.remove(collectionId: string): Promise<{ ok: true }>
```

## inventory

### inventory.adjust

Adds to the stock, or takes away with a negative `delta`. The reason is kept in the history.

```typescript
inventory.adjust(
  variantId: string,
  body: { delta: number; reason: string; locationId?: string },
): Promise<{ variantId: string; productId: string; sku: string; onHand: number; reserved: number; available: number }>
```

### inventory.history

Every change of the stock with its reason, newest first.

```typescript
inventory.history(
  variantId: string,
  query: Paging = {},
): Promise<{ delta: number; reason: string; reference: string | null; location: string | null; createdAt: string }[]>
```

### inventory.levels

How many are in each location.

```typescript
inventory.levels(variantId: string): Promise<{ locationId: string; name: string; onHand: number }[]>
```

### inventory.transfer

Moves stock from one location to another.

```typescript
inventory.transfer(body: {
  variantId: string;
  from: string;
  to: string;
  quantity: number;
}): Promise<{ locationId: string; name: string; onHand: number }[]>
```

## locations

### locations.list

The places where stock is kept.

```typescript
locations.list(): Promise<Location[]>
```

Types: [Location](types.md#location)

### locations.create

Adds a location, for example a second warehouse.

```typescript
locations.create(body: {
  name: string;
  address?: Record<string, string>;
  priority?: number;
  active?: boolean;
}): Promise<{ id: string }>
```

### locations.update

Changes the given fields of a location.

```typescript
locations.update(
  locationId: string,
  body: { name?: string; address?: Record<string, string>; priority?: number; active?: boolean },
): Promise<{ ok: true }>
```

## discounts

### discounts.list

All coupons and automatic promotions.

```typescript
discounts.list(): Promise<Discount[]>
```

Types: [Discount](types.md#discount)

### discounts.create

Creates a coupon with a `code`, or a promotion with `automatic: true` and a `title`.

```typescript
discounts.create(body: NewDiscount): Promise<{ id: string }>
```

Types: [NewDiscount](types.md#newdiscount)

### discounts.update

Changes the given fields. Code and type stay as they are.

```typescript
discounts.update(discountId: string, body: Partial<Omit<NewDiscount, "code" | "automatic" | "type">>): Promise<{ ok: true }>
```

Types: [NewDiscount](types.md#newdiscount)

### discounts.remove

Only for promotions that were never used. Throws CONFLICT otherwise: set active to false instead.

```typescript
discounts.remove(discountId: string): Promise<{ ok: true }>
```

## reviews

### reviews.list

Reviews of every status.

```typescript
reviews.list(query: Paging & { status?: AdminReview["status"] } = {}): Promise<AdminReview[]>
```

Types: [AdminReview](types.md#adminreview)

### reviews.update

Approves or rejects a review, or answers it in public with `reply`.

```typescript
reviews.update(reviewId: string, body: { status?: "approved" | "rejected"; reply?: string | null }): Promise<AdminReview>
```

Types: [AdminReview](types.md#adminreview)

## orders

### orders.list

Orders, newest first. `search` looks at the order number, the tracking number, the email and the name.

```typescript
orders.list(
  query: Paging & {
    status?: Order["status"];
    fulfillment?: Order["fulfillmentStatus"];
    payment?: Order["paymentStatus"];
    search?: string;
  } = {},
): Promise<Order[]>
```

Types: [Order](types.md#order)

### orders.get

One order with its items, payments and shipment.

```typescript
orders.get(orderId: string): Promise<Order>
```

Types: [Order](types.md#order)

### orders.update

Status "cancelled" refunds whatever was paid. A cash on delivery parcel that was refused can be cancelled once it is marked as returned. The order stays "cancelling" until the refund is confirmed, then its stock is returned.

```typescript
orders.update(
  orderId: string,
  body: { status?: "processing" | "cancelled"; fulfillmentStatus?: "shipped" | "delivered"; trackingNumber?: string; reason?: string },
): Promise<Order>
```

Types: [Order](types.md#order)

### orders.ship

Marks the order as shipped and emails the customer, with the tracking link if there is one.

```typescript
orders.ship(orderId: string, body: { carrier?: string; trackingNumber?: string; trackingUrl?: string } = {}): Promise<Order>
```

Types: [Order](types.md#order)

### orders.updateShipment

Reports what became of the parcel, or corrects the tracking details.

```typescript
orders.updateShipment(
  orderId: string,
  body: { status?: "in_transit" | "delivered" | "returned"; carrier?: string; trackingNumber?: string; trackingUrl?: string },
): Promise<Order>
```

Types: [Order](types.md#order)

### orders.refund

Gives back part or all of an order. The provider payment is used first and gift cards after it, unless you name a payment.

```typescript
orders.refund(
  orderId: string,
  body: { amount: number; reason?: string; paymentId?: string },
  idempotencyKey: string,
): Promise<RefundResult>
```

Types: [RefundResult](types.md#refundresult)

### orders.collectCash

The cash of a cash on delivery order has arrived. `amount` must be what was due. Repeating it changes nothing.

```typescript
orders.collectCash(orderId: string, body: { amount: number; reference?: string; note?: string }): Promise<Order>
```

Types: [Order](types.md#order)

### orders.addNote

A note for staff. Customers never see it.

```typescript
orders.addNote(orderId: string, body: string): Promise<{ id: string; author: string; body: string; createdAt: string }>
```

### orders.timeline

Everything that happened to the order, and who did it.

```typescript
orders.timeline(orderId: string): Promise<{ at: string; kind: string; actor: string; data: Record<string, unknown> }[]>
```

### orders.invoice

A printable page as HTML text.

```typescript
orders.invoice(orderId: string): Promise<string>
```

## returns

### returns.list

Returns, newest first.

```typescript
returns.list(query: Paging & { status?: Return["status"]; orderId?: string } = {}): Promise<Return[]>
```

Types: [Return](types.md#return)

### returns.get

One return with the refund that is suggested for it.

```typescript
returns.get(returnId: string): Promise<AdminReturn>
```

Types: [AdminReturn](types.md#adminreturn)

### returns.create

For a customer who asks by phone. Staff are not bound to the return window.

```typescript
returns.create(orderId: string, body: ReturnInput): Promise<AdminReturn>
```

Types: [ReturnInput](types.md#returninput), [AdminReturn](types.md#adminreturn)

### returns.decide

Approves or rejects a return. The customer gets an email.

```typescript
returns.decide(returnId: string, body: { decision: "approved" | "rejected"; note?: string }): Promise<AdminReturn>
```

Types: [AdminReturn](types.md#adminreturn)

### returns.receive

restock lists the orderItemIds that can be sold again.

```typescript
returns.receive(returnId: string, body: { restock?: string[]; note?: string } = {}): Promise<AdminReturn>
```

Types: [AdminReturn](types.md#adminreturn)

### returns.refund

Without an amount the customer gets what the items cost after discounts and with tax, or what is left to refund. Shipping is not included. Zero closes the return without paying, for example when the order was refunded already. `refund` is null then.

```typescript
returns.refund(
  returnId: string,
  body: { amount?: number } = {},
): Promise<{ return: AdminReturn; refund: RefundResult | null; order: Order }>
```

Types: [AdminReturn](types.md#adminreturn), [RefundResult](types.md#refundresult), [Order](types.md#order)

## payments

### payments.list

Payments of every provider. Gift cards that paid a part are in it too.

```typescript
payments.list(query: Paging & { status?: PaymentStatus; provider?: string; search?: string } = {}): Promise<PaymentRecord[]>
```

Types: [PaymentStatus](types.md#paymentstatus), [PaymentRecord](types.md#paymentrecord)

### payments.get

One payment with its refunds and every message from the provider.

```typescript
payments.get(paymentId: string): Promise<PaymentDetails>
```

Types: [PaymentDetails](types.md#paymentdetails)

### payments.sync

Asks the provider for the state of this payment right now.

```typescript
payments.sync(paymentId: string): Promise<PaymentDetails>
```

Types: [PaymentDetails](types.md#paymentdetails)

### payments.refund

Status "pending" means it is on its way. The server continues by itself and sends payment.refunded when it is done.

```typescript
payments.refund(
  paymentId: string,
  body: { amount: number; reason?: string },
  idempotencyKey: string,
): Promise<{ id: string; amount: number; status: RefundStatus; refunds: RefundPart[] }>
```

Types: [RefundStatus](types.md#refundstatus), [RefundPart](types.md#refundpart)

### payments.events

Messages from payment providers, and what became of them.

```typescript
payments.events(query: Paging & { status?: PaymentEvent["status"] } = {}): Promise<PaymentEvent[]>
```

Types: [PaymentEvent](types.md#paymentevent)

## refunds

### refunds.list

Refunds of every provider. `status: "pending"` finds those that wait for the provider or for staff.

```typescript
refunds.list(query: Paging & { status?: RefundStatus } = {}): Promise<RefundRecord[]>
```

Types: [RefundStatus](types.md#refundstatus), [RefundRecord](types.md#refundrecord)

### refunds.payout

Records that staff sent the money by hand, or could not. For providers without a refund API.

```typescript
refunds.payout(
  refundId: string,
  body: { status: "succeeded" | "failed"; bankReference?: string; note?: string },
): Promise<{ ok: true }>
```

## transfers

### transfers.list

`search` looks at the reference, the bank's reference and the email.

```typescript
transfers.list(
  query: Paging & { direction?: Transfer["direction"]; status?: Transfer["status"]; search?: string } = {},
): Promise<Transfer[]>
```

Types: [Transfer](types.md#transfer)

### transfers.confirm

The money is on your account. The amount must be exactly the amount of the payment, and a bank reference works only once. This also works after the checkout has ended. The order is then created if the goods are still there, otherwise the money goes back.

```typescript
transfers.confirm(ref: string, body: { amount: number; bankReference: string; note?: string }): Promise<{ ok: true }>
```

### transfers.reject

The money did not come, or not as it should. The customer's checkout can end then.

```typescript
transfers.reject(ref: string, body: { note: string }): Promise<{ ok: true }>
```

## reconciliation

### reconciliation.list

Past comparisons with the providers.

```typescript
reconciliation.list(query: Paging = {}): Promise<ReconciliationRun[]>
```

Types: [ReconciliationRun](types.md#reconciliationrun)

### reconciliation.get

One comparison with every difference it found.

```typescript
reconciliation.get(runId: string): Promise<ReconciliationRun & { issues: ReconciliationIssue[] }>
```

Types: [ReconciliationRun](types.md#reconciliationrun), [ReconciliationIssue](types.md#reconciliationissue)

### reconciliation.run

Compares every payment and refund of the period with the provider.

```typescript
reconciliation.run(body: { provider: string; from: string; to: string }): Promise<ReconciliationRun & { issues: ReconciliationIssue[] }>
```

Types: [ReconciliationRun](types.md#reconciliationrun), [ReconciliationIssue](types.md#reconciliationissue)

### reconciliation.issues

Differences from all comparisons. `status: "open"` are those that nobody has settled.

```typescript
reconciliation.issues(query: Paging & { status?: ReconciliationIssue["status"] } = {}): Promise<ReconciliationIssue[]>
```

Types: [ReconciliationIssue](types.md#reconciliationissue)

### reconciliation.resolve

Marks a difference as settled, with a note about how.

```typescript
reconciliation.resolve(issueId: string, body: { note: string }): Promise<{ ok: true }>
```

## giftCards

### giftCards.list

Gift cards with their balance. Codes are never shown, only their last four characters.

```typescript
giftCards.list(query: Paging & { status?: AdminGiftCard["status"]; search?: string } = {}): Promise<AdminGiftCard[]>
```

Types: [AdminGiftCard](types.md#admingiftcard)

### giftCards.get

One card with its ledger.

```typescript
giftCards.get(giftCardId: string): Promise<AdminGiftCardDetails>
```

Types: [AdminGiftCardDetails](types.md#admingiftcarddetails)

### giftCards.create

The codes are returned only here. The server keeps nothing but their hashes.

```typescript
giftCards.create(body: NewGiftCard): Promise<{ id: string; code: string; hint: string; expiresAt: string | null }[]>
```

Types: [NewGiftCard](types.md#newgiftcard)

### giftCards.update

"cancelled" removes the balance for good. "disabled" can be undone.

```typescript
giftCards.update(
  giftCardId: string,
  body: { status?: "active" | "disabled" | "cancelled"; expiresAt?: string | null; note?: string },
): Promise<AdminGiftCardDetails>
```

Types: [AdminGiftCardDetails](types.md#admingiftcarddetails)

### giftCards.adjust

Adds to the balance or takes from it. The note is kept in the ledger.

```typescript
giftCards.adjust(giftCardId: string, body: { delta: number; note: string }, idempotencyKey: string): Promise<AdminGiftCardDetails>
```

Types: [AdminGiftCardDetails](types.md#admingiftcarddetails)

### giftCards.replaceCode

For a lost or leaked code. The old one stops working at once.

```typescript
giftCards.replaceCode(giftCardId: string): Promise<{ id: string; code: string; hint: string }>
```

## customers

### customers.list

Customers. `search` looks at the email and the name.

```typescript
customers.list(query: Paging & { search?: string } = {}): Promise<AdminCustomer[]>
```

Types: [AdminCustomer](types.md#admincustomer)

### customers.get

recentOrders is empty for staff who may not read orders.

```typescript
customers.get(customerId: string): Promise<AdminCustomerDetails>
```

Types: [AdminCustomerDetails](types.md#admincustomerdetails)

### customers.update

disabled signs the customer out everywhere and stops new sign-ins.

```typescript
customers.update(
  customerId: string,
  body: { name?: string; disabled?: boolean; taxExempt?: boolean; metadata?: Record<string, string> },
): Promise<Omit<AdminCustomerDetails, "recentOrders">>
```

Types: [AdminCustomerDetails](types.md#admincustomerdetails)

### customers.remove

Deletes the account and removes personal data from past orders.

```typescript
customers.remove(customerId: string): Promise<{ ok: true }>
```

### customers.exportData

Everything the store holds about this customer, for a request under privacy law.

```typescript
customers.exportData(customerId: string): Promise<Record<string, unknown>>
```

### customers.abandonedCarts

Carts that signed-in customers left behind.

```typescript
customers.abandonedCarts(
  query: { idleHours?: number; limit?: number } = {},
): Promise<
  {
    id: string;
    email: string;
    name: string;
    updatedAt: string;
    subtotal: number;
    items: { sku: string; title: string; quantity: number; unitPrice: number }[];
  }[]
>
```

## analytics

### analytics.get

Sales, conversion, best sellers and more for a period.

```typescript
analytics.get(query: { from?: string; to?: string; timezone?: string } = {}): Promise<Analytics>
```

Types: [Analytics](types.md#analytics)

### analytics.usage

Requests to the public API per day, for the last 90 days.

```typescript
analytics.usage(): Promise<{ day: string; requests: number }[]>
```

## reports

### reports.list

The reports there are.

```typescript
reports.list(): Promise<{ name: ReportName; title: string; dated: boolean; filtered: boolean }[]>
```

Types: [ReportName](types.md#reportname)

### reports.get

product (id or slug) and category work for the reports "product-sales" and "products".

```typescript
reports.get(name: ReportName, query: ReportQuery = {}): Promise<Report>
```

Types: [ReportName](types.md#reportname), [ReportQuery](types.md#reportquery), [Report](types.md#report)

### reports.csv

The same as a CSV file. Amounts are decimal numbers, and cells that look like formulas are made harmless.

```typescript
reports.csv(name: ReportName, query: ReportQuery = {}): Promise<string>
```

Types: [ReportName](types.md#reportname), [ReportQuery](types.md#reportquery)

## settings

### settings.get

Settings of the store with its shipping, taxes and plugins.

```typescript
settings.get(): Promise<{
  store: StoreSettings & {
    currency: string;
    status: string;
    taxInclusive: boolean;
    bankTransfer: BankDetails | null;
    cashOnDelivery: CashRules | null;
  };
  shippingZones: ShippingZone[];
  shippingMethods: ShippingMethod[];
  taxRates: Required<TaxRate>[];
  plugins: InstalledPlugin[];
  paymentProviders: string[];
}>
```

Types: [StoreSettings](types.md#storesettings), [BankDetails](types.md#bankdetails), [CashRules](types.md#cashrules), [ShippingZone](types.md#shippingzone), [ShippingMethod](types.md#shippingmethod), [TaxRate](types.md#taxrate), [InstalledPlugin](types.md#installedplugin)

### settings.update

Bank details are missing here on purpose: only a signed-in member of staff can change them.

```typescript
settings.update(body: Partial<StoreSettings> & { cashOnDelivery?: CashRules | null }): Promise<{ ok: true }>
```

Types: [StoreSettings](types.md#storesettings), [CashRules](types.md#cashrules)

## shipping

### shipping.create

The customer pays price plus pricePerKg for every started kilogram. Give a zone, or one country ("*" for everywhere).

```typescript
shipping.create(body: {
  name: string;
  price: number;
  country?: string;
  zoneId?: string;
  pricePerKg?: number;
  maxWeightGrams?: number | null;
  freeOver?: number | null;
  active?: boolean;
}): Promise<{ id: string }>
```

### shipping.update

Changes the given fields of a shipping method.

```typescript
shipping.update(
  methodId: string,
  body: {
    name?: string;
    zoneId?: string;
    price?: number;
    pricePerKg?: number;
    maxWeightGrams?: number | null;
    freeOver?: number | null;
    active?: boolean;
  },
): Promise<{ ok: true }>
```

### shipping.remove

Deletes a shipping method. Past orders keep its name and price.

```typescript
shipping.remove(methodId: string): Promise<{ ok: true }>
```

### shipping.createZone

regions narrows the countries down. A fallback zone counts only where no other zone matches.

```typescript
shipping.createZone(body: { name: string; countries: string[]; regions?: string[]; fallback?: boolean }): Promise<{ id: string }>
```

### shipping.updateZone

Changes the given fields of a zone.

```typescript
shipping.updateZone(
  zoneId: string,
  body: { name?: string; countries?: string[]; regions?: string[]; fallback?: boolean },
): Promise<{ ok: true }>
```

### shipping.removeZone

Deletes a zone. Throws CONFLICT while it still has shipping methods: delete or move those first.

```typescript
shipping.removeZone(zoneId: string): Promise<{ ok: true }>
```

## taxes

### taxes.set

One rate per country, region and tax class. A rate for a region replaces the rate of its country.

```typescript
taxes.set(body: TaxRate): Promise<{ ok: true }>
```

Types: [TaxRate](types.md#taxrate)

### taxes.remove

Deletes one rate.

```typescript
taxes.remove(key: { country: string; region?: string; taxClass?: string }): Promise<{ ok: true }>
```

## plugins

### plugins.list

Plugins of this server, and whether this store uses them.

```typescript
plugins.list(): Promise<InstalledPlugin[]>
```

Types: [InstalledPlugin](types.md#installedplugin)

### plugins.setEnabled

Switches a plugin on or off for this store only. Payments that were already started are still finished.

```typescript
plugins.setEnabled(name: string, enabled: boolean): Promise<{ ok: true }>
```

## webhooks

### webhooks.list

Endpoints of this store and the events they can ask for.

```typescript
webhooks.list(): Promise<{ endpoints: WebhookEndpoint[]; eventTypes: EventType[]; version: string }>
```

Types: [WebhookEndpoint](types.md#webhookendpoint), [EventType](types.md#eventtype)

### webhooks.create

The secret is returned only here. Store it and verify every request with verifyWebhook().

```typescript
webhooks.create(body: { url: string; events: EventType[] }): Promise<{ id: string; url: string; events: EventType[]; secret: string }>
```

Types: [EventType](types.md#eventtype)

### webhooks.update

Changes the address or the events, or switches the endpoint on and off.

```typescript
webhooks.update(webhookId: string, body: { active?: boolean; url?: string; events?: EventType[] }): Promise<{ ok: true }>
```

Types: [EventType](types.md#eventtype)

### webhooks.rotateSecret

Returns a new secret. For 24 hours every request is signed with both, so no event is lost while you switch.

```typescript
webhooks.rotateSecret(webhookId: string): Promise<{ id: string; secret: string; previousValidUntil: string }>
```

### webhooks.test

Sends a harmless webhook.test event.

```typescript
webhooks.test(webhookId: string): Promise<{ deliveryId: string }>
```

### webhooks.remove

Deletes the endpoint. Nothing more is sent to it.

```typescript
webhooks.remove(webhookId: string): Promise<{ ok: true }>
```

### webhooks.deliveries

What was sent, with the last answer of your endpoint.

```typescript
webhooks.deliveries(query: Paging & { endpointId?: string; status?: WebhookDelivery["status"] } = {}): Promise<WebhookDelivery[]>
```

Types: [WebhookDelivery](types.md#webhookdelivery)

### webhooks.replay

Sends one delivery again.

```typescript
webhooks.replay(deliveryId: string): Promise<{ ok: true }>
```

## audit

### audit.list

The activity log: who changed what, newest first.

```typescript
audit.list(
  query: Paging & { action?: string; actor?: string; target?: string } = {},
): Promise<{ id: number; actor: string; action: string; target: string; data: Record<string, unknown>; createdAt: string }[]>
```
