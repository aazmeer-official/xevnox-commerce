/** Currencies whose minor unit equals the major unit, following Stripe's list. Intl is not used here because its data disagrees (PKR). */
const ZERO_DECIMAL = new Set(["bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga", "pyg", "rwf", "vnd", "vuv", "xaf", "xof", "xpf"]);
export const minorDigits = (currency: string): number => (ZERO_DECIMAL.has(currency.toLowerCase()) ? 0 : 2);
export const formatAmount = (minor: number, currency: string): string =>
  `${(minor / 10 ** minorDigits(currency)).toFixed(minorDigits(currency))} ${currency.toUpperCase()}`;
