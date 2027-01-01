# Customer accounts

```ts
await commerce.auth.register({ name: "Sana Tariq", email: "sana@example.com", password: "at least 10 characters" });
await commerce.auth.login({ email: "sana@example.com", password: "at least 10 characters" });
const customer = await commerce.customers.me();
await commerce.auth.logout();
await commerce.auth.logoutEverywhere();
```

A session lasts seven days. `auth.isSignedIn()` answers from the browser without a request; the server still decides.

## Forgotten password

```ts
await commerce.auth.requestPasswordReset("sana@example.com");
```

The answer is the same whether or not the account exists. The email links to `{storefrontUrl}/reset-password?token=...`, so set the shop's address in the dashboard settings and make that page:

```ts
const token = new URLSearchParams(location.search).get("token") ?? "";
await commerce.auth.resetPassword({ token, password: "a new long password" });
```

A link works once, for one hour. Using it signs out every device.

## Email verification

Registering sends a link to `{storefrontUrl}/verify-email?token=...`, valid for 24 hours. Confirm it with a button, not on page load, because mail scanners open links:

```ts
await commerce.auth.verifyEmail(token);
await commerce.auth.resendVerification(); // For a signed-in customer whose link is gone
```

`customer.emailVerified` tells you the result. Unverified customers can still shop.

## Profile and addresses

```ts
await commerce.customers.update({ name: "Sana T." });
await commerce.customers.update({ currentPassword: "old password", newPassword: "a new long password" });

const saved = await commerce.customers.addresses.create({ address, isDefault: true });
await commerce.customers.addresses.update(saved.id, { address });
await commerce.customers.addresses.remove(saved.id);
```

Changing the password signs out the other devices. Saved gift cards are described under [Gift cards](../../GIFT_CARDS.md#for-shoppers).

## Take the data along, or leave

```ts
const everything = await commerce.customers.exportData();
await commerce.customers.deleteAccount("their password");
```

Deleting removes the profile, addresses, sessions and emails, and strips name, email and address from past orders. The amounts stay, because the store needs them for its accounts. It is refused while an order is waiting to ship or a checkout is open.
