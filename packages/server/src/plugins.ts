import type { z } from "zod";
import type { SearchProvider } from "./catalog.js";
import type { Address, Line } from "./checkout.js";
import { audit, many, type Pool, type Q } from "./db.js";
import type { EmailProvider } from "./email.js";
import { CommerceError, fail } from "./errors.js";
import { type CommerceEvent, EVENT_VERSION, type EventType } from "./events.js";
import { type PaymentProvider, RESERVED_PROVIDERS } from "./providers.js";
import { type ShippingProvider, withTimeout } from "./shipping.js";
import type { StorageProvider } from "./storage.js";
import type { TaxProvider } from "./tax.js";

export interface PluginLogger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

/**
 * What a plugin may ask the host for. Registering anything that was not declared stops the plugin from loading.
 * Plugins run inside the server process, so this is a contract that the host enforces at its own interfaces. It is not a sandbox:
 * install only plugins whose code you trust.
 */
export const PLUGIN_PERMISSIONS = [
  "payments",
  "shipping",
  "tax",
  "search",
  "email",
  "storage",
  "checkout:validate",
  "events:read",
  "customer-data",
] as const;
export type PluginPermission = (typeof PLUGIN_PERMISSIONS)[number];

export interface CheckoutSnapshot {
  readonly storeId: string;
  readonly customerId: string | null;
  /** Empty unless the plugin declared "customer-data". */
  readonly email: string;
  /** Country, region, city and postal code. The name, street and phone number are included only with "customer-data". Null when nothing is shipped or billed. */
  readonly shippingAddress: Readonly<Partial<Address> & { country: string }> | null;
  readonly currency: string;
  readonly subtotal: number;
  readonly lines: readonly Readonly<Line>[];
  readonly metadata: Readonly<Record<string, string>>;
}
/** Return a message to reject the checkout, or nothing to allow it. The snapshot is a frozen copy: prices cannot be changed here. */
export type CheckoutValidator = (checkout: CheckoutSnapshot) => string | undefined | Promise<string | undefined>;
export type EventHandler = (event: CommerceEvent) => void | Promise<void>;

export interface PluginContext {
  readonly logger: PluginLogger;
  addPaymentProvider(provider: PaymentProvider): void;
  addShippingProvider(provider: ShippingProvider): void;
  addCheckoutValidator(validator: CheckoutValidator): void;
  setTaxProvider(provider: TaxProvider): void;
  setSearchProvider(provider: SearchProvider): void;
  setEmailProvider(provider: EmailProvider): void;
  setStorage(provider: StorageProvider): void;
  /** Runs after commit in the background worker, at least once per event. Use event.id to ignore repeats. */
  on(type: EventType | "*", handler: EventHandler): void;
}
export interface CommercePlugin {
  readonly name: string;
  readonly version: string;
  readonly description?: string;
  readonly permissions: readonly PluginPermission[];
  /** When true, a plugin that fails to start is skipped with an error log instead of stopping the server. */
  readonly optional: boolean;
  setup(context: PluginContext): void | Promise<void>;
  close?(): void | Promise<void>;
}
export class PluginError extends Error {
  constructor(
    readonly plugin: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(`Plugin "${plugin}": ${message}`, options);
    this.name = "PluginError";
  }
}

/** Declares a plugin with a validated configuration. The result is a factory: `myPlugin({ ... })`. */
export function definePlugin<S extends z.ZodType>(definition: {
  name: string;
  version: string;
  description?: string;
  permissions: readonly PluginPermission[];
  config: S;
  setup(context: PluginContext, config: z.output<S>): void | Promise<void>;
  close?(): void | Promise<void>;
}): (config: z.input<S>, options?: { optional?: boolean }) => CommercePlugin {
  return (config, options = {}) => ({
    name: definition.name,
    version: definition.version,
    description: definition.description,
    permissions: definition.permissions,
    optional: options.optional ?? false,
    close: definition.close,
    async setup(context) {
      const parsed = await definition.config.safeParseAsync(config);
      // Issue messages name the field, never the value, so secrets stay out of the logs.
      if (!parsed.success)
        throw new Error(
          `invalid configuration (${parsed.error.issues.map((i) => `${i.path.join(".") || "config"}: ${i.message}`).join("; ")})`,
        );
      await definition.setup(context, parsed.data);
    },
  });
}

const PERSONAL = new Set([
  "email",
  "customerEmail",
  "recipientEmail",
  "recipientName",
  "phone",
  "note",
  "message",
  "metadata",
  "author",
  "name",
]);
/** Addresses are cut down to the area, and everything that names a person is left out. Product titles and amounts stay. */
export function withoutPersonalData(value: unknown, key = ""): unknown {
  if (Array.isArray(value)) return value.map((v) => withoutPersonalData(v, key));
  if (!value || typeof value !== "object") return value;
  const v = value as Record<string, unknown>;
  if (key === "shippingAddress" || key === "billingAddress")
    return { country: v.country, region: v.region, city: v.city, postalCode: v.postalCode };
  if (key === "customer") return { id: v.id };
  return Object.fromEntries(
    Object.entries(v)
      .filter(([k]) => !PERSONAL.has(k))
      .map(([k, x]) => [k, withoutPersonalData(x, k)]),
  );
}

interface Loaded {
  name: string;
  version: string;
  description: string;
  permissions: readonly PluginPermission[];
  provides: string[];
}
export class PluginHost {
  readonly payments: PaymentProvider[] = [];
  readonly shipping: ShippingProvider[] = [];
  readonly loaded: Loaded[] = [];
  email?: EmailProvider;
  storage?: StorageProvider;
  tax?: TaxProvider;
  search?: SearchProvider;
  private validators: { plugin: string; run: CheckoutValidator }[] = [];
  private handlers: { plugin: string; type: EventType | "*"; run: EventHandler }[] = [];
  private active: CommercePlugin[] = [];
  /** Provider name to plugin name, so switching a plugin off for a store also hides its providers there. */
  private owner = new Map<string, string>();
  constructor(private logger: PluginLogger = console) {}

  async load(plugins: CommercePlugin[]): Promise<void> {
    for (const plugin of plugins) {
      try {
        await this.loadOne(plugin);
      } catch (e) {
        const error = e instanceof PluginError ? e : new PluginError(plugin?.name ?? "unknown", (e as Error).message, { cause: e });
        if (!plugin?.optional) {
          await this.close();
          throw error;
        }
        this.logger.error(`${error.message}. Skipped because it is optional.`);
      }
    }
  }

  private async loadOne(plugin: CommercePlugin) {
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(plugin?.name ?? ""))
      throw new PluginError(String(plugin?.name), "name must be lowercase letters, digits and dashes");
    if (!plugin.version || typeof plugin.setup !== "function") throw new PluginError(plugin.name, "version and setup() are required");
    if (!Array.isArray(plugin.permissions))
      throw new PluginError(plugin.name, `must declare its permissions, for example permissions: ["events:read"]`);
    const unknown = plugin.permissions.filter((p) => !PLUGIN_PERMISSIONS.includes(p));
    if (unknown.length) throw new PluginError(plugin.name, `declares unknown permissions: ${unknown.join(", ")}`);
    if (this.loaded.some((p) => p.name === plugin.name)) throw new PluginError(plugin.name, "is registered twice");
    // Registrations are staged, so a plugin that fails halfway leaves nothing behind.
    const staged: (() => void)[] = [];
    const provides: string[] = [];
    let sealed = false;
    const stage = (needs: PluginPermission, what: string, apply: () => void) => {
      if (sealed) throw new PluginError(plugin.name, "can only register extensions during setup()");
      if (!plugin.permissions.includes(needs)) throw new PluginError(plugin.name, `needs the "${needs}" permission to register ${what}`);
      provides.push(what);
      staged.push(apply);
    };
    const unique = (kind: string, list: { name: string }[], item: { name: string }) => {
      if (!/^[a-z0-9_-]+$/.test(item.name)) throw new PluginError(plugin.name, `${kind} provider name "${item.name}" is invalid`);
      if (list.some((x) => x.name === item.name) || (kind === "payment" && RESERVED_PROVIDERS.includes(item.name)))
        throw new PluginError(plugin.name, `${kind} provider "${item.name}" already exists`);
    };
    const single = (kind: "email" | "storage" | "tax" | "search", item: unknown) => {
      if (this[kind]) throw new PluginError(plugin.name, `${kind === "email" ? "an email" : `a ${kind}`} provider is already set`);
      stage(kind, `${kind} provider`, () => Object.assign(this, { [kind]: item }));
    };
    const tag = (m: string) => `[${plugin.name}] ${m}`;
    const context: PluginContext = {
      logger: { info: (m) => this.logger.info(tag(m)), warn: (m) => this.logger.warn(tag(m)), error: (m) => this.logger.error(tag(m)) },
      addPaymentProvider: (p) => {
        unique("payment", this.payments, p);
        stage("payments", `payment provider ${p.name}`, () => {
          this.payments.push(p);
          this.owner.set(p.name, plugin.name);
        });
      },
      addShippingProvider: (p) => {
        unique("shipping", this.shipping, p);
        stage("shipping", `shipping provider ${p.name}`, () => {
          this.shipping.push(p);
          this.owner.set(p.name, plugin.name);
        });
      },
      addCheckoutValidator: (run) => stage("checkout:validate", "checkout rule", () => this.validators.push({ plugin: plugin.name, run })),
      setTaxProvider: (p) => single("tax", p),
      setSearchProvider: (p) => single("search", p),
      setEmailProvider: (p) => single("email", p),
      setStorage: (p) => single("storage", p),
      on: (type, run) =>
        stage("events:read", `handler for ${type === "*" ? "every event" : type}`, () =>
          this.handlers.push({ plugin: plugin.name, type, run }),
        ),
    };
    await withTimeout(
      Promise.resolve().then(() => plugin.setup(context)),
      10_000,
      "setup()",
    );
    sealed = true;
    for (const apply of staged) apply();
    this.loaded.push({
      name: plugin.name,
      version: plugin.version,
      description: plugin.description ?? "",
      permissions: plugin.permissions,
      provides,
    });
    this.active.push(plugin);
  }
  private sees(plugin: string, permission: PluginPermission): boolean {
    return this.loaded.find((p) => p.name === plugin)?.permissions.includes(permission) ?? false;
  }

  // ---- Per store ----
  async list(q: Q, storeId: string) {
    const off = await switchedOff(q, storeId);
    return this.loaded.map((p) => ({ ...p, enabled: !off.has(p.name) }));
  }
  /** Names of payment and shipping providers a store does not offer, because it switched their plugin off. */
  async disabledProviders(q: Q, storeId: string): Promise<ReadonlySet<string>> {
    const off = await switchedOff(q, storeId);
    return new Set([...this.owner].filter(([, plugin]) => off.has(plugin)).map(([provider]) => provider));
  }
  async setEnabled(pool: Pool, storeId: string, name: string, enabled: boolean, actor: string): Promise<void> {
    if (!this.loaded.some((p) => p.name === name)) fail("NOT_FOUND", "This plugin is not installed");
    await pool.query(
      "INSERT INTO store_plugins (store_id,plugin,enabled,updated_by) VALUES ($1,$2,$3,$4) ON CONFLICT (store_id,plugin) DO UPDATE SET enabled=EXCLUDED.enabled, updated_by=EXCLUDED.updated_by, updated_at=now()",
      [storeId, name, enabled, actor],
    );
    await audit(pool, storeId, actor, enabled ? "plugin.activated" : "plugin.deactivated", name);
  }

  /** A validator that crashes blocks the checkout: a business rule that cannot be evaluated must not be skipped. */
  async validateCheckout(q: Q, snapshot: CheckoutSnapshot): Promise<void> {
    if (!this.validators.length) return;
    const off = await switchedOff(q, snapshot.storeId);
    for (const v of this.validators) {
      if (off.has(v.plugin)) continue;
      const copy = structuredClone(snapshot) as any;
      if (!this.sees(v.plugin, "customer-data")) {
        const a = copy.shippingAddress;
        copy.email = "";
        copy.metadata = {};
        copy.shippingAddress = a && { country: a.country, region: a.region, city: a.city, postalCode: a.postalCode };
        for (const line of copy.lines) delete line.metadata;
      }
      Object.freeze(copy);
      if (copy.shippingAddress) Object.freeze(copy.shippingAddress);
      for (const line of copy.lines) Object.freeze(line);
      Object.freeze(copy.lines);
      let reason: string | undefined;
      try {
        reason = await withTimeout(
          Promise.resolve().then(() => v.run(copy)),
          5_000,
          "checkout validator",
        );
      } catch (e) {
        this.logger.error(`[${v.plugin}] ${(e as Error).message}`);
        throw new CommerceError("PLUGIN_ERROR", "Checkout could not be validated, please try again");
      }
      if (reason) throw new CommerceError("CHECKOUT_REJECTED", String(reason).slice(0, 500));
    }
  }

  /** Gives committed events to plugin handlers. One failing plugin is retried alone; the others are not run again. */
  async dispatchEvents(pool: Pool): Promise<number> {
    const due = await many(
      pool,
      `UPDATE events SET attempts=attempts+1, next_attempt_at=now() + interval '2 minutes'
      WHERE id IN (SELECT id FROM events WHERE handled_at IS NULL AND next_attempt_at <= now() ORDER BY created_at LIMIT 50 FOR UPDATE SKIP LOCKED) RETURNING *`,
    );
    due.sort((a, b) => a.created_at - b.created_at);
    const off = new Map<string, ReadonlySet<string>>();
    for (const row of due) {
      const done = new Set<string>(row.plugins_done);
      let failed = false;
      for (const name of new Set(this.handlers.map((h) => h.plugin))) {
        if (done.has(name)) continue;
        try {
          if (!off.has(row.store_id)) off.set(row.store_id, await switchedOff(pool, row.store_id));
          if (off.get(row.store_id)!.has(name)) continue;
          const data = () => structuredClone(this.sees(name, "customer-data") ? row.payload : withoutPersonalData(row.payload));
          for (const h of this.handlers) {
            if (h.plugin !== name || (h.type !== "*" && h.type !== row.type)) continue;
            const event: CommerceEvent = {
              id: row.id,
              type: row.type,
              version: EVENT_VERSION,
              storeId: row.store_id,
              createdAt: row.created_at.toISOString(),
              data: data(),
            };
            await withTimeout(
              Promise.resolve().then(() => h.run(event)),
              10_000,
              `${row.type} handler`,
            );
          }
          done.add(name);
        } catch (e) {
          failed = true;
          this.logger.error(`[${name}] ${row.type} ${row.id}: ${(e as Error).message}`);
          // The last failure is kept where staff can see it.
          if (row.attempts >= 5)
            await audit(pool, row.store_id, "system", "plugin.failed", name, {
              event: row.id,
              type: row.type,
              error: (e as Error).message.slice(0, 300),
            });
        }
      }
      await pool.query(
        `UPDATE events SET plugins_done=$2, handled_at=CASE WHEN $3 AND attempts < 5 THEN NULL ELSE now() END, next_attempt_at=now() + make_interval(secs => 30 * power(2, attempts - 1)) WHERE id=$1`,
        [row.id, [...done], failed],
      );
    }
    return due.length;
  }

  async close(): Promise<void> {
    for (const plugin of this.active.splice(0).reverse()) {
      try {
        await plugin.close?.();
      } catch (e) {
        this.logger.error(`[${plugin.name}] close failed: ${(e as Error).message}`);
      }
    }
  }
}
const switchedOff = async (q: Q, storeId: string): Promise<ReadonlySet<string>> =>
  new Set((await many(q, "SELECT plugin FROM store_plugins WHERE store_id=$1 AND NOT enabled", [storeId])).map((r) => r.plugin));
