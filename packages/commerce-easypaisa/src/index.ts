import { createHash } from "node:crypto";
import { CommerceError, definePlugin, type Intent, type IntentStatus, neverSent, type PaymentProvider } from "@xevnox/commerce-server";
import { z } from "zod";

/*
 * Easypaisa's REST interface (version 4). Its Merchant Integration Guide 4.1.2 is not a public web page any more. The requests, answers and
 * codes below come from excerpts of that guide and agree with two independent open source integrations. Nothing here was tried with a real
 * merchant account, so do that in the staging environment before you go live.
 *
 * Easypaisa has no signed webhook we could check, so none is accepted. The server asks for the state of every open payment instead.
 */
const HOSTS = { staging: "https://easypaystg.easypaisa.com.pk", production: "https://easypay.easypaisa.com.pk" } as const;

/** 1234.5 rupees to 123450 paisa, without ever using a floating point number. Null when the text is not an amount. */
export function toPaisa(rupees: unknown): number | null {
  const m = String(rupees ?? "")
    .trim()
    .match(/^(\d{1,10})(?:\.(\d{1,2})0*)?$/);
  return m ? Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0")) : null;
}
export const toRupees = (paisa: number): string => `${Math.floor(paisa / 100)}.${String(paisa % 100).padStart(2, "0")}`;
export function inquiryStatus(answer: Record<string, unknown>): IntentStatus {
  if (String(answer.responseCode ?? "") !== "0000") return "pending"; // The question was not answered.
  const status = String(answer.transactionStatus ?? "")
    .trim()
    .toUpperCase();
  if (status === "PAID") return "succeeded";
  if (status === "REVERSED") return "cancelled";
  return status === "FAILED" || status === "BLOCKED" || status === "EXPIRED" ? "failed" : "pending";
}
/** Codes that mean "this will not work" and not "try again". */
const REFUSED: Record<string, string> = {
  "0008": "This way of paying is not available at the moment",
  "0013": "The Easypaisa account does not have enough balance",
  "0014": "There is no Easypaisa account with this number",
};

export interface EasypaisaOptions {
  storeId: string;
  /** The merchant's own account number, needed to ask for the state of a payment. */
  accountNumber: string;
  username: string;
  password: string;
  environment: "staging" | "production";
  /** "account": the customer confirms in the Easypaisa app. "shop": the customer gets a token and pays cash at an Easypaisa shop. */
  methods?: ("account" | "shop")[];
  baseUrl?: string;
  fetch?: typeof fetch;
  /** How long a customer's browser waits for the confirmation in the app before it is told to look again. */
  waitMs?: number;
}
const phone = z
  .string()
  .transform((v) => v.replace(/[\s-]/g, "").replace(/^(\+92|0092|92)/, "0"))
  .pipe(z.string().regex(/^03\d{9}$/, "Enter a mobile number like 03451234567"));

function mobile(details: Record<string, string>, fields: PaymentProvider["fields"]): string {
  const number = phone.safeParse(details.mobileNumber ?? "");
  if (!number.success) throw new CommerceError("VALIDATION_ERROR", number.error.issues[0]!.message, { fields });
  return number.data;
}

export function easypaisaProviders(o: EasypaisaOptions): PaymentProvider[] {
  const base = (o.baseUrl ?? `${HOSTS[o.environment]}/easypay-service/rest/v4`).replace(/\/$/, "");
  const post = async (path: string, body: object, timeout = 20_000): Promise<Record<string, unknown>> => {
    const res = await (o.fetch ?? fetch)(`${base}/${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        credentials: Buffer.from(`${o.username}:${o.password}`).toString("base64"),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
    if (!res.ok) throw new Error(`Easypaisa responded ${res.status}`);
    return (await res.json()) as Record<string, unknown>;
  };
  const inquire = async (ref: string): Promise<Intent & { token?: string; tokenExpiry?: string }> => {
    const answer = await post("inquire-transaction", { orderId: ref, storeId: o.storeId, accountNum: o.accountNumber });
    const status = inquiryStatus(answer);
    // A paid answer about another order or shop is a mistake somewhere, and not our payment.
    if (
      status === "succeeded" &&
      ((answer.orderId && String(answer.orderId) !== ref) || (answer.storeId && String(answer.storeId) !== o.storeId))
    )
      throw new Error("Easypaisa answered about another transaction");
    // The guide lists all three in every answer. There is no signature that could stand in for them.
    const missing = [
      ["orderId", "the order number"],
      ["storeId", "the store number"],
      ["transactionAmount", "the amount"],
    ].filter(([field]) => answer[field!] === undefined || answer[field!] === null || answer[field!] === "");
    return {
      ref,
      clientSecret: "",
      status,
      amount: toPaisa(answer.transactionAmount),
      currency: "pkr",
      ...(status === "succeeded" && missing.length > 0 && { incomplete: missing.map(([, name]) => name).join(" and ") }),
      ...(status === "failed" && { failure: "Easypaisa could not complete the payment" }),
      ...(answer.paymentToken ? { token: String(answer.paymentToken), tokenExpiry: String(answer.paymentTokenExpiryDateTime ?? "") } : {}),
    };
  };
  const reference = (prefix: string) => (key: string) =>
    `${prefix}${createHash("sha256").update(key).digest("hex").slice(0, 19).toUpperCase()}`;
  const shared = {
    currencies: ["pkr"],
    cancellable: false,
    retrieveIntent: (ref: string): Promise<Intent> => inquire(ref).then(({ token: _t, tokenExpiry: _e, ...intent }) => intent),
    cancelIntent: async (ref: string): Promise<IntentStatus> => (await inquire(ref)).status,
    // No refund(): the guide has no refund call. Staff send the money back and confirm it in the dashboard.
  };
  const account: PaymentProvider = {
    ...shared,
    name: "easypaisa",
    fields: [{ name: "mobileNumber", label: "Easypaisa mobile number", pattern: "03[0-9]{9}" }],
    reference: reference("E"),
    async createIntent(i) {
      const ref = this.reference!(i.idempotencyKey);
      const waiting: Intent = { ref, clientSecret: "", status: "pending", amount: i.amount, currency: i.currency };
      const look = async () => (await this.retrieveIntent(ref).catch(() => null)) ?? waiting;
      if (i.repeated) return look();
      const number = mobile(i.details, this.fields);
      // Easypaisa answers only after the customer has confirmed in the app, which can take a minute. Nobody's browser waits that long.
      const request = post(
        "initiate-ma-transaction",
        {
          orderId: ref,
          storeId: o.storeId,
          transactionAmount: toRupees(i.amount),
          transactionType: "MA",
          mobileAccountNo: number,
          emailAddress: i.customer.email,
        },
        90_000,
      ).catch((e) => {
        if (neverSent(e)) throw e; // Nothing reached Easypaisa, so the customer may simply try again.
        return null;
      });
      request.catch(() => undefined); // It may also fail after the browser has stopped waiting.
      const answer = await Promise.race([request, new Promise<null>((r) => setTimeout(r, o.waitMs ?? 8_000, null).unref())]);
      const code = String(answer?.responseCode ?? "");
      if (REFUSED[code]) return { ...waiting, status: "failed", failure: REFUSED[code] };
      // Success, silence or a technical error: in all three cases the inquiry decides.
      return look();
    },
  };
  const shop: PaymentProvider = {
    ...shared,
    name: "easypaisa-shop",
    holdMinutes: 24 * 60,
    fields: [{ name: "mobileNumber", label: "Mobile number for the payment token", pattern: "03[0-9]{9}" }],
    reference: reference("S"),
    async createIntent(i) {
      const ref = this.reference!(i.idempotencyKey);
      const show = (token: string): Intent => ({
        ref,
        clientSecret: "",
        status: "pending",
        amount: i.amount,
        currency: i.currency,
        action: {
          type: "instructions",
          reference: token,
          amount: i.amount,
          currency: i.currency,
          expiresAt: i.expiresAt.toISOString(),
          details: [
            { label: "Payment token", value: token },
            { label: "Where", value: "Any Easypaisa shop" },
          ],
        },
      });
      if (i.repeated) {
        const { token, tokenExpiry: _e, ...known } = await inquire(ref);
        return token && known.status === "pending" ? show(token) : { ...known, amount: known.amount ?? i.amount };
      }
      const number = mobile(i.details, this.fields);
      // "yyyyMMdd HHmmss" in Pakistan time.
      const expiry = new Date(i.expiresAt.getTime() + 5 * 3_600_000).toISOString().replace(/[-:]/g, "").replace("T", " ").slice(0, 15);
      const answer = await post("initiate-otc-transaction", {
        orderId: ref,
        storeId: o.storeId,
        transactionAmount: toRupees(i.amount),
        transactionType: "OTC",
        msisdn: number,
        emailAddress: i.customer.email,
        tokenExpiry: expiry,
      });
      const code = String(answer.responseCode ?? "");
      if (code === "0000" && answer.paymentToken) return show(String(answer.paymentToken));
      if (REFUSED[code]) return { ref, clientSecret: "", status: "failed", amount: i.amount, currency: i.currency, failure: REFUSED[code] };
      throw new Error(`Easypaisa did not give a payment token (code ${code || "missing"})`);
    },
  };
  return (o.methods ?? ["account"]).map((m) => (m === "account" ? account : shop));
}

const secret = z.string().min(1, "is required");
export const easypaisaPlugin = definePlugin({
  name: "easypaisa",
  version: "0.2.0",
  description: "Easypaisa account and shop payments (Pakistan, PKR)",
  permissions: ["payments"],
  config: z
    .object({
      storeId: secret,
      accountNumber: secret,
      username: secret,
      password: secret,
      environment: z.enum(["staging", "production"]),
      methods: z
        .array(z.enum(["account", "shop"]))
        .min(1)
        .optional(),
      baseUrl: z.url().optional(),
    })
    .strict(),
  setup(context, config) {
    for (const provider of easypaisaProviders(config)) context.addPaymentProvider(provider);
  },
});
