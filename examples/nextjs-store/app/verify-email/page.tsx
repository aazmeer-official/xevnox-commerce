import type { Metadata } from "next";
import { VerifyEmail } from "@/components/account";

export const metadata: Metadata = { title: "Confirm email", referrer: "no-referrer" };
export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  return <VerifyEmail token={(await searchParams).token ?? ""} />;
}
