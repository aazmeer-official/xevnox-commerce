"use client";
import { useAuth, useReviews } from "@xevnox/commerce-next";
import Link from "next/link";
import { useState } from "react";
import { text } from "./address";
import { Problem, Stars } from "./bits";

export function Reviews({ slug }: { slug: string }) {
  const { reviews, submit } = useReviews(slug, { limit: 20 });
  const { isSignedIn } = useAuth();
  const [sent, setSent] = useState<string>();
  return (
    <section aria-label="Reviews">
      <h2>What buyers say</h2>
      {reviews?.average ? <Stars value={reviews.average} count={reviews.total} /> : <p>Nobody has written about this piece yet.</p>}
      <ul className="reviews">
        {reviews?.items.map((r) => (
          <li key={r.id}>
            <h3>{r.title || `${r.rating} of 5`}</h3>
            <Stars value={r.rating} />
            {r.body && <p>{r.body}</p>}
            <p className="detail">
              {r.author}, {new Date(r.createdAt).toLocaleDateString("en-GB", { dateStyle: "long" })}
            </p>
            {r.reply && <p>Taana: {r.reply}</p>}
          </li>
        ))}
      </ul>
      {sent ? (
        <p role="status">{sent}</p>
      ) : isSignedIn ? (
        <details>
          <summary>Write a review</summary>
          <form
            className="fields narrow"
            onSubmit={async (e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              const review = await submit.mutate({
                rating: Number(form.get("rating")),
                title: text(form, "title"),
                body: text(form, "body"),
              });
              if (review)
                setSent(
                  review.status === "approved" ? "Thank you. Your review is online." : "Thank you. We read every review before it appears.",
                );
            }}
          >
            <label className="wide">
              Rating
              <select name="rating" defaultValue="5">
                <option value="5">5, would buy it again</option>
                <option value="4">4, good</option>
                <option value="3">3, all right</option>
                <option value="2">2, not what I hoped</option>
                <option value="1">1, a mistake</option>
              </select>
            </label>
            <label className="wide">
              In a few words <input name="title" maxLength={100} />
            </label>
            <label className="wide">
              The cloth, the cut, the fit <textarea name="body" rows={4} maxLength={2000} />
            </label>
            <button type="submit" className="button" disabled={submit.isPending}>
              Publish review
            </button>
            <Problem error={submit.error} />
          </form>
        </details>
      ) : (
        <p>
          <Link href="/account">Sign in</Link> to write about a piece you have received.
        </p>
      )}
    </section>
  );
}
