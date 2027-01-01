import { useAuth, useCart, useCategories, useCollections, useStore } from "@xevnox/commerce-react";
import { type ReactNode, useEffect, useSyncExternalStore } from "react";
import { AccountPage, ResetPasswordPage, VerifyEmailPage } from "./account";
import { CartPage } from "./cart";
import { CheckoutPage } from "./checkout";
import { GiftCardsPage } from "./gift-cards";
import { AccountOrderPage, TrackPage } from "./order";
import { OrderPage } from "./payment";
import { ProductPage, RangePage } from "./range";

/** A tiny hash router. Use your own router in a real project: the hooks do not depend on one. */
export const useHash = () =>
  useSyncExternalStore(
    (l) => {
      addEventListener("hashchange", l);
      return () => removeEventListener("hashchange", l);
    },
    () => location.hash.slice(1) || "/",
  );
export const go = (path: string) => {
  location.hash = path;
};
export const useCurrency = (): string => useStore().info?.currency ?? "usd";

export function App() {
  const [path = "/", query = ""] = useHash().split("?");
  const [, page, id] = path.split("/");
  const params = new URLSearchParams(query);
  const { categories } = useCategories();
  const { collections } = useCollections();
  const { customer } = useAuth();
  const { itemCount } = useCart();
  useEffect(() => {
    if (path) scrollTo(0, 0);
  }, [path]);
  const name = id && decodeURIComponent(id);
  const views: Record<string, () => ReactNode> = {
    "": () => <RangePage />,
    range: () => <RangePage category={name} />,
    collection: () => <RangePage collection={name} />,
    search: () => <RangePage search={params.get("q") ?? ""} />,
    product: () => <ProductPage slug={id!} />,
    cart: () => <CartPage />,
    checkout: () => <CheckoutPage />,
    order: () => <OrderPage />,
    "gift-cards": () => <GiftCardsPage />,
    account: () => <AccountPage />,
    orders: () => <AccountOrderPage id={id!} />,
    track: () => <TrackPage token={params.get("token") ?? ""} />,
    "verify-email": () => <VerifyEmailPage token={params.get("token") ?? ""} />,
    "reset-password": () => <ResetPasswordPage token={params.get("token") ?? ""} />,
  };
  const entry = (href: string, label: ReactNode) => (
    <a key={href} href={`#${href}`} aria-current={path === href ? "page" : undefined}>
      {label}
    </a>
  );
  return (
    <div className="shell">
      <header>
        <a className="mark" href="#/">
          Kilohertz
        </a>
        <search>
          <form
            className="find"
            onSubmit={(e) => {
              e.preventDefault();
              go(`/search?${new URLSearchParams({ q: String(new FormData(e.currentTarget).get("q")) })}`);
            }}
          >
            <input name="q" type="search" aria-label="Search" placeholder="usb, bluetooth, desk" required />
          </form>
        </search>
        <nav aria-label="Categories">
          {entry("/", "All equipment")}
          {categories
            .filter((c) => c.name !== "gift cards")
            .map((c) =>
              entry(
                `/range/${encodeURIComponent(c.name)}`,
                <>
                  {c.name} <span>{c.products}</span>
                </>,
              ),
            )}
          {collections.map((c) => entry(`/collection/${c.slug}`, c.title))}
          {entry("/gift-cards", "Gift cards")}
        </nav>
        <nav aria-label="You">{entry("/account", customer ? customer.name : "Sign in")}</nav>
        <a className="cart" href="#/cart">
          Cart <b>{itemCount}</b>
        </a>
        <p className="note">Demo store. Payments are simulated, nothing is shipped and the reviews are samples.</p>
      </header>
      <main>
        {(
          views[page ?? ""] ??
          (() => (
            <>
              <h1>No such page</h1>
              <p>
                <a href="#/">See all equipment</a>
              </p>
            </>
          ))
        )()}
      </main>
    </div>
  );
}
