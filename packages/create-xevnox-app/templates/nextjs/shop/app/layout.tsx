import "./shop.css";
import { NextCommerceProvider } from "@xevnox/commerce-next";
import type { Metadata } from "next";
import Link from "next/link";
import { CartLink } from "@/components/cart";

export const metadata: Metadata = { title: { default: "__TITLE__", template: "%s, __TITLE__" } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <NextCommerceProvider>
          <header className="site">
            <Link className="name" href="/">
              __TITLE__
            </Link>
            <Link href="/account">Account</Link>
            <CartLink />
          </header>
          <main>{children}</main>
        </NextCommerceProvider>
      </body>
    </html>
  );
}
