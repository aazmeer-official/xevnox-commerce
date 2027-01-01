import "@fontsource-variable/anybody/wdth.css";
import "@fontsource-variable/karla/wght.css";
import "./globals.css";
import { NextCommerceProvider } from "@xevnox/commerce-next";
import type { Metadata } from "next";
import Link from "next/link";
import { CartLink } from "@/components/cart-link";

export const metadata: Metadata = {
  title: { default: "Taana", template: "%s | Taana" },
  description: "Clothes cut from cloth we can name.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <NextCommerceProvider>
          <header className="site">
            <Link className="mark" href="/">
              Taana
            </Link>
            <nav aria-label="Main">
              <Link href="/shop">Shop</Link>
              <Link href="/gift-cards">Gift cards</Link>
              <Link href="/account">Account</Link>
              <CartLink />
            </nav>
          </header>
          <main id="main">{children}</main>
          <footer className="site">
            <p>Taana is the warp: the threads that are on the loom before anything else happens.</p>
            <p>
              <Link href="/track">Find an order</Link>
            </p>
            <p>This is a demo store. Payments are simulated, nothing is shipped and the reviews are samples.</p>
          </footer>
        </NextCommerceProvider>
      </body>
    </html>
  );
}
