import { AccountView, CustomerOrderView, ResetPasswordView, TrackView, VerifyEmailView } from "./components/account";
import { Problem, read } from "./components/bits";
import { CartLink, CartView } from "./components/cart";
import { CheckoutView } from "./components/checkout";
import { useCategories, useProduct, useProducts } from "./components/commerce";
import { Link, useAddress, useGo } from "./components/nav";
import { OrderView } from "./components/order";
import { ProductGrid, ProductView } from "./components/products";

export function App() {
  const { pathname, searchParams } = useAddress();
  const token = searchParams.get("token") ?? "";
  const [, area, second, third] = pathname.split("/");
  const page =
    pathname === "/" ? (
      <Home category={searchParams.get("category") ?? undefined} search={searchParams.get("search") ?? undefined} />
    ) : area === "products" && second ? (
      <ProductPage slug={second} />
    ) : area === "account" && second === "orders" && third ? (
      <CustomerOrderView id={third} />
    ) : (
      ({
        cart: <CartView />,
        checkout: <CheckoutView />,
        order: <OrderView />,
        account: <AccountView />,
        track: <TrackView token={token} />,
        "reset-password": <ResetPasswordView token={token} />,
        "verify-email": <VerifyEmailView token={token} />,
      }[area ?? ""] ?? <NotFound />)
    );
  return (
    <>
      <header className="site">
        <Link className="name" href="/">
          __TITLE__
        </Link>
        <Link href="/account">Account</Link>
        <CartLink />
      </header>
      <main>{page}</main>
    </>
  );
}
const NotFound = () => (
  <>
    <h1>This page does not exist</h1>
    <Link href="/">See all products</Link>
  </>
);

/** Show more than 50 products with limit and offset. */
function Home({ category, search }: { category?: string; search?: string }) {
  const { products, isLoading, error } = useProducts({ category, search, limit: 50 });
  const { categories } = useCategories();
  const go = useGo();
  return (
    <>
      <h1>{search ? `Results for ${search}` : (category ?? "All products")}</h1>
      <div className="filters">
        <Link href="/" aria-current={!category && !search ? "page" : undefined}>
          All
        </Link>
        {categories.map((c) => (
          <Link key={c.id} href={`/?category=${encodeURIComponent(c.name)}`} aria-current={c.name === category ? "page" : undefined}>
            {c.name}
          </Link>
        ))}
        <search>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              go(`/?${new URLSearchParams(read(e.currentTarget))}`);
            }}
          >
            <input key={search} name="search" type="search" aria-label="Search products" placeholder="Search" defaultValue={search} />
            <button type="submit" className="quiet">
              Search
            </button>
          </form>
        </search>
      </div>
      <Problem error={error} />
      {isLoading ? <p>Loading</p> : !error && <ProductGrid products={products} />}
    </>
  );
}
function ProductPage({ slug }: { slug: string }) {
  const { product, notFound, error } = useProduct(slug);
  if (notFound) return <NotFound />;
  if (error) return <Problem error={error} />;
  return product ? <ProductView key={product.id} product={product} /> : <p>Loading</p>;
}
