import type { Metadata } from "next";
import { AccountOrder } from "@/components/order-details";

export const metadata: Metadata = { title: "Order" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <AccountOrder id={(await params).id} />;
}
