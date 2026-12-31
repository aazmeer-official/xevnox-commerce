import { defineConfig } from "vitepress";

const page = (text: string, link: string) => ({ text, link });
export default defineConfig({
  title: "XEVNOX Commerce",
  description: "Headless commerce backend and TypeScript SDK",
  cleanUrls: true,
  ignoreDeadLinks: "localhostLinks",
  srcExclude: ["README.md"],
  themeConfig: {
    search: { provider: "local" },
    nav: [page("Guide", "/guide/introduction"), page("HTTP API", "/reference/http-api")],
    outline: [2, 3],
    sidebar: [
      {
        text: "Start",
        items: [
          page("What it is", "/guide/introduction"),
          page("Architecture", "/guide/architecture"),
          page("Installation", "/guide/installation"),
          page("Quick start", "/guide/quick-start"),
          page("Configuration", "/guide/configuration"),
        ],
      },
      {
        text: "Build a storefront",
        items: [
          page("Products", "/storefront/products"),
          page("Categories", "/storefront/categories"),
          page("Cart", "/storefront/cart"),
          page("Checkout", "/storefront/checkout"),
          page("Orders", "/storefront/orders"),
          page("Customer accounts", "/storefront/customers"),
          page("Errors", "/storefront/errors"),
          page("TypeScript", "/storefront/typescript"),
        ],
      },
      {
        text: "Integrations",
        items: [
          page("React", "/integrations/react"),
          page("Next.js", "/integrations/nextjs"),
          page("Plain JavaScript", "/integrations/vanilla"),
        ],
      },
      { text: "Payments", items: [page("How payments work", "/payments/overview"), page("Stripe", "/payments/stripe")] },
      {
        text: "Run the store",
        items: [
          page("Admin dashboard", "/admin/dashboard"),
          page("Admin SDK", "/admin/sdk"),
          page("Inventory", "/admin/inventory"),
          page("Discounts", "/admin/discounts"),
          page("Shipping", "/admin/shipping"),
          page("Taxes", "/admin/taxes"),
          page("Analytics", "/admin/analytics"),
          page("Emails", "/admin/emails"),
        ],
      },
      { text: "Extend", items: [page("Webhooks", "/extend/webhooks"), page("Plugins", "/extend/plugins")] },
      {
        text: "Operate",
        items: [
          page("Deployment", "/operate/deployment"),
          page("Security", "/operate/security"),
          page("Troubleshooting", "/operate/troubleshooting"),
          page("FAQ", "/operate/faq"),
        ],
      },
      {
        text: "Reference",
        items: [page("HTTP API", "/reference/http-api"), page("Decision: payment reconciliation", "/architecture/payment-reconciliation")],
      },
    ],
  },
});
