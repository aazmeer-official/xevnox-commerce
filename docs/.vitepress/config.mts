import { defineConfig } from "vitepress";

const SITE = "https://aazmeer-official.github.io/xevnox-commerce/";
const IMAGE = "https://raw.githubusercontent.com/aazmeer-official/xevnox-commerce/main/docs/images/social.png";
const page = (text: string, link: string) => ({ text, link });
const docs = (text: string, file: string) => page(text, `/docs/${file}`);
// The site shows the same files that people read in the repository: the documents in its root and the guides in docs/.
export default defineConfig({
  title: "XEVNOX Commerce",
  // GitHub Pages shows a project below its name.
  base: process.env.DOCS_BASE ?? "/",
  description: "Open-source headless ecommerce backend for Node.js and PostgreSQL, with cash on delivery, a dashboard and a TypeScript SDK",
  lang: "en",
  sitemap: { hostname: SITE },
  head: [
    ["meta", { property: "og:type", content: "website" }],
    ["meta", { property: "og:site_name", content: "XEVNOX Commerce" }],
    ["meta", { property: "og:image", content: IMAGE }],
    ["meta", { name: "twitter:card", content: "summary_large_image" }],
    ["meta", { name: "twitter:image", content: IMAGE }],
  ],
  // What search engines and shared links show for each page.
  transformPageData(data) {
    const url = SITE + data.relativePath.replace(/(^|\/)index\.md$/, "$1").replace(/\.md$/, "");
    const text = data.description || "Open-source headless ecommerce with cash on delivery, self-hosted";
    data.frontmatter.head ??= [];
    data.frontmatter.head.push(
      ["link", { rel: "canonical", href: url }],
      ["meta", { property: "og:url", content: url }],
      ["meta", { property: "og:title", content: data.title || "XEVNOX Commerce" }],
      ["meta", { property: "og:description", content: text }],
    );
  },
  srcDir: "..",
  srcExclude: ["examples/**", "packages/create-xevnox-app/templates/**", "**/CHANGELOG.md", ".*/**", "packages/*/dist/**"],
  rewrites: { "docs/index.md": "index.md" },
  cleanUrls: true,
  ignoreDeadLinks: "localhostLinks",
  markdown: {
    config(md) {
      // GitHub draws ```mermaid blocks by itself. Here the theme does it, see theme/Diagram.ts.
      const fence = md.renderer.rules.fence!;
      md.renderer.rules.fence = (tokens, i, options, env, self) =>
        tokens[i]!.info.trim() === "mermaid"
          ? `<Diagram code="${encodeURIComponent(tokens[i]!.content)}" />`
          : fence(tokens, i, options, env, self);
    },
  },
  themeConfig: {
    search: { provider: "local" },
    nav: [
      docs("Guide", "guide/introduction"),
      docs("Tutorial", "guide/tutorial"),
      docs("Handbook", "handbook/README"),
      docs("Reference", "reference/sdk"),
      docs("All pages", "README"),
    ],
    outline: [2, 3],
    sidebar: [
      {
        text: "Start",
        items: [
          docs("What it is", "guide/introduction"),
          docs("Concepts", "guide/concepts"),
          docs("Installation", "guide/install"),
          docs("A new shop in one command", "guide/new-shop"),
          docs("Tutorial: from an empty page", "guide/tutorial"),
          docs("Quick start for the SDK", "guide/quick-start"),
          docs("The server in your project", "guide/server-in-your-project"),
          page("Environment setup", "/ENVIRONMENT_SETUP"),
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
          page("Cash on delivery", "/PAYMENTS#cash-on-delivery"),
          docs("Stripe", "payments/stripe"),
          page("JazzCash", "/packages/commerce-jazzcash/README"),
          page("Easypaisa", "/packages/commerce-easypaisa/README"),
          page("Gift cards", "/GIFT_CARDS"),
          page("Payment security", "/PAYMENT_SECURITY"),
        ],
      },
      {
        text: "Handbook for shop owners",
        items: [docs("Handbook", "handbook/README"), docs("Roman Urdu: Dukaan ki kitaab", "handbook/roman-urdu")],
      },
      {
        text: "Run the store",
        items: [
          docs("Logins, roles and keys", "admin/dashboard"),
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
          docs("Going live, step by step", "operate/going-live"),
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
        text: "Reference",
        items: [
          docs("SDK for shops", "reference/sdk"),
          docs("Admin SDK", "reference/admin"),
          docs("React hooks", "reference/react"),
          docs("Types", "reference/types"),
          page("HTTP API", "/API_DOCUMENTATION"),
        ],
      },
      {
        text: "Project",
        items: [
          page("Release readiness", "/project/RELEASE_READINESS"),
          page("Module status", "/project/MODULE_STATUS"),
          page("What only you can do", "/project/EXTERNAL_BLOCKERS"),
          page("Benchmark", "/BENCHMARK"),
          page("Known limitations", "/project/KNOWN_LIMITATIONS"),
          page("Testing", "/TESTING"),
          page("CI and releases", "/CI_CD"),
          page("Contributing", "/CONTRIBUTING"),
          page("Release notes", "/RELEASE_NOTES"),
          page("History", "/project/history/README"),
        ],
      },
    ],
  },
});
