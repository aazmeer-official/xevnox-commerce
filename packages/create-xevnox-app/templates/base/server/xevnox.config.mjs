// Payment providers, email and your own rules are plugins. Install the package, then add it here. For example Stripe:
//   npm install @xevnox/commerce-stripe --workspace server
//   import { stripePlugin } from "@xevnox/commerce-stripe";
//   plugins: [stripePlugin({ secretKey: process.env.STRIPE_SECRET_KEY, webhookSecret: process.env.STRIPE_WEBHOOK_SECRET })]
// Keys belong in .env, never in this file.
export default { plugins: [] };
