// Loaded by `xevnox serve`. Add plugins here; the server package itself knows nothing about specific providers.
import { stripePlugin } from "@xevnox/commerce-stripe";

const { STRIPE_SECRET_KEY: secretKey, STRIPE_WEBHOOK_SECRET: webhookSecret } = process.env;
if (!secretKey !== !webhookSecret) throw new Error("Set both STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET, or neither");

export default { plugins: secretKey ? [stripePlugin({ secretKey, webhookSecret })] : [] };
