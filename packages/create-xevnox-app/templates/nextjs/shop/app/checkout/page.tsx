import type { Metadata } from "next";
import { CheckoutView } from "@/components/checkout";

export const metadata: Metadata = { title: "Check out" };
export default function Page() {
  return <CheckoutView />;
}
