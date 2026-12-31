import type { Metadata } from "next";
import { CartView } from "@/components/cart";

export const metadata: Metadata = { title: "Cart" };
export default function Page() {
  return <CartView />;
}
