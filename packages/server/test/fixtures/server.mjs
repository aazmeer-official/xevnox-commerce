// A server in its own process, so the crash tests can kill it. It uses the real Stripe library against a local stand-in for Stripe's API.
import { buildApp, createPool } from "@xevnox/commerce-server";
import { stripeProvider } from "@xevnox/commerce-stripe";
import Stripe from "stripe";

const client = new Stripe("sk_test_dummy", {
  host: "127.0.0.1",
  port: Number(process.env.STRIPE_PORT),
  protocol: "http",
  maxNetworkRetries: 0,
  timeout: 60_000,
  telemetry: false,
});
const pool = createPool(process.env.DATABASE_URL);
const { app, worker } = await buildApp({
  pool,
  enableMock: true,
  rateLimitMax: 10_000,
  strictRateLimitMax: 10_000,
  providers: [stripeProvider({ secretKey: "sk_test_dummy", webhookSecret: "whsec_test_only", client })],
});
worker.start();
const url = await app.listen({ port: 0, host: "127.0.0.1" });
console.log(`ready ${url}`);
process.on("SIGTERM", async () => {
  await app.close();
  await pool.end();
});
