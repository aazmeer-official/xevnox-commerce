import {
  formatMoney,
  type Product,
  useAddToCart,
  useAuth,
  useCollections,
  useProduct,
  useProducts,
  useRelatedProducts,
  useReviews,
} from "@xevnox/commerce-react";
import { useState } from "react";
import { go, useCurrency } from "./app";
import { day, Field, Problem, read } from "./forms";

const COLUMNS = ["Weight", "Connection", "Power"];
const stockOf = (p: Product) => p.variants.reduce((n, v) => n + v.available, 0);
function Stock({ count }: { count: number }) {
  return (
    <span className={count === 0 ? "stock none" : count <= 5 ? "stock low" : "stock"}>
      {count === 0 ? "Out of stock" : count <= 5 ? `${count} left` : "In stock"}
    </span>
  );
}

/** The whole range as one comparison table: the specifications are the storefront. */
export function RangePage({ category, collection, search }: { category?: string; collection?: string; search?: string }) {
  const [inStock, setInStock] = useState(false);
  const { products, isLoading, error, isEmpty, refetch } = useProducts({
    category,
    collection,
    search,
    kind: "physical", // Gift cards have nothing to compare. They have a page of their own.
    inStock: inStock || undefined,
    sort: collection ? undefined : "price_asc",
    limit: 50,
  });
  const currency = useCurrency();
  const chosen = useCollections().collections.find((c) => c.slug === collection);
  const title = search !== undefined ? `Results for ${search}` : (chosen?.title ?? category ?? "Seven things that do one job each");
  return (
    <>
      <div className="intro">
        <h1>{title}</h1>
        {chosen ? (
          <p>{chosen.description}</p>
        ) : (
          !category && search === undefined && <p>Read across to compare. Every number here is measured, not rounded up.</p>
        )}
        <label className="switch">
          <input type="checkbox" checked={inStock} onChange={(e) => setInStock(e.target.checked)} /> Only what is in stock
        </label>
      </div>
      {error ? (
        <p role="alert">
          {error.message}{" "}
          <button type="button" onClick={refetch}>
            Try again
          </button>
        </p>
      ) : isLoading ? (
        <p>Loading the range</p>
      ) : isEmpty ? (
        <p>{inStock ? "Nothing here is in stock right now." : "Nothing matches. Try one word, for example usb."}</p>
      ) : (
        <table className="range">
          <thead>
            <tr>
              <th scope="col" colSpan={2}>
                Equipment
              </th>
              {COLUMNS.map((c) => (
                <th key={c} scope="col">
                  {c}
                </th>
              ))}
              <th scope="col">Stock</th>
              <th scope="col" className="num">
                Price
              </th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id} onClick={() => go(`/product/${p.slug}`)}>
                <td className="shot">
                  <img src={p.images[0]} alt="" width={96} height={96} />
                </td>
                <th scope="row">
                  <a href={`#/product/${p.slug}`} onClick={(e) => e.stopPropagation()}>
                    {p.title}
                  </a>
                </th>
                {COLUMNS.map((c) => (
                  <td key={c} data-label={c}>
                    {p.attributes[c] ?? "-"}
                  </td>
                ))}
                <td data-label="Stock">
                  <Stock count={stockOf(p)} />
                </td>
                <td className="num">{formatMoney(Math.min(...p.variants.map((v) => v.price)), currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

export function ProductPage({ slug }: { slug: string }) {
  const { product, isLoading, notFound, error } = useProduct(slug);
  if (isLoading) return <p>Loading</p>;
  if (notFound)
    return (
      <>
        <h1>We do not make that</h1>
        <p>
          <a href="#/">See all equipment</a>
        </p>
      </>
    );
  if (!product) return <p role="alert">{error?.message}</p>;
  return <Detail key={product.id} product={product} />;
}
function Detail({ product: p }: { product: Product }) {
  const currency = useCurrency();
  const add = useAddToCart();
  const [id, setId] = useState((p.variants.find((v) => v.available) ?? p.variants[0]!).id);
  const [quantity, setQuantity] = useState(1);
  const variant = p.variants.find((v) => v.id === id) ?? p.variants[0]!;
  const option = Object.keys(variant.options)[0];
  const voucher = p.kind === "gift_card";
  const physical = p.kind === "physical";
  return (
    <>
      <article className="detail">
        {p.images[0] ? (
          <img src={p.images[0]} alt={p.title} width={800} height={800} />
        ) : (
          <div className="dial" aria-hidden="true">
            {formatMoney(variant.price, currency)}
          </div>
        )}
        <div>
          <h1>{p.title}</h1>
          <p>{p.description}</p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const { variant: _v, quantity: _q, ...recipient } = read(e.currentTarget);
              if (await add.mutate(variant.id, quantity, voucher ? recipient : undefined)) go("/cart");
            }}
          >
            {p.variants.length > 1 && (
              <label>
                {option}
                <select name="variant" value={variant.id} onChange={(e) => setId(e.target.value)}>
                  {p.variants.map((v) => (
                    <option key={v.id} value={v.id}>
                      {voucher ? v.title : `${v.title}, ${formatMoney(v.price, currency)}`}
                      {v.available ? "" : " (out of stock)"}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {voucher && (
              <>
                <Field
                  label="Send the code to"
                  name="recipientEmail"
                  type="email"
                  autoComplete="off"
                  hint="Leave it empty to get it yourself"
                />
                <Field label="Their name" name="recipientName" maxLength={200} autoComplete="off" />
                <Field label="A line from you" name="message" maxLength={500} />
              </>
            )}
            <label>
              Quantity
              <input
                name="quantity"
                type="number"
                min={1}
                max={Math.min(99, Math.max(1, variant.available))}
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
              />
            </label>
            <p className="price">
              {formatMoney(variant.price * quantity, currency)}{" "}
              {variant.compareAtPrice && <s>{formatMoney(variant.compareAtPrice * quantity, currency)}</s>}
            </p>
            {physical && <Stock count={variant.available} />}
            <button type="submit" disabled={!variant.available || add.isPending}>
              {variant.available ? "Add to cart" : "Out of stock"}
            </button>
            <Problem error={add.error} />
          </form>
          <table className="specs">
            <caption>Specifications</caption>
            <tbody>
              {Object.entries({ ...p.attributes, "Order code": variant.sku }).map(([k, v]) => (
                <tr key={k}>
                  <th scope="row">{k}</th>
                  <td>{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>
      {physical && <ReviewList slug={p.slug} />}
      {physical && <Related slug={p.slug} />}
    </>
  );
}

function Related({ slug }: { slug: string }) {
  const { products } = useRelatedProducts(slug, 3);
  const currency = useCurrency();
  if (!products.length) return null;
  return (
    <section aria-label="Works with it">
      <h2>On the same desk</h2>
      <table className="list">
        <tbody>
          {products.map((p) => (
            <tr key={p.id}>
              <th scope="row">
                <a href={`#/product/${p.slug}`}>{p.title}</a>
              </th>
              <td>{p.attributes.Connection}</td>
              <td className="num">{formatMoney(Math.min(...p.variants.map((v) => v.price)), currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** A bar per star, like a level meter. The numbers next to it say the same. */
function ReviewList({ slug }: { slug: string }) {
  const { reviews, submit } = useReviews(slug, { limit: 20 });
  const { isSignedIn } = useAuth();
  const [sent, setSent] = useState("");
  return (
    <section aria-label="Reviews">
      <h2>{reviews?.average ? `Rated ${reviews.average} of 5 by ${reviews.total}` : "Not rated yet"}</h2>
      {!!reviews?.total && (
        <table className="meter">
          <tbody>
            {(["5", "4", "3", "2", "1"] as const).map((star) => (
              <tr key={star}>
                <th scope="row">{star}</th>
                <td>
                  <span style={{ width: `${(reviews.distribution[star] / reviews.total) * 100}%` }} />
                </td>
                <td className="num">{reviews.distribution[star]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {reviews?.items.map((r) => (
        <article key={r.id} className="review">
          <h3>
            {r.rating} of 5{r.title && `: ${r.title}`}
          </h3>
          {r.body && <p>{r.body}</p>}
          <p>
            <small>
              {r.author}, {day(r.createdAt)}
            </small>
          </p>
          {r.reply && <p>Kilohertz: {r.reply}</p>}
        </article>
      ))}
      {sent ? (
        <p role="status">{sent}</p>
      ) : isSignedIn ? (
        <details>
          <summary>Write a review</summary>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const { rating, title, body } = read(e.currentTarget);
              const review = await submit.mutate({ rating: Number(rating), title, body });
              if (review) setSent(review.status === "approved" ? "Your review is online." : "We read your review before it appears.");
            }}
          >
            <label>
              Rating
              <select name="rating" defaultValue="5">
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>
                    {n} of 5
                  </option>
                ))}
              </select>
            </label>
            <Field label="Headline" name="title" maxLength={120} />
            <label>
              What you measured, heard or noticed
              <textarea name="body" rows={4} maxLength={4000} />
            </label>
            <button type="submit" disabled={submit.isPending}>
              Publish
            </button>
            <Problem error={submit.error} />
          </form>
        </details>
      ) : (
        <p>
          <a href="#/account">Sign in</a> to rate equipment you have received.
        </p>
      )}
    </section>
  );
}
