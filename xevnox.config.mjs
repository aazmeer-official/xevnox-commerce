// Loaded by `xevnox serve`. The server itself knows nothing about specific providers: they are added here.
// A provider is on when all of its variables are set. With only some of them the server refuses to start instead of guessing.
import { easypaisaPlugin } from "@xevnox/commerce-easypaisa";
import { jazzcashPlugin } from "@xevnox/commerce-jazzcash";
import { smtpPlugin } from "@xevnox/commerce-smtp";
import { stripePlugin } from "@xevnox/commerce-stripe";

const { env } = process;
function whenSet(names, create) {
  const missing = names.filter((n) => !env[n]);
  if (missing.length === names.length) return [];
  if (missing.length) throw new Error(`Also set ${missing.join(", ")}, or leave out ${names.filter((n) => env[n]).join(", ")}`);
  return [create(...names.map((n) => env[n]))];
}
const list = (value) => value?.split(",").map((v) => v.trim());

export default {
  plugins: [
    ...whenSet(["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"], (secretKey, secrets) =>
      stripePlugin({ secretKey, webhookSecret: list(secrets) }),
    ),
    ...whenSet(
      ["JAZZCASH_MERCHANT_ID", "JAZZCASH_PASSWORD", "JAZZCASH_INTEGRITY_SALT", "JAZZCASH_ENVIRONMENT"],
      (merchantId, password, integritySalt, environment) =>
        jazzcashPlugin({ merchantId, password, integritySalt, environment, methods: list(env.JAZZCASH_METHODS || "wallet") }),
    ),
    ...whenSet(
      ["EASYPAISA_STORE_ID", "EASYPAISA_ACCOUNT_NUMBER", "EASYPAISA_USERNAME", "EASYPAISA_PASSWORD", "EASYPAISA_ENVIRONMENT"],
      (storeId, accountNumber, username, password, environment) =>
        easypaisaPlugin({ storeId, accountNumber, username, password, environment, methods: list(env.EASYPAISA_METHODS || "account") }),
    ),
    ...whenSet(["SMTP_HOST", "SMTP_PORT", "SMTP_FROM"], (host, port, from) =>
      smtpPlugin({
        host,
        port: Number(port),
        from,
        user: env.SMTP_USER || undefined,
        password: env.SMTP_PASSWORD || undefined,
        allowInsecure: env.SMTP_INSECURE === "true",
      }),
    ),
  ],
};
