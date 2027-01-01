"use client";
import { formatMoney, type Order, type SavedAddress, useAuth, useCustomer, useOrders } from "@xevnox/commerce-next";
import Link from "next/link";
import { useState } from "react";
import { AddressFields, readAddress } from "./address";
import { Problem, Stars, saveFile } from "./bits";
import { MyGiftCards } from "./gift-cards";
import { orderState } from "./order-details";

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
        <Problem error={action.error} />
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
  const { logout, logoutEverywhere, resendVerification } = useAuth();
  const { customer, addresses, reviews, update, removeAddress, exportData, deleteAccount } = useCustomer();
  const [page, setPage] = useState(0);
  const { orders, isLoading, isEmpty } = useOrders({ limit: PAGE, offset: page * PAGE });
  const [asked, setAsked] = useState(false);
  const [saved, setSaved] = useState(false);
  return (
    <>
      <h1 className="page">Hello, {customer?.name}</h1>
      {!customer?.emailVerified && (
        <p>
          Your email is not confirmed yet. Use the link we sent to {customer?.email}.{" "}
          {asked ? (
            "A new link is on its way."
          ) : (
            <button
              type="button"
              className="text"
              disabled={resendVerification.isPending}
              onClick={async () => setAsked(!!(await resendVerification.mutate()))}
            >
              Send it again
            </button>
          )}
        </p>
      )}
      <Problem error={resendVerification.error} />
      <h2>Orders</h2>
      {isLoading ? (
        <p>Loading</p>
      ) : isEmpty && page === 0 ? (
        <p>You have not ordered anything yet.</p>
      ) : (
        orders.map((o) => <OrderCard key={o.id} order={o} />)
      )}
      <p className="row">
        {page > 0 && (
          <button type="button" className="text" onClick={() => setPage(page - 1)}>
            Newer orders
          </button>
        )}
        {orders.length === PAGE && (
          <button type="button" className="text" onClick={() => setPage(page + 1)}>
            Older orders
          </button>
        )}
      </p>
      <MyGiftCards />
      <h2>Addresses</h2>
      {addresses.map((a) => (
        <details key={a.id} className="order">
          <summary>
            {[a.address.name, a.address.line1, a.address.postalCode, a.address.city, a.address.country].filter(Boolean).join(", ")}
            {a.isDefault && " (used first)"}
          </summary>
          <AddressForm saved={a} />
          <button type="button" className="text" onClick={() => removeAddress.mutate(a.id)}>
            Remove this address
          </button>
        </details>
      ))}
      <details>
        <summary>Add an address</summary>
        <AddressForm />
      </details>
      {reviews.length > 0 && <h2>Your reviews</h2>}
      {reviews.map((r) => (
        <section key={r.id} className="order" aria-label={`Review of ${r.productTitle}`}>
          <h3>
            <Link href={`/shop/${r.productSlug}`}>{r.productTitle}</Link>
          </h3>
          <Stars value={r.rating} />
          <p>{[r.title, r.body].filter(Boolean).join(". ")}</p>
          {r.status !== "approved" && <p className="detail">{r.status === "pending" ? "We read it before it appears" : "Not published"}</p>}
        </section>
      ))}
      <h2>Profile</h2>
      <form
        className="fields narrow"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const [currentPassword, newPassword] = [value(e, "currentPassword"), value(e, "newPassword")];
          setSaved(false);
          if (await update.mutate({ name: value(e, "name"), ...(newPassword && { currentPassword, newPassword }) })) {
            for (const name of ["currentPassword", "newPassword"]) (form.elements.namedItem(name) as HTMLInputElement).value = "";
            setSaved(true);
          }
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
        {saved && (
          <p className="wide" role="status">
            Saved.
          </p>
        )}
        <Problem error={update.error} />
      </form>
      <p className="row">
        <button type="button" className="text" onClick={() => logout.mutate()}>
          Sign out
        </button>
        <button type="button" className="text" onClick={() => logoutEverywhere.mutate()}>
          Sign out on all devices
        </button>
        <button
          type="button"
          className="text"
          onClick={async () => {
            const data = await exportData.mutate();
            if (data) saveFile(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), "my-data.json");
          }}
        >
          Download my data
        </button>
      </p>
      <Problem error={exportData.error ?? logoutEverywhere.error} />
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
          <Problem error={deleteAccount.error} />
        </form>
      </details>
    </>
  );
}
const PAGE = 10;

function AddressForm({ saved }: { saved?: SavedAddress }) {
  const { saveAddress } = useCustomer();
  const [done, setDone] = useState(false);
  return (
    <form
      className="fields narrow"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        setDone(false);
        if (!(await saveAddress.mutate({ id: saved?.id, address: readAddress(data), isDefault: data.has("isDefault") }))) return;
        setDone(true);
        if (!saved) form.reset();
      }}
    >
      <AddressFields saved={saved?.address} />
      <label className="option wide">
        <input type="checkbox" name="isDefault" defaultChecked={saved?.isDefault} /> Use this address first
      </label>
      <button type="submit" className="button" disabled={saveAddress.isPending}>
        Save address
      </button>
      {done && (
        <p className="wide" role="status">
          Saved.
        </p>
      )}
      <Problem error={saveAddress.error} />
    </form>
  );
}

function OrderCard({ order: o }: { order: Order }) {
  return (
    <section className="order" aria-label={`Order ${o.number}`}>
      <h3>
        <Link href={`/account/orders/${o.id}`}>Order #{o.number}</Link>
      </h3>
      <p>
        {new Date(o.createdAt).toLocaleDateString("en-GB", { dateStyle: "long" })}. {orderState(o)}.
      </p>
      <ul>
        {o.items.map((i) => (
          <li key={i.id}>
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
        <Problem error={resetPassword.error} />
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
      <Problem error={verifyEmail.error} />
    </>
  );
}
