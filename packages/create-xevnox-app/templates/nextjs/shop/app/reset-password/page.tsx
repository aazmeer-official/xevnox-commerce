import type { Metadata } from "next";
import { ResetPasswordView } from "@/components/account";

// The address holds a secret, so it must not travel to other sites or into a search engine.
export const metadata: Metadata = { title: "New password", referrer: "no-referrer", robots: { index: false } };
export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  return <ResetPasswordView token={(await searchParams).token ?? ""} />;
}
