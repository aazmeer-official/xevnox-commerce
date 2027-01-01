import { formatMoney, type GiftCard, type Quote, useAuth, useCommerce, useGiftCards } from "@xevnox/commerce-react";
import { useState } from "react";
import { Field, Problem, read } from "./forms";

const state = (c: GiftCard) =>
  c.status === "active"
    ? formatMoney(c.balance, c.currency)
    : { expired: "expired", disabled: "switched off", inactive: "not active yet" }[c.status];

export function GiftCardsPage() {
  const commerce = useCommerce();
  const { isSignedIn } = useAuth();
  const { save } = useGiftCards();
  const [found, setFound] = useState<{ card: GiftCard; code: string; saved?: boolean }>();
  const [problem, setProblem] = useState("");
  return (
    <>
      <h1>Worth exactly what it says</h1>
      <p>A gift card pays for equipment, tax and shipping. What is left stays on the card for next time.</p>
      <p>
        <a className="button" href="#/product/gift-card">
          Buy a gift card
        </a>
      </p>
      <form
        className="inline"
        onSubmit={async (e) => {
          e.preventDefault();
          const code = read(e.currentTarget).code ?? "";
          setProblem("");
          setFound(undefined);
          try {
            setFound({ card: await commerce.giftCards.balance(code), code });
          } catch (error) {
            setProblem((error as Error).message);
          }
        }}
      >
        <Field label="Code on your card" name="code" required autoComplete="off" />
        <button type="submit">Show balance</button>
      </form>
      {problem && <p role="alert">{problem}</p>}
      {found && (
        <table className="specs">
          <caption>Card ending in {found.card.hint}</caption>
          <tbody>
            <tr>
              <th scope="row">Balance</th>
              <td>{state(found.card)}</td>
            </tr>
            <tr>
              <th scope="row">Valid until</th>
              <td>
                {found.card.expiresAt ? new Date(found.card.expiresAt).toLocaleDateString("en-US", { dateStyle: "long" }) : "no end date"}
              </td>
            </tr>
          </tbody>
        </table>
      )}
      {found && isSignedIn && found.card.status === "active" && (
        <p>
          {found.saved ? (
            "Saved in your account."
          ) : (
            <button
              type="button"
              className="plain"
              onClick={async () => {
                if (await save.mutate(found.code)) setFound({ ...found, saved: true });
              }}
            >
              Save it in my account
            </button>
          )}
        </p>
      )}
      <Problem error={save.error} />
    </>
  );
}

/** At the checkout: cards that should pay, typed in or saved in the account. */
export function GiftCardInput({ quote }: { quote: Quote | undefined }) {
  const cards = useGiftCards();
  const typed = quote?.giftCards.filter((c) => !cards.applied.ids.includes(c.id)) ?? [];
  return (
    <section aria-label="Gift cards">
      {cards.saved
        .filter((c) => c.status === "active" && c.balance > 0)
        .map((c) => (
          <label key={c.id} className="switch">
            <input type="checkbox" checked={cards.applied.ids.includes(c.id)} onChange={() => cards.toggleSaved(c.id)} /> My gift card
            ending in {c.hint} <span>{state(c)}</span>
          </label>
        ))}
      {typed.map((c) => (
        <p key={c.id}>
          Gift card ending in {c.hint} is used.{" "}
          <button type="button" className="plain" onClick={() => cards.remove(c.hint)}>
            Remove card
          </button>
        </p>
      ))}
      <form
        className="inline"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          if (await cards.apply.mutate(read(form).code ?? "")) form.reset();
        }}
      >
        <Field label="Gift card code" name="code" required autoComplete="off" />
        <button type="submit" className="plain" disabled={cards.apply.isPending}>
          Use card
        </button>
        <Problem error={cards.apply.error} />
      </form>
    </section>
  );
}

export function MyGiftCards() {
  const { saved, save } = useGiftCards();
  return (
    <section aria-label="Gift cards">
      <h2>Gift cards</h2>
      {saved.length > 0 && (
        <table className="list">
          <thead>
            <tr>
              <th scope="col">Ends in</th>
              <th scope="col">Valid until</th>
              <th scope="col" className="num">
                Balance
              </th>
            </tr>
          </thead>
          <tbody>
            {saved.map((c) => (
              <tr key={c.id}>
                <th scope="row">{c.hint}</th>
                <td>{c.expiresAt ? new Date(c.expiresAt).toLocaleDateString("en-US") : "no end date"}</td>
                <td className="num">{state(c)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form
        className="inline"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          if (await save.mutate(read(form).code ?? "")) form.reset();
        }}
      >
        <Field label="Add a card by its code" name="code" required autoComplete="off" />
        <button type="submit" disabled={save.isPending}>
          Save card
        </button>
        <Problem error={save.error} />
      </form>
    </section>
  );
}
