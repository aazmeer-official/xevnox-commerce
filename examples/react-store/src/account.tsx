import { type Address, formatMoney, useAuth, useCustomer, useOrders } from "@xevnox/commerce-react";
import { useState } from "react";
import { day, Field, Problem, read, saveFile } from "./forms";
import { MyGiftCards } from "./gift-cards";
import { orderState } from "./order";

export function AccountPage() {
  const { isSignedIn, isLoading } = useAuth();
  if (isLoading) return <p>Loading</p>;
  return isSignedIn ? <Account /> : <SignIn />;
}

function SignIn() {
  const { login, register, requestPasswordReset } = useAuth();
  const [sent, setSent] = useState(false);
  return (
    <>
      <h1>Your account</h1>
      <div className="columns even">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const { email = "", password = "" } = read(e.currentTarget);
            void login.mutate({ email, password });
          }}
        >
          <h2>Sign in</h2>
          <Field label="Email" name="email" type="email" required autoComplete="email" />
          <Field label="Password" name="password" type="password" required autoComplete="current-password" />
          <button type="submit" disabled={login.isPending}>
            Sign in
          </button>
          <Problem error={login.error} />
        </form>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const { name = "", email = "", password = "" } = read(e.currentTarget);
            void register.mutate({ name, email, password });
          }}
        >
          <h2>New here</h2>
          <Field label="Name" name="name" required autoComplete="name" />
          <Field label="Email" name="email" type="email" required autoComplete="email" />
          <Field
            label="Password"
            name="password"
            type="password"
            required
            minLength={10}
            autoComplete="new-password"
            hint="At least 10 characters"
          />
          <button type="submit" disabled={register.isPending}>
            Create account
          </button>
          <Problem error={register.error} />
        </form>
      </div>
      <details>
        <summary>I forgot my password</summary>
        {sent ? (
          <p role="status">If that address has an account, a link is on its way.</p>
        ) : (
          <form
            className="inline"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await requestPasswordReset.mutate(read(e.currentTarget).email ?? "")) setSent(true);
            }}
          >
            <Field label="Email of your account" name="email" type="email" required autoComplete="email" />
            <button type="submit">Send a link</button>
            <Problem error={requestPasswordReset.error} />
          </form>
        )}
      </details>
      <p>Ordered as a guest? The link in your order email opens the order without an account.</p>
    </>
  );
}

const PAGE = 10;
function Account() {
  const { logout, logoutEverywhere, resendVerification } = useAuth();
  const { customer, update, exportData, deleteAccount } = useCustomer();
  const [page, setPage] = useState(0);
  const { orders, isLoading } = useOrders({ limit: PAGE, offset: page * PAGE });
  const [saved, setSaved] = useState(false);
  const [asked, setAsked] = useState(false);
  return (
    <>
      <h1>Hello, {customer?.name}</h1>
      {!customer?.emailVerified && (
        <p>
          {customer?.email} is not confirmed yet.{" "}
          {asked ? (
            "A new link is on its way."
          ) : (
            <button type="button" className="plain" onClick={async () => setAsked(!!(await resendVerification.mutate()))}>
              Send the link again
            </button>
          )}
        </p>
      )}
      <Problem error={resendVerification.error} />
      <section aria-label="Orders">
        <h2>Orders</h2>
        {isLoading ? (
          <p>Loading</p>
        ) : !orders.length ? (
          <p>No orders {page ? "on this page" : "yet"}.</p>
        ) : (
          <table className="list">
            <thead>
              <tr>
                <th scope="col">Order</th>
                <th scope="col">Date</th>
                <th scope="col">Equipment</th>
                <th scope="col">State</th>
                <th scope="col" className="num">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id}>
                  <th scope="row">
                    <a href={`#/orders/${o.id}`}>#{o.number}</a>
                  </th>
                  <td>{day(o.createdAt)}</td>
                  <td>{o.items.map((i) => `${i.quantity} x ${i.title}`).join(", ")}</td>
                  <td>{orderState(o)}</td>
                  <td className="num">{formatMoney(o.total, o.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {page > 0 && (
          <button type="button" className="plain" onClick={() => setPage(page - 1)}>
            Newer orders
          </button>
        )}{" "}
        {orders.length === PAGE && (
          <button type="button" className="plain" onClick={() => setPage(page + 1)}>
            Older orders
          </button>
        )}
      </section>
      <MyGiftCards />
      <Addresses />
      <section aria-label="Sign-in and data">
        <h2>Sign-in and data</h2>
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            setSaved(false);
            const { name, currentPassword, newPassword } = read(form);
            if (await update.mutate({ name, ...(newPassword && { currentPassword, newPassword }) })) {
              form.reset();
              setSaved(true);
            }
          }}
        >
          <Field key={customer?.name} label="Name" name="name" required defaultValue={customer?.name} autoComplete="name" />
          <Field label="Current password" name="currentPassword" type="password" autoComplete="current-password" />
          <Field label="New password" name="newPassword" type="password" minLength={10} autoComplete="new-password" />
          <button type="submit" disabled={update.isPending}>
            Save
          </button>
          {saved && <p role="status">Saved.</p>}
          <Problem error={update.error} />
        </form>
        <p className="actions">
          <button type="button" className="plain" onClick={() => logout.mutate()}>
            Sign out
          </button>
          <button type="button" className="plain" onClick={() => logoutEverywhere.mutate()}>
            Sign out everywhere
          </button>
          <button
            type="button"
            className="plain"
            onClick={async () => {
              const data = await exportData.mutate();
              if (data) saveFile(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), "my-data.json");
            }}
          >
            Download my data
          </button>
        </p>
        <details>
          <summary>Delete my account</summary>
          <form
            className="inline"
            onSubmit={(e) => {
              e.preventDefault();
              void deleteAccount.mutate(read(e.currentTarget).password ?? "");
            }}
          >
            <Field label="Your password" name="password" type="password" required autoComplete="current-password" />
            <button type="submit">Delete for good</button>
            <Problem error={deleteAccount.error} />
          </form>
        </details>
      </section>
    </>
  );
}

export const COUNTRIES = { US: "United States", CA: "Canada", GB: "United Kingdom", PK: "Pakistan" };
export function AddressFields({ saved }: { saved?: Address }) {
  return (
    <>
      <Field label="Full name" name="name" required autoComplete="name" defaultValue={saved?.name} />
      <Field label="Street address" name="line1" required autoComplete="address-line1" defaultValue={saved?.line1} />
      <Field label="Apartment or suite (optional)" name="line2" autoComplete="address-line2" defaultValue={saved?.line2} />
      <Field label="City" name="city" required autoComplete="address-level2" defaultValue={saved?.city} />
      <Field
        label="State or region"
        name="region"
        autoComplete="address-level1"
        defaultValue={saved?.region}
        hint="Two letters in the US, for example TX"
      />
      <Field label="ZIP or postal code" name="postalCode" required autoComplete="postal-code" defaultValue={saved?.postalCode} />
      <label>
        Country
        <select name="country" defaultValue={saved?.country ?? "US"}>
          {Object.entries(COUNTRIES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}
function Addresses() {
  const { addresses, saveAddress, removeAddress } = useCustomer();
  return (
    <section aria-label="Addresses">
      <h2>Addresses</h2>
      <table className="list">
        <tbody>
          {addresses.map((a) => (
            <tr key={a.id}>
              <th scope="row">{a.address.name}</th>
              <td>
                {[a.address.line1, a.address.city, a.address.region, a.address.postalCode, a.address.country].filter(Boolean).join(", ")}
              </td>
              <td>
                {a.isDefault ? (
                  "Used first"
                ) : (
                  <button
                    type="button"
                    className="plain"
                    onClick={() => saveAddress.mutate({ id: a.id, address: a.address, isDefault: true })}
                  >
                    Use first
                  </button>
                )}
              </td>
              <td>
                <button type="button" className="plain" onClick={() => removeAddress.mutate(a.id)}>
                  Remove
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <details>
        <summary>Add an address</summary>
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            if (await saveAddress.mutate({ address: read(form) as unknown as Address })) form.reset();
          }}
        >
          <AddressFields />
          <button type="submit" disabled={saveAddress.isPending}>
            Save address
          </button>
          <Problem error={saveAddress.error} />
        </form>
      </details>
    </section>
  );
}

export function ResetPasswordPage({ token }: { token: string }) {
  const { resetPassword } = useAuth();
  const [done, setDone] = useState(false);
  return done ? (
    <>
      <h1>Password changed</h1>
      <p>
        Every device has been signed out. <a href="#/account">Sign in</a>
      </p>
    </>
  ) : (
    <>
      <h1>Choose a new password</h1>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (await resetPassword.mutate({ token, password: read(e.currentTarget).password ?? "" })) setDone(true);
        }}
      >
        <Field
          label="New password"
          name="password"
          type="password"
          required
          minLength={10}
          autoComplete="new-password"
          hint="At least 10 characters"
        />
        <button type="submit" disabled={resetPassword.isPending}>
          Change password
        </button>
        <Problem error={resetPassword.error} />
      </form>
    </>
  );
}
export function VerifyEmailPage({ token }: { token: string }) {
  const { verifyEmail } = useAuth();
  const [done, setDone] = useState(false);
  // A button, not an effect: mail scanners open links, and that must not use up the token.
  return done ? (
    <>
      <h1>Email confirmed</h1>
      <p>
        <a href="#/account">Go to your account</a>
      </p>
    </>
  ) : (
    <>
      <h1>Confirm your email</h1>
      <button type="button" disabled={verifyEmail.isPending} onClick={async () => setDone(!!(await verifyEmail.mutate(token)))}>
        Confirm email
      </button>
      <Problem error={verifyEmail.error} />
    </>
  );
}
