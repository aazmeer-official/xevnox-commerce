import type { Metadata } from "next";
import { OrderView } from "@/components/order";

export const metadata: Metadata = { title: "Your order" };
export default function Page() {
  return <OrderView />;
}
