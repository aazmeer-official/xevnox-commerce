"use client";
import type { Address } from "@xevnox/commerce-next";

export const COUNTRIES: Record<string, string> = {
  PK: "Pakistan",
  AE: "United Arab Emirates",
  GB: "United Kingdom",
  US: "United States",
};
export const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
export const readAddress = (form: FormData): Address => ({
  name: text(form, "name"),
  line1: text(form, "line1"),
  ...(text(form, "line2") && { line2: text(form, "line2") }),
  city: text(form, "city"),
  ...(text(form, "region") && { region: text(form, "region") }),
  ...(text(form, "postalCode") && { postalCode: text(form, "postalCode") }),
  country: text(form, "country"),
  ...(text(form, "phone") && { phone: text(form, "phone") }),
});

export function AddressFields({
  saved,
  onDestination,
}: {
  saved?: Address;
  /** Delivery and tax depend on the country and the province, so the checkout wants to know at once. */
  onDestination?: (to: { country?: string; region?: string }) => void;
}) {
  return (
    <>
      <label className="wide">
        Full name <input name="name" required autoComplete="name" defaultValue={saved?.name} />
      </label>
      <label className="wide">
        Street and house number <input name="line1" required autoComplete="address-line1" defaultValue={saved?.line1} />
      </label>
      <label className="wide">
        Flat or floor (optional) <input name="line2" autoComplete="address-line2" defaultValue={saved?.line2} />
      </label>
      <label>
        City <input name="city" required autoComplete="address-level2" defaultValue={saved?.city} />
      </label>
      <label>
        Postal code (optional) <input name="postalCode" autoComplete="postal-code" defaultValue={saved?.postalCode} />
      </label>
      <label>
        Province (optional)
        <input
          name="region"
          autoComplete="address-level1"
          defaultValue={saved?.region}
          onBlur={(e) => onDestination?.({ region: e.target.value.trim() || undefined })}
        />
      </label>
      <label>
        Phone for the courier (optional) <input name="phone" type="tel" autoComplete="tel" defaultValue={saved?.phone} />
      </label>
      <label className="wide">
        Country
        <select name="country" defaultValue={saved?.country ?? "PK"} onChange={(e) => onDestination?.({ country: e.target.value })}>
          {Object.entries(COUNTRIES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}
