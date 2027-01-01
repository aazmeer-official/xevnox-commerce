import { CommerceError, createHttp, type HttpOptions } from "./http.js";

/** What a plan allows. What is missing has no limit. */
export interface PlanLimits {
  stores?: number;
  products?: number;
  staff?: number;
  uploadBytes?: number;
  /** Per calendar month. Going over it is only reported, no shop is switched off for it. */
  requests?: number;
}
export interface Plan {
  id: string;
  name: string;
  /** Per month, in minor units. */
  price: number;
  currency: string;
  trialDays: number;
  limits: PlanLimits;
  active: boolean;
}
export interface PlatformStore {
  id: string;
  name: string;
  currency: string;
  timezone: string;
  status: "active" | "suspended";
  /** Only what was suspended for a missing payment comes back by itself when it is paid. */
  suspendedFor: "operator" | "payment" | "ended" | null;
  accountId: string | null;
  createdAt: string;
}
export interface Subscription {
  id: string;
  planId: string;
  status: "trialing" | "active" | "past_due" | "cancelled";
  periodStart: string;
  periodEnd: string;
  cancelAtPeriodEnd: boolean;
}
export interface PlatformInvoice {
  id: string;
  number: number;
  accountId: string;
  planName: string;
  amount: number;
  currency: string;
  periodStart: string;
  periodEnd: string;
  status: "open" | "paid" | "void";
  dueAt: string;
  settledAt: string | null;
  reference: string | null;
  overdue: boolean;
}
export interface PlatformUsage {
  stores: number;
  products: number;
  staff: number;
  uploadBytes: number;
  requests: number;
}
export interface Account {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  subscription: Subscription | null;
  plan: Plan | null;
  usage: PlatformUsage;
  /** Limits of the plan that are exceeded. */
  over: (keyof PlatformUsage)[];
  stores: PlatformStore[];
  invoices: PlatformInvoice[];
}
export interface AccountSummary {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  planId: string | null;
  subscriptionStatus: Subscription["status"] | null;
  stores: number;
  openInvoices: number;
}
export interface PlatformOverview {
  stores: number;
  suspendedStores: number;
  accounts: number;
  requests30Days: number;
  orders30Days: number;
  databaseBytes: number;
  subscriptions: { status: Subscription["status"]; count: number }[];
  /** What running subscriptions bring in per month, without trials. */
  monthly: { currency: string; amount: number }[];
  openInvoices: { currency: string; count: number; amount: number; overdue: number }[];
  health: { missingMigrations: string[]; backupAgeHours: number | null; jobs: Record<string, string> };
}
export interface NewPlan {
  id: string;
  name: string;
  price: number;
  currency: string;
  trialDays?: number;
  limits?: PlanLimits;
}
export interface NewStore {
  accountId: string;
  name: string;
  currency?: string;
  timezone?: string;
  taxInclusive?: boolean;
  owner?: { email: string; password: string };
}
interface Search {
  search?: string;
  limit?: number;
  offset?: number;
}

/** For the service that runs stores for other people. Keep the token on a server: it can suspend every store. */
export function createPlatform(config: Omit<HttpOptions, "apiKey" | "headers"> & { token: string }) {
  if (typeof window !== "undefined") throw new CommerceError("CONFIG_ERROR", "The platform client must not run in a browser", 0);
  const { token, ...options } = config;
  const http = createHttp({ ...options, headers: { authorization: `Bearer ${token}` } });
  const root = "/v1/platform";
  const id = encodeURIComponent;
  const post = <T>(path: string, body?: unknown) => http<T>(path, { method: "POST", body });
  const patch = <T>(path: string, body: unknown) => http<T>(path, { method: "PATCH", body });
  return {
    overview: () => http<PlatformOverview>(`${root}/overview`),
    plans: {
      list: () => http<Plan[]>(`${root}/plans`),
      create: (body: NewPlan) => post<Plan>(`${root}/plans`, body),
      /** A new price counts from the next invoice on, new limits at once. */
      update: (planId: string, body: Partial<Omit<NewPlan, "id" | "currency">> & { active?: boolean }) =>
        patch<Plan>(`${root}/plans/${id(planId)}`, body),
    },
    accounts: {
      list: (query: Search = {}) => http<AccountSummary[]>(`${root}/accounts`, { query }),
      get: (accountId: string) => http<Account>(`${root}/accounts/${id(accountId)}`),
      create: (body: { name: string; email: string; planId: string }) => post<Account>(`${root}/accounts`, body),
      changePlan: (accountId: string, planId: string) =>
        http<Account>(`${root}/accounts/${id(accountId)}/plan`, { method: "PUT", body: { planId } }),
      /** Ends the subscription at the end of the period. */
      cancel: (accountId: string) => post<Account>(`${root}/accounts/${id(accountId)}/cancel`),
      resume: (accountId: string) => post<Account>(`${root}/accounts/${id(accountId)}/resume`),
    },
    stores: {
      list: (query: Search = {}) => http<PlatformStore[]>(`${root}/stores`, { query }),
      /** The keys are returned only here. */
      create: (body: NewStore) => post<{ storeId: string; publicKey: string; secretKey: string }>(`${root}/stores`, body),
      setStatus: (storeId: string, status: "active" | "suspended") => patch<PlatformStore>(`${root}/stores/${id(storeId)}`, { status }),
    },
    invoices: {
      list: (query: { status?: PlatformInvoice["status"]; limit?: number; offset?: number } = {}) =>
        http<(PlatformInvoice & { accountName: string })[]>(`${root}/invoices`, { query }),
      /** Reports that an invoice was paid, or is not owed any more. This moves no money. */
      settle: (invoiceId: string, body: { status: "paid" | "void"; reference: string }) =>
        post<PlatformInvoice>(`${root}/invoices/${id(invoiceId)}/settle`, body),
    },
    log: (query: { limit?: number; offset?: number } = {}) =>
      http<{ id: number; action: string; target: string; data: Record<string, unknown>; createdAt: string }[]>(`${root}/log`, { query }),
  };
}
export type Platform = ReturnType<typeof createPlatform>;
