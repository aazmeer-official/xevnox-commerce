"use client";
import { useState } from "react";
import { day, Field, Problem, read, useMoney } from "./bits";
import { type TrackedOrder, useAuth, useGuestOrder, useOrder, useOrders } from "./commerce";
import { Link } from "./nav";

export function AccountView() {
  const { customer, isSignedIn, isLoading, logout } = useAuth();
  const { orders } = useOrders();
  const money = useMoney();
  if (isLoading) return <p>Loading</p>;
  if (!isSignedIn) return <SignIn />;
  return (
    <>
      <h1>Hello {customer?.name}</h1>
      <button type="button" className="quiet" onClick={() => void logout.mutate()}>
        Sign out
      </button>
      <h2>Your orders</h2>
      {orders.length ? (
        <table>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id}>
                <th scope="row">
                  <Link href={`/account/orders/${o.id}`}>Order {o.number}</Link>
                </th>
                <td>{day(o.createdAt)}</td>
                <td>{o.status === "cancelled" ? "cancelled" : o.fulfillmentStatus}</td>
                <td>{money(o.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>Nothing ordered yet.</p>
      )}
    </>
  );
}

function SignIn() {
  const { login, register, requestPasswordReset } = useAuth();
  const [view, setView] = useState<"login" | "register" | "forgotten">("login");
  const [sent, setSent] = useState(false);
  const titles = { login: "Sign in", register: "Create account", forgotten: "Forgotten password" };
  return (
    <>
      <h1>{titles[view]}</h1>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const { email = "", password = "", name = "" } = read(e.currentTarget);
          if (view === "login") await login.mutate({ email, password });
          else if (view === "register") await register.mutate({ email, password, name });
          else setSent(!!(await requestPasswordReset.mutate(email)));
        }}
      >
        {view === "register" && <Field label="Name" name="name" autoComplete="name" />}
        <Field label="Email" name="email" type="email" autoComplete="email" />
        {view !== "forgotten" && (
          <Field
            label="Password"
            name="password"
            type="password"
            minLength={view === "register" ? 10 : undefined}
            autoComplete={view === "register" ? "new-password" : "current-password"}
          />
        )}
        <button type="submit" disabled={login.isPending || register.isPending}>
          {view === "forgotten" ? "Send link" : titles[view]}
        </button>
        <p role="status">{sent && "If there is an account with this email, a link is on its way."}</p>
        <Problem error={view === "login" ? login.error : view === "register" ? register.error : requestPasswordReset.error} />
      </form>
      <p>
        {(["login", "register", "forgotten"] as const)
          .filter((v) => v !== view)
          .map((v) => (
            <button key={v} type="button" className="quiet" onClick={() => setView(v)}>
              {titles[v]}
            </button>
          ))}
      </p>
    </>
  );
}

export function CustomerOrderView({ id }: { id: string }) {
  const { order, isLoading, error } = useOrder(id);
  return <OrderSheet order={order} isLoading={isLoading} message={error?.message} />;
}
/** The link in every order email leads here, also without an account. */
export function TrackView({ token }: { token: string }) {
  const { order, isLoading, error } = useGuestOrder(token || undefined);
  return <OrderSheet order={order} isLoading={isLoading} message={error?.message ?? "Open the link in your order email."} />;
}
function OrderSheet({ order, isLoading, message }: { order: TrackedOrder | undefined; isLoading: boolean; message?: string }) {
  const money = useMoney();
  if (isLoading) return <p>Loading</p>;
  if (!order)
    return (
      <>
        <h1>We cannot show this order</h1>
        <p>{message}</p>
      </>
    );
  return (
    <>
      <h1>Order {order.number}</h1>
      <p>
        {day(order.createdAt)}, {order.status === "cancelled" ? "cancelled" : order.fulfillmentStatus}
      </p>
      {order.shipment && (
        <p>
          {order.shipment.carrier ?? "Parcel"} {order.shipment.trackingNumber}{" "}
          {order.shipment.trackingUrl && (
            <a href={order.shipment.trackingUrl} rel="noreferrer">
              Follow the parcel
            </a>
          )}
        </p>
      )}
      <table>
        <tbody>
          {order.items.map((i) => (
            <tr key={i.id}>
              <th scope="row">
                {i.quantity} x {i.title}
              </th>
              <td>{money(i.unitPrice * i.quantity)}</td>
            </tr>
          ))}
          <tr className="total">
            <th scope="row">Total with shipping and tax</th>
            <td>{money(order.total)}</td>
          </tr>
        </tbody>
      </table>
      {order.amountDue > 0 && <p>{money(order.amountDue)} to pay in cash on delivery.</p>}
    </>
  );
}

/** Both are opened from an email. They wait for a click, because some mail programs open every link by themselves. */
export function ResetPasswordView({ token }: { token: string }) {
  const { resetPassword } = useAuth();
  const [done, setDone] = useState(false);
  if (done)
    return (
      <>
        <h1>Your password is changed</h1>
        <Link href="/account">Sign in</Link>
      </>
    );
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setDone(!!(await resetPassword.mutate({ token, password: read(e.currentTarget).password ?? "" })));
      }}
    >
      <h1>Choose a new password</h1>
      <Field label="New password" name="password" type="password" minLength={10} autoComplete="new-password" />
      <button type="submit">Save</button>
      <Problem error={resetPassword.error} />
    </form>
  );
}
export function VerifyEmailView({ token }: { token: string }) {
  const { verifyEmail } = useAuth();
  const [done, setDone] = useState(false);
  return (
    <>
      <h1>{done ? "Thank you, your email is confirmed" : "Confirm your email"}</h1>
      {!done && (
        <button type="button" onClick={async () => setDone(!!(await verifyEmail.mutate(token)))}>
          Confirm
        </button>
      )}
      <Problem error={verifyEmail.error} />
    </>
  );
}
