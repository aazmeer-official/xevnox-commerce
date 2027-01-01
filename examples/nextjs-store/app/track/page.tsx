import type { Metadata } from "next";
import { TrackedOrderView } from "@/components/order-details";

// Whoever has the token sees the order, so it must not leak through the Referer header or a search engine.
export const metadata: Metadata = { title: "Your order", referrer: "no-referrer", robots: "noindex" };
export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  return <TrackedOrderView token={(await searchParams).token ?? ""} />;
}
