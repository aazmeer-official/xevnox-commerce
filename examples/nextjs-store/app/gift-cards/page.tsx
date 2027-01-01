import type { Metadata } from "next";
import Link from "next/link";
import { GiftCardBalance } from "@/components/gift-cards";

export const metadata: Metadata = { title: "Gift cards" };
export default function Page() {
  return (
    <>
      <h1 className="page">Let them pick the cloth</h1>
      <p className="measure">
        A gift card is money that only works here. It arrives by email, pays for cloth, cut and delivery, and whatever is left stays on the
        card.
      </p>
      <p>
        <Link className="button" href="/shop/gift-card">
          Buy a gift card
        </Link>
      </p>
      <GiftCardBalance />
    </>
  );
}
