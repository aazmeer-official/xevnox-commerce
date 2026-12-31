import { useCart, useCategories, useCommerce } from "@xevnox/commerce-react";
import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { CartPage } from "./cart";
import { CheckoutPage, OrderPage } from "./checkout";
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

/** The store's currency, loaded once through the SDK client. */
export function useCurrency(): string {
  const commerce = useCommerce();
  const [currency, setCurrency] = useState("usd");
  useEffect(() => {
    commerce.store.get().then(
      (s) => setCurrency(s.currency),
      () => undefined,
    );
  }, [commerce]);
  return currency;
}

export function App() {
  const path = useHash();
  const [, page, id] = path.split("/");
  const { categories } = useCategories();
  const { itemCount } = useCart();
  useEffect(() => {
    if (path) scrollTo(0, 0);
  }, [path]);
  const views: Record<string, () => ReactNode> = {
    "": () => <RangePage />,
    range: () => <RangePage category={id && decodeURIComponent(id)} />,
    product: () => <ProductPage slug={id!} />,
    cart: () => <CartPage />,
    checkout: () => <CheckoutPage />,
    order: () => <OrderPage />,
  };
  const active = (href: string) => (path === href ? "page" : undefined);
  return (
    <div className="shell">
      <header>
        <a className="mark" href="#/">
          Kilohertz
        </a>
        <nav aria-label="Categories">
          <a href="#/" aria-current={active("/")}>
            All equipment
          </a>
          {categories.map((c) => (
            <a key={c.name} href={`#/range/${encodeURIComponent(c.name)}`} aria-current={active(`/range/${encodeURIComponent(c.name)}`)}>
              {c.name} <span>{c.products}</span>
            </a>
          ))}
        </nav>
        <a className="cart" href="#/cart">
          Cart <b>{itemCount}</b>
        </a>
        <p className="note">Demo store. Payments are simulated and nothing is shipped.</p>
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
