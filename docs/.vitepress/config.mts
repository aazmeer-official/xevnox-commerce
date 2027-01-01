import { defineConfig } from "vitepress";

const page = (text: string, link: string) => ({ text, link });
const docs = (text: string, file: string) => page(text, `/docs/${file}`);
// The site shows the same files that people read in the repository: the documents in its root and the guides in docs/.
export default defineConfig({
  title: "XEVNOX Commerce",
  // GitHub Pages shows a project below its name.
  base: process.env.DOCS_BASE ?? "/",
  description: "Headless commerce backend and TypeScript SDK",
  srcDir: "..",
  srcExclude: ["examples/**", "packages/create-xevnox-app/templates/**", "**/CHANGELOG.md", ".*/**", "packages/*/dist/**"],
  rewrites: { "docs/index.md": "index.md" },
  cleanUrls: true,
  ignoreDeadLinks: "localhostLinks",
  themeConfig: {
    search: { provider: "local" },
    nav: [docs("Guide", "guide/introduction"), page("HTTP API", "/API_DOCUMENTATION"), page("Release notes", "/RELEASE_NOTES")],
    outline: [2, 3],
    sidebar: [
      {
        text: "Start",
        items: [
          docs("What it is", "guide/introduction"),
          docs("A new shop in one command", "guide/new-shop"),
          docs("The server in your project", "guide/server-in-your-project"),
          page("Environment setup", "/ENVIRONMENT_SETUP"),
          docs("Quick start", "guide/quick-start"),
          docs("AI assistants", "guide/ai-assistants"),
          page("Architecture", "/ARCHITECTURE"),
        ],
      },
      {
        text: "Build a storefront",
        items: [
          docs("Products", "storefront/products"),
          docs("Categories and collections", "storefront/categories"),
          docs("Cart", "storefront/cart"),
          docs("Checkout", "storefront/checkout"),
          docs("Orders and returns", "storefront/orders"),
          docs("Customer accounts", "storefront/customers"),
          docs("Errors", "storefront/errors"),
          docs("TypeScript", "storefront/typescript"),
        ],
      },
      {
        text: "Integrations",
        items: [
          docs("React", "integrations/react"),
          docs("Next.js", "integrations/nextjs"),
          docs("Plain JavaScript", "integrations/vanilla"),
        ],
      },
      {
        text: "Money",
        items: [
          page("Payments", "/PAYMENTS"),
          docs("Stripe", "payments/stripe"),
          page("JazzCash", "/packages/commerce-jazzcash/README"),
          page("Easypaisa", "/packages/commerce-easypaisa/README"),
          page("Gift cards", "/GIFT_CARDS"),
          page("Payment security", "/PAYMENT_SECURITY"),
        ],
      },
      {
        text: "Run the store",
        items: [
          docs("Admin dashboard", "admin/dashboard"),
          docs("Admin SDK", "admin/sdk"),
          docs("Inventory", "admin/inventory"),
          docs("Discounts", "admin/discounts"),
          docs("Shipping", "admin/shipping"),
          docs("Taxes", "admin/taxes"),
          docs("Numbers and reports", "admin/analytics"),
          docs("Emails", "admin/emails"),
        ],
      },
      { text: "Extend", items: [page("Webhooks", "/WEBHOOKS"), docs("Plugins", "extend/plugins")] },
      {
        text: "Operate",
        items: [
          page("Deployment", "/DEPLOYMENT"),
          page("Docker", "/DOCKER"),
          page("Database", "/DATABASE"),
          page("Security", "/SECURITY"),
          page("Troubleshooting", "/TROUBLESHOOTING"),
          docs("Hosted service", "operate/hosted"),
          docs("FAQ", "operate/faq"),
        ],
      },
      {
        text: "Project",
        items: [
          page("Release readiness", "/project/RELEASE_READINESS"),
          page("Module status", "/project/MODULE_STATUS"),
          page("What only you can do", "/project/EXTERNAL_BLOCKERS"),
          page("Benchmark", "/BENCHMARK"),
          page("Scope", "/FINAL_PROJECT_SCOPE"),
          page("Requirements", "/MASTER_CHECKLIST"),
          page("Testing", "/TESTING"),
          page("CI and releases", "/CI_CD"),
          page("Contributing", "/CONTRIBUTING"),
          page("Release notes", "/RELEASE_NOTES"),
          page("HTTP API", "/API_DOCUMENTATION"),
        ],
      },
    ],
  },
});
