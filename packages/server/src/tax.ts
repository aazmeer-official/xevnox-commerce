import { many, type Q } from "./db.js";
import { CommerceError, reasonOf } from "./errors.js";
import type { TaxRate } from "./pricing.js";
import { type Destination, withTimeout } from "./shipping.js";

export interface TaxRequest extends Destination {
  storeId: string;
  currency: string;
  lines: { variantId: string; taxClass: string; unitPrice: number; quantity: number }[];
}
/** For an outside tax service. It returns rates; the amounts are always calculated here, so rounding is the same everywhere. */
export interface TaxProvider {
  readonly name: string;
  rates(request: TaxRequest): Promise<TaxRate[]>;
}

/** A rate for a region replaces the rate of its country for the same tax class. The names of classes are the store's own. */
export async function storeTaxRates(q: Q, storeId: string, to: { country: string; region?: string }): Promise<TaxRate[]> {
  return many(
    q,
    `SELECT DISTINCT ON (tax_class) tax_class AS "taxClass", name, rate_bps AS "rateBps", applies_to_shipping AS "appliesToShipping" FROM tax_rates
    WHERE store_id=$1 AND country=$2 AND (region='' OR lower(region)=lower($3)) ORDER BY tax_class, region=''`,
    [storeId, to.country, to.region ?? ""],
  );
}
export async function providerTaxRates(provider: TaxProvider, request: TaxRequest, log: (message: string) => void): Promise<TaxRate[]> {
  try {
    const rates = await withTimeout(
      Promise.resolve().then(() => provider.rates(structuredClone(request))),
      5_000,
      `Tax provider ${provider.name}`,
    );
    for (const r of rates)
      if (!Number.isInteger(r.rateBps) || r.rateBps < 0 || r.rateBps > 10_000)
        throw new Error(`Tax provider ${provider.name} returned an invalid rate`);
    return rates.map((r) => ({
      name: String(r.name || "Tax"),
      rateBps: r.rateBps,
      taxClass: r.taxClass || "standard",
      appliesToShipping: !!r.appliesToShipping,
    }));
  } catch (e) {
    log(reasonOf(e));
    // Selling without tax would leave the store owing it, so the checkout waits instead.
    throw new CommerceError("PLUGIN_ERROR", "Tax cannot be calculated right now, please try again");
  }
}
