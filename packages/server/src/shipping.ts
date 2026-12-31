import { many, type Q } from "./db.js";
import { CommerceError, fail } from "./errors.js";

export interface ShippingRequest {
  country: string;
  region?: string;
  city?: string;
  postalCode?: string;
  currency: string;
  subtotal: number;
  weightGrams: number;
  items: { variantId: string; sku: string; quantity: number; unitPrice: number; weightGrams: number }[];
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

export async function storeMethods(q: Q, storeId: string, country: string, weightGrams: number): Promise<ShippingOption[]> {
  return many(
    q,
    `SELECT id, name, price + price_per_kg * ceil($3::numeric / 1000)::bigint AS price, free_over AS "freeOver" FROM shipping_methods
    WHERE store_id=$1 AND active AND country IN ($2,'*') AND (max_weight_grams IS NULL OR max_weight_grams >= $3) ORDER BY 3, id`,
    [storeId, country, weightGrams],
  );
}

export class Shipping {
  constructor(
    private providers: ShippingProvider[],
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
    const own = await storeMethods(q, storeId, request.country, request.weightGrams);
    const quoted = await Promise.all(
      this.providers.map((p) =>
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
  async providerRate(id: string, request: ShippingRequest): Promise<ShippingOption> {
    const provider =
      this.providers.find((p) => id.startsWith(`${p.name}:`)) ?? fail("SHIPPING_UNAVAILABLE", "Shipping method is not available");
    let rates: ShippingOption[];
    try {
      rates = await this.rates(provider, request);
    } catch (e) {
      this.log((e as Error).message);
      throw new CommerceError("PLUGIN_ERROR", "This shipping method cannot be priced right now");
    }
    return rates.find((r) => r.id === id) ?? fail("SHIPPING_UNAVAILABLE", "Shipping method is not available for this address");
  }
}
