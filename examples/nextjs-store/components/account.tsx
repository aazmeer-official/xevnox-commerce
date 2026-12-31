"use client";
import { formatMoney, type Order, useAuth, useCustomer, useOrders } from "@xevnox/commerce-next";
import Link from "next/link";
import { useState } from "react";

const value = (e: React.FormEvent<HTMLFormElement>, name: string) => String(new FormData(e.currentTarget).get(name) ?? "");

export function AccountView() {
  const { customer, isLoading } = useAuth();
  if (isLoading)
    return (
      <>
        <h1 className="page">Account</h1>
        <p>Loading</p>
      </>
    );
  return customer ? <Account /> : <SignIn />;
}

function SignIn() {
  const { login, register, requestPasswordReset } = useAuth();
  const [mode, setMode] = useState<"login" | "register" | "forgot">("login");
  const [sent, setSent] = useState(false);
  const action = { login, register, forgot: requestPasswordReset }[mode];
  const title = { login: "Sign in", register: "Create an account", forgot: "Forgotten password" }[mode];
  return (
    <>
      <h1 className="page">{title}</h1>
      <form
        className="fields narrow"
        onSubmit={async (e) => {
          e.preventDefault();
          const [email, password, name] = [value(e, "email"), value(e, "password"), value(e, "name")];
          if (mode === "login") await login.mutate({ email, password });
          else if (mode === "register") await register.mutate({ email, password, name });
          else if (await requestPasswordReset.mutate(email)) setSent(true);
        }}
      >
        {mode === "register" && (
          <label className="wide">
            Name <input name="name" required autoComplete="name" />
          </label>
        )}
        <label className="wide">
          Email <input name="email" type="email" required autoComplete="email" />
        </label>
        {mode !== "forgot" && (
          <label className="wide">
            Password{" "}
            <input
              name="password"
              type="password"
              required
              minLength={mode === "register" ? 10 : undefined}
              autoComplete={mode === "register" ? "new-password" : "current-password"}
            />
            {mode === "register" && <small>At least 10 characters</small>}
          </label>
        )}
        <button type="submit" className="button" disabled={action.isPending}>
          {mode === "forgot" ? "Send reset link" : title}
        </button>
        {action.error && (
          <p className="problem wide" role="alert">
            {action.error.message}
          </p>
        )}
        {mode === "forgot" && sent && (
          <p className="wide" role="status">
            If that address has an account, a link is on its way.
          </p>
        )}
      </form>
      <p className="row">
        {mode !== "login" && (
          <button type="button" className="text" onClick={() => setMode("login")}>
            Sign in instead
          </button>
        )}
        {mode !== "register" && (
          <button type="button" className="text" onClick={() => setMode("register")}>
            Create an account
          </button>
        )}
        {mode !== "forgot" && (
          <button type="button" className="text" onClick={() => setMode("forgot")}>
            Forgotten password
          </button>
        )}
      </p>
    </>
  );
}

function Account() {
  const { logout } = useAuth();
  const { customer, addresses, update, saveAddress, removeAddress, deleteAccount } = useCustomer();
  const { orders, isLoading, isEmpty } = useOrders();
  return (
    <>
      <h1 className="page">Hello, {customer?.name}</h1>
      {!customer?.emailVerified && <p>Your email is not confirmed yet. Use the link we sent to {customer?.email}.</p>}
      <h2>Orders</h2>
      {isLoading ? (
        <p>Loading</p>
      ) : isEmpty ? (
        <p>You have not ordered anything yet.</p>
      ) : (
        orders.map((o) => <OrderCard key={o.id} order={o} />)
      )}
      <h2>Addresses</h2>
      <ul className="lines">
        {addresses.map((a) => (
          <li key={a.id}>
            <div>
              {a.address.name}, {a.address.line1}, {a.address.city} {a.address.postalCode}, {a.address.country}
              {a.isDefault && " (default)"}
            </div>
            <button type="button" className="text" onClick={() => removeAddress.mutate(a.id)}>
              Remove
            </button>
          </li>
        ))}
      </ul>
      <details>
        <summary>Add an address</summary>
        <form
          className="fields narrow"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            if (
              await saveAddress.mutate({
                address: {
                  name: value(e, "name"),
                  line1: value(e, "line1"),
                  city: value(e, "city"),
                  postalCode: value(e, "postalCode"),
                  country: value(e, "country").toUpperCase(),
                },
              })
            )
              form.reset();
          }}
        >
          <label className="wide">
            Full name <input name="name" required autoComplete="name" />
          </label>
          <label className="wide">
            Street and house number <input name="line1" required autoComplete="address-line1" />
          </label>
          <label>
            City <input name="city" required autoComplete="address-level2" />
          </label>
          <label>
            Postal code <input name="postalCode" required autoComplete="postal-code" />
          </label>
          <label>
            Country code <input name="country" required pattern="[A-Za-z]{2}" defaultValue="PK" />
          </label>
          <button type="submit" className="button" disabled={saveAddress.isPending}>
            Save address
          </button>
          {saveAddress.error && (
            <p className="problem wide" role="alert">
              {saveAddress.error.message}
            </p>
          )}
        </form>
      </details>
      <h2>Profile</h2>
      <form
        className="fields narrow"
        onSubmit={(e) => {
          e.preventDefault();
          const [currentPassword, newPassword] = [value(e, "currentPassword"), value(e, "newPassword")];
          void update.mutate({ name: value(e, "name"), ...(newPassword && { currentPassword, newPassword }) });
        }}
      >
        <label className="wide">
          Name <input name="name" required defaultValue={customer?.name} />
        </label>
        <label>
          Current password <input name="currentPassword" type="password" autoComplete="current-password" />
        </label>
        <label>
          New password <input name="newPassword" type="password" minLength={10} autoComplete="new-password" />
        </label>
        <button type="submit" className="button" disabled={update.isPending}>
          Save profile
        </button>
        {update.error && (
          <p className="problem wide" role="alert">
            {update.error.message}
          </p>
        )}
      </form>
      <button type="button" className="text" onClick={() => logout.mutate()}>
        Sign out
      </button>
      <details>
        <summary>Delete account</summary>
        <form
          className="fields narrow"
          onSubmit={(e) => {
            e.preventDefault();
            void deleteAccount.mutate(value(e, "password"));
          }}
        >
          <p className="wide">Your profile and addresses are deleted and your name is removed from past orders. This cannot be undone.</p>
          <label className="wide">
            Password <input name="password" type="password" required autoComplete="current-password" />
          </label>
          <button type="submit" className="button danger" disabled={deleteAccount.isPending}>
            Delete account
          </button>
          {deleteAccount.error && (
            <p className="problem wide" role="alert">
              {deleteAccount.error.message}
            </p>
          )}
        </form>
      </details>
    </>
  );
}

function OrderCard({ order: o }: { order: Order }) {
  const state =
    o.status === "cancelled"
      ? "Cancelled"
      : { unfulfilled: "Being packed", shipped: "On its way", delivered: "Delivered" }[o.fulfillmentStatus];
  return (
    <section className="order" aria-label={`Order ${o.number}`}>
      <h3>Order #{o.number}</h3>
      <p>
        {new Date(o.createdAt).toLocaleDateString("en-GB", { dateStyle: "long" })}. {state}.
      </p>
      <ul>
        {o.items.map((i) => (
          <li key={i.variantId}>
            {i.quantity} x {i.title}
          </li>
        ))}
      </ul>
      <p>
        {formatMoney(o.total, o.currency)}
        {o.refunded > 0 && `, of which ${formatMoney(o.refunded, o.currency)} refunded`}
      </p>
      {o.shipment?.trackingNumber && (
        <p>
          {o.shipment.carrier}{" "}
          {o.shipment.trackingUrl ? <a href={o.shipment.trackingUrl}>{o.shipment.trackingNumber}</a> : o.shipment.trackingNumber}
        </p>
      )}
    </section>
  );
}

export function ResetPassword({ token }: { token: string }) {
  const { resetPassword } = useAuth();
  const [done, setDone] = useState(false);
  if (done)
    return (
      <>
        <h1 className="page">Password changed</h1>
        <p>
          You have been signed out everywhere. <Link href="/account">Sign in</Link>
        </p>
      </>
    );
  return (
    <>
      <h1 className="page">Choose a new password</h1>
      <form
        className="fields narrow"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await resetPassword.mutate({ token, password: value(e, "password") })) setDone(true);
        }}
      >
        <label className="wide">
          New password <input name="password" type="password" required minLength={10} autoComplete="new-password" />
          <small>At least 10 characters</small>
        </label>
        <button type="submit" className="button" disabled={resetPassword.isPending}>
          Change password
        </button>
        {resetPassword.error && (
          <p className="problem wide" role="alert">
            {resetPassword.error.message}
          </p>
        )}
      </form>
    </>
  );
}
export function VerifyEmail({ token }: { token: string }) {
  const { verifyEmail } = useAuth();
  const [done, setDone] = useState(false);
  // A button, not an effect: mail scanners open links, and that must not use up the token.
  return done ? (
    <>
      <h1 className="page">Email confirmed</h1>
      <p>
        <Link href="/account">Go to your account</Link>
      </p>
    </>
  ) : (
    <>
      <h1 className="page">Confirm your email</h1>
      <button
        type="button"
        className="button"
        disabled={verifyEmail.isPending}
        onClick={async () => {
          if (await verifyEmail.mutate(token)) setDone(true);
        }}
      >
        Confirm email
      </button>
      {verifyEmail.error && (
        <p className="problem" role="alert">
          {verifyEmail.error.message}
        </p>
      )}
    </>
  );
}
