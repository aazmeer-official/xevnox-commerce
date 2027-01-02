<!-- Made by scripts/reference.mjs from the comments in the source. Change them there. -->
# SDK for shops

Every method of `createCommerce()` from `@xevnox/commerce`. How to use them together is in the [guides](../README.md). All of them fail with a [CommerceError](../storefront/errors.md), and amounts are whole numbers in the smallest unit of the currency.

## store

### store.get

Name, currency, payment methods with the fields each one asks for, and how long goods may be returned.

```typescript
store.get(): Promise<StoreInfo>
```

Types: [StoreInfo](types.md#storeinfo)

## products

### products.list

Active products with search, filters, sorting and pages. Without `sort` the newest come first.

```typescript
products.list(query: ProductQuery = {}, signal?: AbortSignal): Promise<Page<Product>>
```

Types: [ProductQuery](types.md#productquery), [Page](types.md#page), [Product](types.md#product)

### products.get

One active product by its id or slug. Throws PRODUCT_NOT_FOUND for drafts too.

```typescript
products.get(idOrSlug: string, signal?: AbortSignal): Promise<Product>
```

Types: [Product](types.md#product)

### products.related

Products that share collections, the category or tags with this one.

```typescript
products.related(idOrSlug: string, limit = 4, signal?: AbortSignal): Promise<Product[]>
```

Types: [Product](types.md#product)

### products.reviews

Approved reviews with the average rating.

```typescript
products.reviews(idOrSlug: string, page: { limit?: number; offset?: number } = {}, signal?: AbortSignal): Promise<ProductReviews>
```

Types: [ProductReviews](types.md#productreviews)

### products.review

For signed-in customers who received the product. Writing again replaces the earlier review.

```typescript
products.review(idOrSlug: string, input: { rating: number; title?: string; body?: string }): Promise<OwnReview>
```

Types: [OwnReview](types.md#ownreview)

### products.removeReview

Takes back the customer's own review.

```typescript
products.removeReview(idOrSlug: string): Promise<{ ok: true }>
```

## categories

### categories.list

All categories that have something to show. `parentId` makes them a tree.

```typescript
categories.list(signal?: AbortSignal): Promise<Category[]>
```

Types: [Category](types.md#category)

## collections

### collections.list

Collections that staff put together by hand, in their order.

```typescript
collections.list(signal?: AbortSignal): Promise<Collection[]>
```

Types: [Collection](types.md#collection)

### collections.get

One collection. Its products come from `products.list({ collection: slug })`.

```typescript
collections.get(idOrSlug: string, signal?: AbortSignal): Promise<Omit<Collection, "products">>
```

Types: [Collection](types.md#collection)

## giftCards

### giftCards.balance

Throws GIFT_CARD_INVALID for a code that cannot be used. Wrong codes are limited per visitor.

```typescript
giftCards.balance(code: string): Promise<GiftCard>
```

Types: [GiftCard](types.md#giftcard)

### giftCards.check

For the checkout: the card if it can pay for something now. Otherwise it fails with GIFT_CARD_EXPIRED, GIFT_CARD_EMPTY or GIFT_CARD_INVALID. Money held by a checkout that is still open counts, because that may be the customer's own.

```typescript
giftCards.check(code: string): Promise<GiftCard>
```

Types: [GiftCard](types.md#giftcard)

## cart

### cart.get

The cart of this browser or this signed-in customer, with current prices. Creates an empty one when there is none.

```typescript
cart.get(): Promise<Cart>
```

Types: [Cart](types.md#cart)

### cart.add

The id is a product id (single-variant products) or a variant id. metadata keeps details of this line, such as an engraving. For gift cards it may hold recipientEmail, recipientName and message.

```typescript
cart.add(productOrVariantId: string, quantity = 1, metadata?: Record<string, string>): Promise<Cart>
```

Types: [Cart](types.md#cart)

### cart.update

Sets the quantity of one line. Use the id of the line, not of the product.

```typescript
cart.update(itemId: string, input: { quantity: number }): Promise<Cart>
```

Types: [Cart](types.md#cart)

### cart.remove

Removes one line.

```typescript
cart.remove(itemId: string): Promise<Cart>
```

Types: [Cart](types.md#cart)

### cart.clear

Empties the cart.

```typescript
cart.clear(): Promise<Cart>
```

Types: [Cart](types.md#cart)

### cart.quote

Full totals including discount, shipping, tax and gift cards. Nothing is reserved. Throws INVALID_COUPON or GIFT_CARD_INVALID for a bad code.

```typescript
cart.quote(input: QuoteInput = {}): Promise<Quote>
```

Types: [QuoteInput](types.md#quoteinput), [Quote](types.md#quote)

### cart.shippingOptions

Shipping methods for this cart's weight and destination, including rates from shipping plugins.

```typescript
cart.shippingOptions(to: Destination): Promise<ShippingOption[]>
```

Types: [Destination](types.md#destination), [ShippingOption](types.md#shippingoption)

## shipping

### shipping.list

Shipping methods for a country, without a cart. For this cart's weight and address use `cart.shippingOptions`.

```typescript
shipping.list(country: string): Promise<ShippingOption[]>
```

Types: [ShippingOption](types.md#shippingoption)

## checkout

### checkout.create

Reserves stock and gift card amounts for 30 minutes. An unfinished checkout of the same cart is cancelled first, also one from another device. Calling it twice at once, for example by a double click, creates one checkout.

```typescript
checkout.create(input: CheckoutInput): Promise<Checkout>
```

Types: [CheckoutInput](types.md#checkoutinput), [Checkout](types.md#checkout)

### checkout.update

Changes an open checkout until a payment is started. Prices, stock and gift cards are worked out again.

```typescript
checkout.update(checkoutId: string, patch: CheckoutPatch): Promise<Checkout>
```

Types: [CheckoutPatch](types.md#checkoutpatch), [Checkout](types.md#checkout)

### checkout.get

A checkout that was made in this browser, as the server sees it now. It changes nothing.

```typescript
checkout.get(checkoutId: string): Promise<Checkout>
```

Types: [Checkout](types.md#checkout)

### checkout.cancel

Ends an open checkout and gives its stock and gift card money back.

```typescript
checkout.cancel(checkoutId: string): Promise<Checkout>
```

Types: [Checkout](types.md#checkout)

### checkout.current

The last checkout made in this browser, for example after returning from a payment page. Null when there is none.

```typescript
checkout.current(): Promise<Checkout | null>
```

Types: [Checkout](types.md#checkout)

## payments

### payments.create

Starts the payment of whatever gift cards did not cover. details holds the fields the method asks for (see store.get().paymentMethods). Calling it again with the same provider continues the same payment.

```typescript
payments.create(input: { checkoutId: string; provider: string; details?: Record<string, string> }): Promise<Payment>
```

Types: [Payment](types.md#payment)

### payments.follow

In a browser: opens the provider's page for actions of type "redirect" and "form". Returns false for anything you have to show yourself.

```typescript
payments.follow(action: PaymentAction | null): boolean
```

Types: [PaymentAction](types.md#paymentaction)

### payments.verify

Asks the server to verify with the provider. Call after the provider's UI returns.

```typescript
payments.verify(checkoutId: string): Promise<Checkout>
```

Types: [Checkout](types.md#checkout)

### payments.mockComplete

Development only: available when the server runs with mock payments.

```typescript
payments.mockComplete(checkoutId: string, outcome: "succeeded" | "failed" = "succeeded"): Promise<{ ok: true }>
```

## auth

### auth.register

Creates an account, signs in, and moves the guest cart into the customer's cart.

```typescript
auth.register(input: { email: string; password: string; name: string }): Promise<Customer>
```

Types: [Customer](types.md#customer)

### auth.login

Signs in, and moves the guest cart into the customer's cart.

```typescript
auth.login(input: { email: string; password: string }): Promise<Customer>
```

Types: [Customer](types.md#customer)

### auth.isSignedIn

True when this browser holds a session. The server may still reject it if it has expired.

```typescript
auth.isSignedIn(): boolean
```

### auth.requestPasswordReset

Sends a link by email. The answer is the same whether the account exists or not.

```typescript
auth.requestPasswordReset(email: string): Promise<{ ok: true }>
```

### auth.resetPassword

Sets a new password with the token from the email: {storefrontUrl}/reset-password?token=...

```typescript
auth.resetPassword(input: { token: string; password: string }): Promise<{ ok: true }>
```

### auth.verifyEmail

Confirms the address with the token from the email: {storefrontUrl}/verify-email?token=... Call it after a click, not when the page loads.

```typescript
auth.verifyEmail(token: string): Promise<{ ok: true }>
```

### auth.resendVerification

Sends the email that confirms the address once more.

```typescript
auth.resendVerification(): Promise<{ ok: true }>
```

### auth.logout

Ends this session. The browser forgets session, cart and checkout even when the server cannot be reached.

```typescript
auth.logout(): Promise<void>
```

### auth.logoutEverywhere

Ends every session of this customer, also on other devices.

```typescript
auth.logoutEverywhere(): Promise<void>
```

## customers

### customers.me

The signed-in customer. Throws UNAUTHORIZED when nobody is signed in.

```typescript
customers.me(signal?: AbortSignal): Promise<Customer>
```

Types: [Customer](types.md#customer)

### customers.update

Changing the password needs currentPassword and signs out other devices.

```typescript
customers.update(input: { name?: string; currentPassword?: string; newPassword?: string }): Promise<Customer>
```

Types: [Customer](types.md#customer)

### customers.deleteAccount

Deletes the account for good and signs out. Refused while an order is still open.

```typescript
customers.deleteAccount(password: string): Promise<{ ok: true }>
```

### customers.addresses.list

Saved addresses of the customer.

```typescript
customers.addresses.list(): Promise<SavedAddress[]>
```

Types: [SavedAddress](types.md#savedaddress)

### customers.addresses.create

Saves an address.

```typescript
customers.addresses.create(input: { address: Address; isDefault?: boolean }): Promise<SavedAddress>
```

Types: [Address](types.md#address), [SavedAddress](types.md#savedaddress)

### customers.addresses.update

Replaces a saved address. Past orders keep the address they were sent to.

```typescript
customers.addresses.update(addressId: string, input: { address: Address; isDefault?: boolean }): Promise<SavedAddress>
```

Types: [Address](types.md#address), [SavedAddress](types.md#savedaddress)

### customers.addresses.remove

Removes a saved address.

```typescript
customers.addresses.remove(addressId: string): Promise<{ ok: true }>
```

### customers.giftCards.list

Gift cards saved in the account, with their balance and the last four characters of the code.

```typescript
customers.giftCards.list(): Promise<GiftCard[]>
```

Types: [GiftCard](types.md#giftcard)

### customers.giftCards.add

Saves a card to the account, so its code is not needed again.

```typescript
customers.giftCards.add(code: string): Promise<GiftCard>
```

Types: [GiftCard](types.md#giftcard)

### customers.giftCards.get

One saved card with everything that was paid with it.

```typescript
customers.giftCards.get(giftCardId: string): Promise<GiftCard & { entries: GiftCardEntry[] }>
```

Types: [GiftCard](types.md#giftcard), [GiftCardEntry](types.md#giftcardentry)

### customers.reviews

Everything this customer wrote, also reviews that are not approved yet.

```typescript
customers.reviews(): Promise<OwnReview[]>
```

Types: [OwnReview](types.md#ownreview)

### customers.exportData

Everything the store holds about this customer.

```typescript
customers.exportData(): Promise<Record<string, unknown>>
```

## orders

### orders.getMyOrders

Orders of the signed-in customer, newest first.

```typescript
orders.getMyOrders(page: { limit?: number; offset?: number } = {}, signal?: AbortSignal): Promise<Order[]>
```

Types: [Order](types.md#order)

### orders.get

One order with its shipment, returns and downloads.

```typescript
orders.get(orderId: string, signal?: AbortSignal): Promise<OrderDetails>
```

Types: [OrderDetails](types.md#orderdetails)

### orders.invoice

A printable page as HTML text. Show it in a new window or an iframe.

```typescript
orders.invoice(orderId: string): Promise<string>
```

### orders.download

Counts as one of the allowed downloads.

```typescript
orders.download(orderId: string, fileId: string): Promise<Blob>
```

### orders.requestReturn

Asks to send items back. Staff decide about it.

```typescript
orders.requestReturn(orderId: string, input: ReturnInput): Promise<Return>
```

Types: [ReturnInput](types.md#returninput), [Return](types.md#return)

### orders.cancelReturn

Withdraws a return that nobody has received yet.

```typescript
orders.cancelReturn(orderId: string, returnId: string): Promise<Return>
```

Types: [Return](types.md#return)

## guestOrders

### guestOrders.get

The order that belongs to the token.

```typescript
guestOrders.get(token: string, signal?: AbortSignal): Promise<TrackedOrder>
```

Types: [TrackedOrder](types.md#trackedorder)

### guestOrders.invoice

A printable page as HTML text.

```typescript
guestOrders.invoice(token: string): Promise<string>
```

### guestOrders.download

A file that was bought. Counts as one of the allowed downloads.

```typescript
guestOrders.download(token: string, fileId: string): Promise<Blob>
```

### guestOrders.requestReturn

Asks to send items back. Staff decide about it.

```typescript
guestOrders.requestReturn(token: string, input: ReturnInput): Promise<Return>
```

Types: [ReturnInput](types.md#returninput), [Return](types.md#return)
