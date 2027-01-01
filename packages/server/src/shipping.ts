import { many, type Q } from "./db.js";
import { CommerceError, fail, reasonOf } from "./errors.js";

export interface Destination {
  country: string;
  region?: string;
  city?: string;
  postalCode?: string;
}
export interface ShippingRequest extends Destination {
  currency: string;
  subtotal: number;
  weightGrams: number;
  items: {
    variantId: string;
    sku: string;
    quantity: number;
    unitPrice: number;
    weightGrams: number;
    lengthMm?: number | null;
    widthMm?: number | null;
    heightMm?: number | null;
  }[];
}
export interface ShippingRate {
  id: string;
  name: string;
  price: number;
}
export interface ShippingProvider {
  readonly name: string;
  /** Prices are integer minor units. They are requested again at checkout, so rate ids must stay stable for the same request. */
  quote(request: ShippingRequest): Promise<ShippingRate[]>;
}
export interface ShippingOption {
  id: string;
  name: string;
  price: number;
  freeOver: number | null;
}

export async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The store's own methods. A method belongs to a zone, and a zone is a list of countries that can be narrowed to regions.
 * Fallback zones ("rest of the world") count only where no other zone matches.
 */
export async function storeMethods(
  q: Q,
  storeId: string,
  to: { country: string; region?: string },
  weightGrams: number,
): Promise<ShippingOption[]> {
  return many(
    q,
    `WITH zones AS (SELECT id, fallback FROM shipping_zones WHERE store_id=$1 AND (countries @> ARRAY[$2] OR countries @> ARRAY['*'])
      AND (cardinality(regions)=0 OR lower($4) IN (SELECT lower(r) FROM unnest(regions) r)))
    SELECT m.id, m.name, m.price + m.price_per_kg * ceil($3::numeric / 1000)::bigint AS price, m.free_over AS "freeOver" FROM shipping_methods m JOIN zones z ON z.id=m.zone_id
    WHERE m.store_id=$1 AND m.active AND (m.max_weight_grams IS NULL OR m.max_weight_grams >= $3) AND (NOT z.fallback OR NOT EXISTS (SELECT 1 FROM zones WHERE NOT fallback)) ORDER BY 3, m.id`,
    [storeId, to.country, weightGrams, to.region ?? ""],
  );
}

export class Shipping {
  constructor(
    private providers: ShippingProvider[],
    private disabled: (storeId: string) => Promise<ReadonlySet<string>> = async () => new Set(),
    private log: (message: string) => void = console.error,
  ) {}

  private async rates(p: ShippingProvider, request: ShippingRequest): Promise<ShippingOption[]> {
    const rates = await withTimeout(
      Promise.resolve().then(() => p.quote(structuredClone(request))),
      5_000,
      `Shipping provider ${p.name}`,
    );
    for (const r of rates)
      if (!Number.isSafeInteger(r.price) || r.price < 0) throw new Error(`Shipping provider ${p.name} returned an invalid price`);
    return rates.map((r) => ({ id: `${p.name}:${r.id}`, name: r.name, price: r.price, freeOver: null }));
  }
  /** One broken provider must not hide the other options. */
  async options(q: Q, storeId: string, request: ShippingRequest): Promise<ShippingOption[]> {
    const off = await this.disabled(storeId);
    const own = await storeMethods(q, storeId, request, request.weightGrams);
    const quoted = await Promise.all(
      this.providers
        .filter((p) => !off.has(p.name))
        .map((p) =>
          this.rates(p, request).catch((e: Error) => {
            this.log(e.message);
            return [];
          }),
        ),
    );
    return [...own, ...quoted.flat()];
  }
  isProviderRate(id: string) {
    return id.includes(":");
  }
  async providerRate(storeId: string, id: string, request: ShippingRequest): Promise<ShippingOption> {
    const off = await this.disabled(storeId);
    const provider =
      this.providers.find((p) => id.startsWith(`${p.name}:`) && !off.has(p.name)) ??
      fail("SHIPPING_UNAVAILABLE", "Shipping method is not available");
    let rates: ShippingOption[];
    try {
      rates = await this.rates(provider, request);
    } catch (e) {
      this.log(reasonOf(e));
      throw new CommerceError("PLUGIN_ERROR", "This shipping method cannot be priced right now");
    }
    return rates.find((r) => r.id === id) ?? fail("SHIPPING_UNAVAILABLE", "Shipping method is not available for this address");
  }
}
