import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { CommerceError, definePlugin, type Intent, type IntentStatus, type PaymentProvider } from "@xevnox/commerce-server";
import { z } from "zod";

/*
 * What this is built on, and how sure it is:
 *   Confirmed on JazzCash's own pages (payments.jazzcash.com.pk/SandboxDocumentation): the field names, the way pp_SecureHash is made
 *   (their worked example is in our tests), response codes 000, 121 and 124, and the fields of a status inquiry.
 *   Not confirmed there, taken from open source integrations: the exact addresses below. Accounts differ, so compare them with your
 *   merchant portal and pass `urls` if yours are different.
 * What proves a payment: an answer that carries JazzCash's signature, a state of "Completed" and the payment code 000 or 121. The documented
 * inquiry has no amount. It was signed by us when the request was made, which is the one exception (amountSignedByUs) to the rule that a
 * provider must report it. Whatever the answer repeats (reference, amount, currency, merchant) has to be ours.
 * Because of that, anything this code does not recognise counts as "pending". It is never read as paid.
 */
const HOSTS = { sandbox: "https://sandbox.jazzcash.com.pk", production: "https://payments.jazzcash.com.pk" } as const;
export const defaultUrls = (environment: keyof typeof HOSTS) => ({
  wallet: `${HOSTS[environment]}/ApplicationAPI/API/Payment/DoMWalletTransaction`,
  inquiry: `${HOSTS[environment]}/ApplicationAPI/API/PaymentInquiry/Inquire`,
  page: `${HOSTS[environment]}/CustomerPortal/transactionmanagement/merchantform/`,
});

/** HMAC-SHA256 over the salt and all non-empty pp_ and ppmpf_ values, sorted by field name and joined with "&". The salt is also the key. */
export function secureHash(fields: Record<string, unknown>, salt: string): string {
  const values = Object.keys(fields)
    .filter(
      (k) => /^pp(mpf)?_/i.test(k) && k !== "pp_SecureHash" && fields[k] !== undefined && fields[k] !== null && String(fields[k]) !== "",
    )
    .sort()
    .map((k) => String(fields[k]));
  return createHmac("sha256", salt)
    .update([salt, ...values].join("&"))
    .digest("hex");
}
export function hashMatches(fields: Record<string, unknown>, salt: string): boolean {
  const given = Buffer.from(String(fields.pp_SecureHash ?? "").toLowerCase());
  const expected = Buffer.from(secureHash(fields, salt));
  return given.length === expected.length && timingSafeEqual(given, expected);
}
/** JazzCash expects Pakistan time as yyyyMMddHHmmss. */
export const jazzTime = (at: Date): string => new Date(at.getTime() + 5 * 3_600_000).toISOString().replace(/\D/g, "").slice(0, 14);

/**
 * The answer to an inquiry. pp_ResponseCode only says that the question was understood, so "000" there proves nothing about the payment.
 * The state is in pp_Status (or status) and in pp_PaymentResponseCode.
 */
export function inquiryStatus(answer: Record<string, unknown>): IntentStatus | "reversed" {
  const text = String(answer.pp_Status ?? answer.status ?? "")
    .trim()
    .toLowerCase();
  const code = String(answer.pp_PaymentResponseCode ?? "").trim();
  if (/^(reversed|refunded|voided)$/.test(text)) return "reversed";
  if (/^(failed|rejected|declined|dropped|expired|cancelled|canceled)$/.test(text)) return "failed";
  if (/^completed?$/.test(text) && (code === "000" || code === "121")) return "succeeded";
  return "pending";
}

export interface JazzCashOptions {
  merchantId: string;
  password: string;
  integritySalt: string;
  environment: "sandbox" | "production";
  /**
   * "wallet": the customer types a mobile number and confirms in the JazzCash app. Everything stays between two servers.
   * "page": JazzCash's own page, with cards. Its form needs the merchant password as a hidden field, so every customer can read it.
   * That is how JazzCash designed the page; the integrity salt, which protects the amounts, is never sent. Prefer "wallet" where you can.
   */
  methods?: ("wallet" | "page")[];
  urls?: Partial<ReturnType<typeof defaultUrls>>;
  fetch?: typeof fetch;
}
const phone = z
  .string()
  .transform((v) => v.replace(/[\s-]/g, "").replace(/^(\+92|0092|92)/, "0"))
  .pipe(z.string().regex(/^03\d{9}$/, "Enter a mobile number like 03001234567"));
const walletDetails = z.object({ mobileNumber: phone, cnicLast6: z.string().regex(/^\d{6}$/, "Enter the last 6 digits of your CNIC") });

export function jazzcashProviders(o: JazzCashOptions): PaymentProvider[] {
  const urls = { ...defaultUrls(o.environment), ...o.urls };
  const sign = (fields: Record<string, string>) => ({ ...fields, pp_SecureHash: secureHash(fields, o.integritySalt) });
  const post = async (url: string, fields: Record<string, string>): Promise<Record<string, unknown>> => {
    const res = await (o.fetch ?? fetch)(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(sign(fields)),
      signal: AbortSignal.timeout(20_000),
    });
    // The body is not repeated in the error: it can contain the password.
    if (!res.ok) throw new Error(`JazzCash responded ${res.status}`);
    const answer = (await res.json()) as Record<string, unknown>;
    if (answer.pp_SecureHash && !hashMatches(answer, o.integritySalt)) throw new Error("JazzCash's answer has a wrong signature");
    return answer;
  };
  const inquire = async (ref: string): Promise<Intent> => {
    const answer = await post(urls.inquiry, { pp_MerchantID: o.merchantId, pp_Password: o.password, pp_TxnRefNo: ref, pp_Version: "1.1" });
    const other = (field: string, ours: string) =>
      answer[field] !== undefined && answer[field] !== null && answer[field] !== "" && String(answer[field]) !== ours;
    if (other("pp_TxnRefNo", ref) || other("pp_MerchantID", o.merchantId)) throw new Error("JazzCash answered about another transaction");
    const status = inquiryStatus(answer);
    const paisa = /^\d+$/.test(String(answer.pp_Amount ?? "")) ? Number(answer.pp_Amount) : null;
    return {
      ref,
      clientSecret: "",
      status: status === "reversed" ? "cancelled" : status,
      // The documented answer has no amount. It was part of the signed request, so it cannot have been changed on the way.
      amount: paisa,
      currency: String(answer.pp_TxnCurrency || "PKR").toLowerCase(),
      // Without it, anybody between us and JazzCash could have written the answer.
      ...(status === "succeeded" && !answer.pp_SecureHash && { incomplete: "its signature" }),
      ...(status === "failed" && {
        failure: String(answer.pp_PaymentResponseMessage ?? answer.pp_ResponseMessage ?? "JazzCash declined the payment"),
      }),
    };
  };
  const common = (i: { ref: string; amount: number; expiresAt: Date }) => ({
    pp_Version: "1.1",
    pp_Language: "EN",
    pp_MerchantID: o.merchantId,
    pp_Password: o.password,
    pp_TxnRefNo: i.ref,
    pp_Amount: String(i.amount),
    pp_TxnCurrency: "PKR",
    pp_TxnDateTime: jazzTime(new Date()),
    // JazzCash refuses payments after this moment, which is also when our reservation ends.
    pp_TxnExpiryDateTime: jazzTime(i.expiresAt),
    pp_BillReference: i.ref,
    pp_Description: "Order payment",
  });
  /** At most 20 letters and digits, and always the same for the same payment. */
  const reference = (prefix: string) => (key: string) =>
    `${prefix}${createHash("sha256").update(key).digest("hex").slice(0, 18).toUpperCase()}`;
  const shared = {
    currencies: ["pkr"],
    /** There is no call that takes back a payment the customer may still confirm. */
    cancellable: false,
    amountSignedByUs: true,
    retrieveIntent: inquire,
    cancelIntent: async (ref: string): Promise<IntentStatus> => (await inquire(ref)).status,
    webhookReply: { pp_ResponseCode: "000", pp_ResponseMessage: "Received" },
    // No refund(): JazzCash documents one, but without an idempotency key, so repeating it after a lost answer could pay twice.
    // Staff refund in the JazzCash portal and confirm it in the dashboard.
    parseWebhook: (rawBody: Buffer) => {
      const text = rawBody.toString();
      const fields = Object.fromEntries(
        text.trimStart().startsWith("{") ? Object.entries(JSON.parse(text) as object) : new URLSearchParams(text),
      ) as Record<string, string>;
      if (!hashMatches(fields, o.integritySalt)) throw new Error("wrong pp_SecureHash");
      const ref = String(fields.pp_TxnRefNo ?? "");
      if (!ref) return null;
      return {
        // JazzCash has no event ids. The same message always gives the same one, and a later message with another result gives another.
        id: createHash("sha256").update(secureHash(fields, o.integritySalt)).digest("hex"),
        ref,
        type: "payment.updated" as const,
        ...(/^\d+$/.test(fields.pp_Amount ?? "") && { amount: Number(fields.pp_Amount) }),
        ...(fields.pp_TxnCurrency && { currency: fields.pp_TxnCurrency.toLowerCase() }),
      };
    },
  };

  const wallet: PaymentProvider = {
    ...shared,
    name: "jazzcash",
    fields: [
      { name: "mobileNumber", label: "JazzCash mobile number", pattern: "03[0-9]{9}" },
      { name: "cnicLast6", label: "Last 6 digits of your CNIC", pattern: "[0-9]{6}" },
    ],
    reference: reference("W"),
    async createIntent(i) {
      const ref = this.reference!(i.idempotencyKey);
      const waiting: Intent = { ref, clientSecret: "", status: "pending", amount: i.amount, currency: i.currency };
      // Called again for the same payment: show what became of the first request instead of sending a second one.
      if (i.repeated) return (await inquire(ref).catch(() => null)) ?? waiting;
      const parsed = walletDetails.safeParse(i.details);
      if (!parsed.success) throw new CommerceError("VALIDATION_ERROR", parsed.error.issues[0]!.message, { fields: this.fields });
      const answer = await post(urls.wallet, {
        ...common({ ref, amount: i.amount, expiresAt: i.expiresAt }),
        pp_TxnType: "MWALLET",
        pp_MobileNumber: parsed.data.mobileNumber,
        pp_CNIC: parsed.data.cnicLast6,
      });
      const code = String(answer.pp_ResponseCode ?? "");
      if (code === "000" || code === "121" || code === "124" || code === "") {
        // Even a clear "000" is checked with a second question, like every other way in which we could hear about a payment.
        return (await inquire(ref).catch(() => null)) ?? waiting;
      }
      return { ...waiting, status: "failed", failure: String(answer.pp_ResponseMessage ?? "JazzCash declined the payment") };
    },
  };
  const page: PaymentProvider = {
    ...shared,
    name: "jazzcash-page",
    reference: reference("P"),
    async createIntent(i) {
      const ref = this.reference!(i.idempotencyKey);
      if (!i.returnUrl)
        throw new Error("The JazzCash page needs PUBLIC_URL on the server and a payment return address in the store settings");
      const fields = sign({ ...common({ ref, amount: i.amount, expiresAt: i.expiresAt }), pp_TxnType: "", pp_ReturnURL: i.returnUrl });
      return {
        ref,
        clientSecret: "",
        status: "pending",
        amount: i.amount,
        currency: i.currency,
        action: { type: "form", url: urls.page, fields },
      };
    },
  };
  return (o.methods ?? ["wallet"]).map((m) => (m === "wallet" ? wallet : page));
}

const secret = z.string().min(1, "is required");
export const jazzcashPlugin = definePlugin({
  name: "jazzcash",
  version: "0.2.0",
  description: "JazzCash wallet and card page (Pakistan, PKR)",
  permissions: ["payments"],
  config: z
    .object({
      merchantId: secret,
      password: secret,
      integritySalt: secret,
      environment: z.enum(["sandbox", "production"]),
      methods: z
        .array(z.enum(["wallet", "page"]))
        .min(1)
        .optional(),
      urls: z.object({ wallet: z.url(), inquiry: z.url(), page: z.url() }).partial().strict().optional(),
    })
    .strict(),
  setup(context, config) {
    for (const provider of jazzcashProviders(config)) context.addPaymentProvider(provider);
  },
});
