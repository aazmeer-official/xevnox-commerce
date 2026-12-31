import type { z } from "zod";
import type { Address, Line } from "./checkout.js";
import { many, type Pool } from "./db.js";
import type { EmailProvider } from "./email.js";
import { CommerceError } from "./errors.js";
import type { CommerceEvent, EventType } from "./events.js";
import type { PaymentProvider } from "./providers.js";
import { type ShippingProvider, withTimeout } from "./shipping.js";
import type { StorageProvider } from "./storage.js";

export interface PluginLogger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}
export interface CheckoutSnapshot {
  readonly storeId: string;
  readonly customerId: string | null;
  readonly email: string;
  readonly shippingAddress: Readonly<Address>;
  readonly currency: string;
  readonly subtotal: number;
  readonly lines: readonly Readonly<Line>[];
}
/** Return a message to reject the checkout, or nothing to allow it. The snapshot is a frozen copy: prices cannot be changed here. */
export type CheckoutValidator = (checkout: CheckoutSnapshot) => string | undefined | Promise<string | undefined>;
export type EventHandler = (event: CommerceEvent) => void | Promise<void>;

export interface PluginContext {
  readonly logger: PluginLogger;
  addPaymentProvider(provider: PaymentProvider): void;
  addShippingProvider(provider: ShippingProvider): void;
  addCheckoutValidator(validator: CheckoutValidator): void;
  setEmailProvider(provider: EmailProvider): void;
  setStorage(provider: StorageProvider): void;
  /** Runs after commit in the background worker, at least once per event. Use event.id to ignore repeats. */
  on(type: EventType | "*", handler: EventHandler): void;
}
export interface CommercePlugin {
  readonly name: string;
  readonly version: string;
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
  config: S;
  setup(context: PluginContext, config: z.output<S>): void | Promise<void>;
  close?(): void | Promise<void>;
}): (config: z.input<S>, options?: { optional?: boolean }) => CommercePlugin {
  return (config, options = {}) => ({
    name: definition.name,
    version: definition.version,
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

export class PluginHost {
  readonly payments: PaymentProvider[] = [];
  readonly shipping: ShippingProvider[] = [];
  readonly loaded: { name: string; version: string }[] = [];
  email?: EmailProvider;
  storage?: StorageProvider;
  private validators: { plugin: string; run: CheckoutValidator }[] = [];
  private handlers: { plugin: string; type: EventType | "*"; run: EventHandler }[] = [];
  private active: CommercePlugin[] = [];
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
    if (this.loaded.some((p) => p.name === plugin.name)) throw new PluginError(plugin.name, "is registered twice");
    // Registrations are staged, so a plugin that fails halfway leaves nothing behind.
    const staged: (() => void)[] = [];
    let sealed = false;
    const stage = (apply: () => void) => {
      if (sealed) throw new PluginError(plugin.name, "can only register extensions during setup()");
      staged.push(apply);
    };
    const unique = (kind: string, list: { name: string }[], item: { name: string }) => {
      if (!/^[a-z0-9-]+$/.test(item.name)) throw new PluginError(plugin.name, `${kind} provider name "${item.name}" is invalid`);
      if (list.some((x) => x.name === item.name) || (kind === "payment" && ["mock", "free"].includes(item.name)))
        throw new PluginError(plugin.name, `${kind} provider "${item.name}" already exists`);
    };
    const tag = (m: string) => `[${plugin.name}] ${m}`;
    const context: PluginContext = {
      logger: { info: (m) => this.logger.info(tag(m)), warn: (m) => this.logger.warn(tag(m)), error: (m) => this.logger.error(tag(m)) },
      addPaymentProvider: (p) => {
        unique("payment", this.payments, p);
        stage(() => this.payments.push(p));
      },
      addShippingProvider: (p) => {
        unique("shipping", this.shipping, p);
        stage(() => this.shipping.push(p));
      },
      addCheckoutValidator: (run) => stage(() => this.validators.push({ plugin: plugin.name, run })),
      setEmailProvider: (p) => {
        if (this.email) throw new PluginError(plugin.name, "an email provider is already set");
        stage(() => {
          this.email = p;
        });
      },
      setStorage: (p) => {
        if (this.storage) throw new PluginError(plugin.name, "a storage provider is already set");
        stage(() => {
          this.storage = p;
        });
      },
      on: (type, run) => stage(() => this.handlers.push({ plugin: plugin.name, type, run })),
    };
    await withTimeout(
      Promise.resolve().then(() => plugin.setup(context)),
      10_000,
      "setup()",
    );
    sealed = true;
    for (const apply of staged) apply();
    this.loaded.push({ name: plugin.name, version: plugin.version });
    this.active.push(plugin);
  }

  /** A validator that crashes blocks the checkout: a business rule that cannot be evaluated must not be skipped. */
  async validateCheckout(snapshot: CheckoutSnapshot): Promise<void> {
    for (const v of this.validators) {
      const copy = structuredClone(snapshot);
      Object.freeze(copy);
      Object.freeze(copy.shippingAddress);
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
      if (reason) throw new CommerceError("CHECKOUT_REJECTED", reason);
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
    for (const row of due) {
      const done = new Set<string>(row.plugins_done);
      let failed = false;
      for (const name of new Set(this.handlers.map((h) => h.plugin))) {
        if (done.has(name)) continue;
        try {
          for (const h of this.handlers) {
            if (h.plugin !== name || (h.type !== "*" && h.type !== row.type)) continue;
            const event: CommerceEvent = {
              id: row.id,
              type: row.type,
              storeId: row.store_id,
              createdAt: row.created_at.toISOString(),
              data: structuredClone(row.payload),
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
        }
      }
      await pool.query(
        `UPDATE events SET plugins_done=$2, handled_at=CASE WHEN $3 AND attempts < 5 THEN NULL ELSE now() END,
        next_attempt_at=now() + make_interval(secs => 30 * power(2, attempts - 1)) WHERE id=$1`,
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
