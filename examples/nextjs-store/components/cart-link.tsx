"use client";
import { useCart } from "@xevnox/commerce-next";
import Link from "next/link";

export function CartLink() {
  const { itemCount } = useCart();
  return <Link href="/cart">Bag{itemCount > 0 && ` (${itemCount})`}</Link>;
}
