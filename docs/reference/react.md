<!-- Made by scripts/reference.mjs from the comments in the source. Change them there. -->
# React hooks

Everything in `@xevnox/commerce-react`, which `@xevnox/commerce-next` offers as well. The [React guide](../integrations/react.md) explains how they work together.

## CommerceProvider

Goes around your app. Give it a `config`, or a `client` that you created yourself.

```typescript
CommerceProvider({ children, config, client }: CommerceProviderProps): JSX.Element
```

Types: [CommerceProviderProps](types.md#commerceproviderprops)

## useCommerce

The underlying SDK client, for calls that have no hook.

```typescript
useCommerce(): {
  store: { get: () => Promise<StoreInfo> };
  products: {
    list: (query?: ProductQuery, signal?: AbortSignal) => Promise<Page<Product>>;
    get: (idOrSlug: string, signal?: AbortSignal) => Promise<Product>;
    related: (idOrSlug: string, limit?: number, signal?: AbortSignal) => Promise<Product[]>;
    reviews: (idOrSlug: string, page?: { limit?: number; offset?: number }, signal?: AbortSignal) => Promise<ProductReviews>;
    review: (idOrSlug: string, input: { rating: number; title?: string; body?: string }) => Promise<OwnReview>;
    removeReview: (idOrSlug: string) => Promise<{ ok: true }>;
  };
  categories: { list: (signal?: AbortSignal) => Promise<Category[]> };
  collections: {
    list: (signal?: AbortSignal) => Promise<Collection[]>;
    get: (idOrSlug: string, signal?: AbortSignal) => Promise<Omit<Collection, "products">>;
  };
  giftCards: { balance: (code: string) => Promise<GiftCard>; check(code: string): Promise<GiftCard> };
  cart: {
    get: () => Promise<Cart>;
    add: (productOrVariantId: string, quantity?: number, metadata?: Record<string, string>) => Promise<Cart>;
    update: (itemId: string, input: { quantity: number }) => Promise<Cart>;
    remove: (itemId: string) => Promise<Cart>;
    clear: () => Promise<Cart>;
    quote: (input?: QuoteInput) => Promise<Quote>;
    shippingOptions: (to: Destination) => Promise<ShippingOption[]>;
  };
  shipping: { list: (country: string) => Promise<ShippingOption[]> };
  checkout: {
    create(input: CheckoutInput): Promise<Checkout>;
    update: (checkoutId: string, patch: CheckoutPatch) => Promise<Checkout>;
    get: (checkoutId: string) => Promise<Checkout>;
    cancel: (checkoutId: string) => Promise<Checkout>;
    current(): Promise<Checkout | null>;
  };
  payments: {
    create: (input: { checkoutId: string; provider: string; details?: Record<string, string> }) => Promise<Payment>;
    follow: (action: PaymentAction | null) => boolean;
    verify: (checkoutId: string) => Promise<Checkout>;
    mockComplete: (checkoutId: string, outcome?: "succeeded" | "failed") => Promise<{ ok: true }>;
  };
  auth: {
    register: (input: { email: string; password: string; name: string }) => Promise<Customer>;
    login: (input: { email: string; password: string }) => Promise<Customer>;
    isSignedIn: () => boolean;
    requestPasswordReset: (email: string) => Promise<{ ok: true }>;
    resetPassword: (input: { token: string; password: string }) => Promise<{ ok: true }>;
    verifyEmail: (token: string) => Promise<{ ok: true }>;
    resendVerification: () => Promise<{ ok: true }>;
    logout(): Promise<void>;
    logoutEverywhere(): Promise<void>;
  };
  customers: {
    me: (signal?: AbortSignal) => Promise<Customer>;
    update: (input: { name?: string; currentPassword?: string; newPassword?: string }) => Promise<Customer>;
    deleteAccount(password: string): Promise<{ ok: true }>;
    addresses: {
      list: () => Promise<SavedAddress[]>;
      create: (input: { address: Address; isDefault?: boolean }) => Promise<SavedAddress>;
      update: (addressId: string, input: { address: Address; isDefault?: boolean }) => Promise<SavedAddress>;
      remove: (addressId: string) => Promise<{ ok: true }>;
    };
    giftCards: {
      list: () => Promise<GiftCard[]>;
      add: (code: string) => Promise<GiftCard>;
      get: (giftCardId: string) => Promise<GiftCard & { entries: GiftCardEntry[] }>;
    };
    reviews: () => Promise<OwnReview[]>;
    exportData: () => Promise<Record<string, unknown>>;
  };
  orders: {
    getMyOrders: (page?: { limit?: number; offset?: number }, signal?: AbortSignal) => Promise<Order[]>;
    get: (orderId: string, signal?: AbortSignal) => Promise<OrderDetails>;
    invoice: (orderId: string) => Promise<string>;
    download: (orderId: string, fileId: string) => Promise<Blob>;
    requestReturn: (orderId: string, input: ReturnInput) => Promise<Return>;
    cancelReturn: (orderId: string, returnId: string) => Promise<Return>;
  };
  guestOrders: {
    get: (token: string, signal?: AbortSignal) => Promise<TrackedOrder>;
    invoice: (token: string) => Promise<string>;
    download: (token: string, fileId: string) => Promise<Blob>;
    requestReturn: (token: string, input: ReturnInput) => Promise<Return>;
  };
}
```

Types: [StoreInfo](types.md#storeinfo), [ProductQuery](types.md#productquery), [Page](types.md#page), [Product](types.md#product), [ProductReviews](types.md#productreviews), [OwnReview](types.md#ownreview), [Category](types.md#category), [Collection](types.md#collection), [GiftCard](types.md#giftcard), [Cart](types.md#cart), [QuoteInput](types.md#quoteinput), [Quote](types.md#quote), [Destination](types.md#destination), [ShippingOption](types.md#shippingoption), [CheckoutInput](types.md#checkoutinput), [Checkout](types.md#checkout), [CheckoutPatch](types.md#checkoutpatch), [Payment](types.md#payment), [PaymentAction](types.md#paymentaction), [Customer](types.md#customer), [SavedAddress](types.md#savedaddress), [Address](types.md#address), [GiftCardEntry](types.md#giftcardentry), [Order](types.md#order), [OrderDetails](types.md#orderdetails), [ReturnInput](types.md#returninput), [Return](types.md#return), [TrackedOrder](types.md#trackedorder)

## useStore

Currency, payment methods with the fields they need, and the return window.

```typescript
useStore(options?: QueryOptions<StoreInfo>): QueryResult<StoreInfo> & { info: StoreInfo | undefined }
```

Types: [QueryOptions](types.md#queryoptions), [StoreInfo](types.md#storeinfo), [QueryResult](types.md#queryresult)

## useProducts

Products with search, filters and pages. Takes the same query as `commerce.products.list`.

```typescript
useProducts(
  query: ProductQuery = {},
  options?: QueryOptions<Page<Product>>,
): QueryResult<Page<Product>> & { products: Product[]; total: number; isEmpty: boolean }
```

Types: [ProductQuery](types.md#productquery), [QueryOptions](types.md#queryoptions), [Page](types.md#page), [Product](types.md#product), [QueryResult](types.md#queryresult)

## useProduct

One product by id or slug. `notFound` is true when there is none, so you can show the right page.

```typescript
useProduct(
  idOrSlug: string | undefined,
  options: QueryOptions<Product> = {},
): QueryResult<Product> & { product: Product | undefined; notFound: boolean }
```

Types: [QueryOptions](types.md#queryoptions), [Product](types.md#product), [QueryResult](types.md#queryresult)

## useCategories

All categories. `parentId` makes them a tree.

```typescript
useCategories(options?: QueryOptions<Category[]>): QueryResult<Category[]> & { categories: Category[] }
```

Types: [QueryOptions](types.md#queryoptions), [Category](types.md#category), [QueryResult](types.md#queryresult)

## useCollections

Show the products of one with `useProducts({ collection: slug })`.

```typescript
useCollections(options?: QueryOptions<Collection[]>): QueryResult<Collection[]> & { collections: Collection[] }
```

Types: [QueryOptions](types.md#queryoptions), [Collection](types.md#collection), [QueryResult](types.md#queryresult)

## useRelatedProducts

Products that share collections, the category or tags with this one.

```typescript
useRelatedProducts(
  idOrSlug: string | undefined,
  limit = 4,
  options: QueryOptions<Product[]> = {},
): QueryResult<Product[]> & { products: Product[] }
```

Types: [QueryOptions](types.md#queryoptions), [Product](types.md#product), [QueryResult](types.md#queryresult)

## useReviews

Approved reviews of a product. Customers who received it can write one. Depending on the store it appears only after staff approve it.

```typescript
useReviews(
  idOrSlug: string | undefined,
  page: { limit?: number; offset?: number } = {},
): QueryResult<ProductReviews> & {
  reviews: ProductReviews | undefined;
  submit: Mutation<[input: { rating: number; title?: string; body?: string }], OwnReview>;
  remove: Mutation<[], { ok: true }>;
}
```

Types: [QueryResult](types.md#queryresult), [ProductReviews](types.md#productreviews), [Mutation](types.md#mutation), [OwnReview](types.md#ownreview)

## useCart

The cart, shared by all components. A change in one of them shows up everywhere.

```typescript
useCart(): QueryResult<Cart> & {
  cart: Cart | undefined;
  items: CartItem[];
  itemCount: number;
  subtotal: number;
  isEmpty: boolean;
  clear: Mutation<[], Cart>;
}
```

Types: [QueryResult](types.md#queryresult), [Cart](types.md#cart), [CartItem](types.md#cartitem), [Mutation](types.md#mutation)

## useAddToCart

`mutate(productOrVariantId, quantity, metadata)`. metadata keeps details of the line, such as an engraving or who receives a gift card.

```typescript
useAddToCart(): Mutation<
  [productOrVariantId: string, quantity?: number | undefined, metadata?: Record<string, string> | undefined],
  Cart
>
```

Types: [Mutation](types.md#mutation), [Cart](types.md#cart)

## useUpdateCartItem

`mutate(itemId, quantity)`. A quantity of 0 removes the item.

```typescript
useUpdateCartItem(): Mutation<[itemId: string, quantity: number], Cart>
```

Types: [Mutation](types.md#mutation), [Cart](types.md#cart)

## useRemoveFromCart

`mutate(itemId)` removes one line.

```typescript
useRemoveFromCart(): Mutation<[itemId: string], Cart>
```

Types: [Mutation](types.md#mutation), [Cart](types.md#cart)

## useCoupons

Checks a coupon with the server and remembers it for useQuote and useCheckout.

```typescript
useCoupons(): { code: string | undefined; apply: Mutation<[code: string], Quote>; remove(): void }
```

Types: [Mutation](types.md#mutation), [Quote](types.md#quote)

## useGiftCards

Gift cards the customer wants to pay with. useQuote shows what each of them covers, useCheckout uses them.

```typescript
useGiftCards(): {
  applied: AppliedCards;
  saved: GiftCard[];
  apply: Mutation<[input: string], GiftCard>;
  toggleSaved: (id: string) => void;
  remove: (hint: string) => void;
  clear: () => void;
  save: Mutation<[code: string], GiftCard>;
}
```

Types: [GiftCard](types.md#giftcard), [Mutation](types.md#mutation)

## useQuote

Totals with discount, shipping, tax and gift cards for the current cart. Updates when the cart, the coupon or the gift cards change.

```typescript
useQuote(
  input: Omit<QuoteInput, "couponCode" | "giftCards" | "giftCardIds"> = {},
): QueryResult<Quote> & { quote: Quote | undefined }
```

Types: [QuoteInput](types.md#quoteinput), [QueryResult](types.md#queryresult), [Quote](types.md#quote)

## useShippingOptions

Shipping methods for this cart and destination. Waits until a country is known.

```typescript
useShippingOptions(to: Destination | undefined): QueryResult<ShippingOption[]> & { options: ShippingOption[] }
```

Types: [Destination](types.md#destination), [QueryResult](types.md#queryresult), [ShippingOption](types.md#shippingoption)

## useCheckout

The whole way from cart to order: `create`, then `pay`, `follow` the payment and `verify` it. `resume` continues after a reload.

```typescript
useCheckout(): {
  checkout: Checkout | undefined;
  payment: Payment | undefined;
  create: Mutation<[input: CheckoutInput], Checkout>;
  update: Mutation<[patch: CheckoutPatch], Checkout>;
  pay: Mutation<[provider: string, details?: Record<string, string> | undefined], Payment>;
  follow: (action: PaymentAction | null) => boolean;
  verify: Mutation<[], Checkout>;
  cancel: Mutation<[], Checkout>;
  resume: Mutation<[], Checkout | null>;
}
```

Types: [Checkout](types.md#checkout), [Payment](types.md#payment), [Mutation](types.md#mutation), [CheckoutInput](types.md#checkoutinput), [CheckoutPatch](types.md#checkoutpatch), [PaymentAction](types.md#paymentaction)

## useAuth

Who is signed in, and everything about signing in: register, log in and out, forgotten passwords, confirming the email.

```typescript
useAuth(): {
  customer: Customer | undefined;
  isSignedIn: boolean;
  isLoading: boolean;
  login: Mutation<[input: { email: string; password: string }], Customer>;
  register: Mutation<[input: { email: string; password: string; name: string }], Customer>;
  logout: Mutation<[], void>;
  logoutEverywhere: Mutation<[], void>;
  resendVerification: Mutation<[], { ok: true }>;
  requestPasswordReset: Mutation<[email: string], { ok: true }>;
  resetPassword: Mutation<[input: { token: string; password: string }], { ok: true }>;
  verifyEmail: Mutation<[token: string], { ok: true }>;
}
```

Types: [Customer](types.md#customer), [Mutation](types.md#mutation)

## useCustomer

The signed-in customer with saved addresses and reviews, and the actions to change them.

```typescript
useCustomer(): {
  customer: Customer | undefined;
  isLoading: boolean;
  addresses: SavedAddress[];
  addressesError: CommerceError | undefined;
  reviews: OwnReview[];
  update: Mutation<[input: { name?: string; currentPassword?: string; newPassword?: string }], Customer>;
  saveAddress: Mutation<[input: { id?: string; address: Address; isDefault?: boolean }], SavedAddress>;
  removeAddress: Mutation<[addressId: string], { ok: true }>;
  exportData: Mutation<[], Record<string, unknown>>;
  deleteAccount: Mutation<[password: string], void>;
}
```

Types: [Customer](types.md#customer), [SavedAddress](types.md#savedaddress), [OwnReview](types.md#ownreview), [Mutation](types.md#mutation), [Address](types.md#address)

## useOrders

Orders of the signed-in customer. Stays empty, without a request, for guests.

```typescript
useOrders(page: { limit?: number; offset?: number } = {}): QueryResult<Order[]> & { orders: Order[]; isEmpty: boolean }
```

Types: [QueryResult](types.md#queryresult), [Order](types.md#order)

## useOrder

One order of the signed-in customer, with its returns and downloads.

```typescript
useOrder(orderId: string | undefined): {
  cancelReturn: Mutation<[returnId: string], Return>;
  requestReturn: Mutation<[input: ReturnInput], Return>;
  download: Mutation<[fileId: string], Blob>;
  invoice: Mutation<[], string>;
  isLoading: boolean;
  order: OrderDetails | undefined;
  data: OrderDetails | undefined;
  error: CommerceError | undefined;
  isFetching: boolean;
  refetch(): Promise<void>;
}
```

Types: [Mutation](types.md#mutation), [Return](types.md#return), [ReturnInput](types.md#returninput), [OrderDetails](types.md#orderdetails)

## useGuestOrder

An order without an account. The token is in the link of every order email: /track?token=...

```typescript
useGuestOrder(token: string | undefined): {
  requestReturn: Mutation<[input: ReturnInput], Return>;
  download: Mutation<[fileId: string], Blob>;
  invoice: Mutation<[], string>;
  order: TrackedOrder | undefined;
  data: TrackedOrder | undefined;
  error: CommerceError | undefined;
  isLoading: boolean;
  isFetching: boolean;
  refetch(): Promise<void>;
}
```

Types: [Mutation](types.md#mutation), [ReturnInput](types.md#returninput), [Return](types.md#return), [TrackedOrder](types.md#trackedorder)
