"use client";
import { CommerceError } from "@xevnox/commerce";
import { CommerceProvider } from "@xevnox/commerce-react";
import type { ReactNode } from "react";

/**
 * Reads NEXT_PUBLIC_COMMERCE_API_URL and NEXT_PUBLIC_COMMERCE_PUBLIC_KEY, which Next.js inlines into the browser bundle.
 * They are written out in full because Next.js only replaces the exact expression.
 */
export function NextCommerceProvider({ children }: { children: ReactNode }) {
  const apiUrl = process.env.NEXT_PUBLIC_COMMERCE_API_URL;
  const publicKey = process.env.NEXT_PUBLIC_COMMERCE_PUBLIC_KEY;
  if (!apiUrl || !publicKey)
    throw new CommerceError("CONFIG_ERROR", "Set NEXT_PUBLIC_COMMERCE_API_URL and NEXT_PUBLIC_COMMERCE_PUBLIC_KEY", 0);
  return <CommerceProvider config={{ apiUrl, publicKey }}>{children}</CommerceProvider>;
}
