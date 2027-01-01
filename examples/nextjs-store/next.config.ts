import type { NextConfig } from "next";

/** No other site may put the shop in a frame, and browsers must not guess file types. */
const headers = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];
const config: NextConfig = {
  reactStrictMode: true,
  turbopack: { root: `${import.meta.dirname}/../..` },
  poweredByHeader: false,
  headers: async () => [{ source: "/:path*", headers }],
};
export default config;
