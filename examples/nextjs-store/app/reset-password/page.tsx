import type { Metadata } from "next";
import { ResetPassword } from "@/components/account";

// The token is in the address, so it must not leak through the Referer header.
export const metadata: Metadata = { title: "New password", referrer: "no-referrer" };
export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  return <ResetPassword token={(await searchParams).token ?? ""} />;
}
