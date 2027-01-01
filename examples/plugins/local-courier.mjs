// Example plugin: a city courier with its own rate, a checkout rule, and a log line for each paid order.
import { definePlugin } from "@xevnox/commerce-server";
import { z } from "zod";

export default definePlugin({
  name: "local-courier",
  version: "1.1.0",
  description: "Same-day delivery inside one city",
  // Only what the plugin uses. It works with the area of an address, so it does not ask for names or email addresses ("customer-data").
  permissions: ["shipping", "checkout:validate", "events:read"],
  config: z
    .object({
      city: z.string().min(1),
      price: z.number().int().min(0),
      maxWeightGrams: z.number().int().positive().default(10_000),
      blockedPostalCodes: z.array(z.string()).default([]),
    })
    .strict(),
  setup(context, config) {
    context.addShippingProvider({
      name: "local-courier",
      async quote(request) {
        const local = request.city?.trim().toLowerCase() === config.city.toLowerCase();
        return local && request.weightGrams <= config.maxWeightGrams
          ? [{ id: "same-day", name: "Same-day courier", price: config.price }]
          : [];
      },
    });
    context.addCheckoutValidator((checkout) =>
      config.blockedPostalCodes.includes(checkout.shippingAddress?.postalCode) ? "We do not deliver to this postal code" : undefined,
    );
    context.on("order.paid", (event) => context.logger.info(`order #${event.data.order.number} is ready to pack`));
  },
});
