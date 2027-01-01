"use client";
import { formatMoney, type GiftCard, type Quote, useAuth, useCommerce, useGiftCards } from "@xevnox/commerce-next";
import Link from "next/link";
import { useEffect, useState } from "react";
import { text } from "./address";
import { Problem } from "./bits";

/** At the checkout: cards that should pay, typed in or saved in the account. */
export function GiftCardForm({ quote, currency }: { quote: Quote | undefined; currency: string }) {
  const cards = useGiftCards();
  const savedOnes = cards.saved.filter((c) => c.status === "active" && c.balance + c.held > 0);
  // From what was typed and not from the quote, so a card can also be taken away when the quote failed because of it.
  const typed = cards.applied.codes.map((code) => code.slice(-4).toUpperCase());
  const covered = (hint: string) => quote?.giftCards.find((c) => c.hint === hint)?.amount;
  return (
    <section aria-label="Gift cards">
      {savedOnes.map((c) => (
        <label key={c.id} className="option">
          <input type="checkbox" checked={cards.applied.ids.includes(c.id)} onChange={() => cards.toggleSaved(c.id)} /> Use my gift card
          ending in {c.hint}
          <span>{formatMoney(c.balance + c.held, currency)}</span>
        </label>
      ))}
      {typed.map((hint) => (
        <p key={hint} className="coupon">
          Gift card ending in {hint} {covered(hint) === undefined ? "is used" : `pays ${formatMoney(covered(hint)!, currency)}`}.{" "}
          <button type="button" className="text" onClick={() => cards.remove(hint)}>
            Remove card
          </button>
        </p>
      ))}
      <form
        className="coupon"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          if (await cards.apply.mutate(text(new FormData(form), "giftCard"))) form.reset();
        }}
      >
        <label>
          Gift card code <input name="giftCard" required autoComplete="off" />
        </label>
        <button type="submit" disabled={cards.apply.isPending}>
          Use card
        </button>
        <Problem error={cards.apply.error} />
      </form>
    </section>
  );
}

const stateOf = (c: GiftCard, currency: string) =>
  ({
    active: `${formatMoney(c.balance, currency)} left${c.expiresAt ? `, valid until ${new Date(c.expiresAt).toLocaleDateString("en-GB", { dateStyle: "long" })}` : ""}`,
    expired: "expired",
    disabled: "switched off",
    inactive: "not active yet",
  })[c.status];

/** The page /gift-cards: what is left on a card. */
export function GiftCardBalance() {
  const commerce = useCommerce();
  const { isSignedIn } = useAuth();
  const { save } = useGiftCards();
  const [found, setFound] = useState<{ card: GiftCard; code: string; saved?: boolean }>();
  const [problem, setProblem] = useState("");
  return (
    <>
      <h2>What is left on my card</h2>
      <form
        className="coupon"
        onSubmit={async (e) => {
          e.preventDefault();
          const code = text(new FormData(e.currentTarget), "code");
          setProblem("");
          setFound(undefined);
          try {
            setFound({ card: await commerce.giftCards.balance(code), code });
          } catch (error) {
            setProblem((error as Error).message);
          }
        }}
      >
        <label>
          Code <input name="code" required autoComplete="off" />
        </label>
        <button type="submit">Look it up</button>
      </form>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {found && (
        <div role="status">
          <p>
            The card ending in {found.card.hint} has {stateOf(found.card, found.card.currency)}.
          </p>
          {isSignedIn && found.card.status === "active" && !found.saved && (
            <button
              type="button"
              className="button plain"
              disabled={save.isPending}
              onClick={async () => {
                if (await save.mutate(found.code)) setFound({ ...found, saved: true });
              }}
            >
              Save it in my account
            </button>
          )}
          {found.saved && (
            <p>
              It is saved in <Link href="/account">your account</Link>.
            </p>
          )}
          <Problem error={save.error} />
        </div>
      )}
    </>
  );
}

/** In the account: saved cards and every movement on them. */
export function MyGiftCards() {
  const { saved, save } = useGiftCards();
  return (
    <>
      <h2>Gift cards</h2>
      {saved.map((c) => (
        <details key={c.id} className="order">
          <summary>
            Ending in {c.hint}: {stateOf(c, c.currency)}
          </summary>
          <Movements card={c} />
        </details>
      ))}
      <form
        className="coupon"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          if (await save.mutate(text(new FormData(form), "code"))) form.reset();
        }}
      >
        <label>
          Add a card by its code <input name="code" required autoComplete="off" />
        </label>
        <button type="submit" disabled={save.isPending}>
          Save card
        </button>
        <Problem error={save.error} />
      </form>
      <p>
        <Link href="/shop/gift-card">Buy a gift card</Link>
      </p>
    </>
  );
}
const MOVES: Record<string, string> = {
  issue: "Card created",
  hold: "Set aside for a checkout",
  release: "Given back",
  capture: "Paid",
  refund: "Refunded to the card",
  adjust: "Corrected by the shop",
  void: "Cancelled",
};
function Movements({ card }: { card: GiftCard }) {
  const commerce = useCommerce();
  const [entries, setEntries] = useState<Awaited<ReturnType<typeof commerce.customers.giftCards.get>>["entries"]>();
  useEffect(() => {
    commerce.customers.giftCards.get(card.id).then(
      (c) => setEntries(c.entries),
      () => setEntries([]),
    );
  }, [commerce, card.id]);
  if (!entries) return <p>Loading</p>;
  return (
    <table className="plain">
      <tbody>
        {entries.map((e) => (
          <tr key={`${e.createdAt}-${e.kind}-${e.balanceAfter}`}>
            <th scope="row">
              {MOVES[e.kind]}
              {e.orderNumber && ` (order #${e.orderNumber})`}
            </th>
            <td>{new Date(e.createdAt).toLocaleDateString("en-GB")}</td>
            <td>{e.amount === 0 ? "" : formatMoney(e.amount, card.currency)}</td>
            <td>{formatMoney(e.balanceAfter, card.currency)} left</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
