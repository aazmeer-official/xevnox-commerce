import Stripe from "stripe";

/**
 * Behaves like the parts of Stripe's API the adapter uses, including idempotency keys and refund limits.
 * Signatures are made and checked by Stripe's own library. `run` keeps ids unique when the database is used again.
 */
export function fakeStripe(webhookSecret = "whsec_test_only", run = "") {
  const real = new Stripe("sk_test_dummy");
  const intents = new Map<string, any>();
  const refunds = new Map<string, any>();
  const byKey = new Map<string, any>();
  let n = 0;
  const state = {
    /** What the next refunds do: a status, or an error that is thrown before or after Stripe has booked the refund. */
    refund: { status: "succeeded" } as { status: string } | Error,
    loseRefundAnswer: false,
    failCreate: null as Error | null,
    delayMs: 0,
    calls: { createIntent: 0, retrieveIntent: 0, createRefund: 0 },
  };
  const wait = () => (state.delayMs ? new Promise((r) => setTimeout(r, state.delayMs)) : undefined);
  const now = () => Math.floor(Date.now() / 1000);
  const list = (rows: any[], q: any) => {
    const data = rows.filter(
      (r) =>
        (!q.payment_intent || r.payment_intent === q.payment_intent) &&
        (!q.created || (r.created >= q.created.gte && r.created < q.created.lt)),
    );
    // One page holds the newest 100 at most, as at Stripe. Only iterating goes further.
    const page = [...data].reverse().slice(0, q.limit ?? 10);
    return Object.assign(Promise.resolve({ data: page, has_more: data.length > page.length }), {
      async *[Symbol.asyncIterator]() {
        yield* data;
      },
    });
  };
  const client = {
    webhooks: real.webhooks,
    paymentIntents: {
      create: async (p: any, o: { idempotencyKey: string }) => {
        state.calls.createIntent++;
        await wait();
        if (state.failCreate) throw state.failCreate;
        const earlier = byKey.get(o.idempotencyKey);
        if (earlier) return structuredClone(earlier);
        const i = { id: `pi_${run}${++n}`, client_secret: `pi_${run}${n}_secret`, status: "requires_payment_method", created: now(), ...p };
        intents.set(i.id, i);
        byKey.set(o.idempotencyKey, structuredClone(i));
        return structuredClone(i);
      },
      retrieve: async (id: string) => {
        state.calls.retrieveIntent++;
        await wait();
        if (!intents.has(id))
          throw new Stripe.errors.StripeInvalidRequestError({
            message: `No such payment_intent: '${id}'`,
            type: "invalid_request_error",
          } as any);
        return structuredClone(intents.get(id));
      },
      cancel: async (id: string) => {
        const i = intents.get(id);
        if (["succeeded", "processing"].includes(i.status)) throw new Error("cannot cancel");
        i.status = "canceled";
        return structuredClone(i);
      },
      list: (q: any) => list([...intents.values()], q),
    },
    refunds: {
      create: async (p: any, o: { idempotencyKey: string }) => {
        state.calls.createRefund++;
        await wait();
        if (state.refund instanceof Error && !state.loseRefundAnswer) throw state.refund;
        let r = byKey.get(o.idempotencyKey);
        if (!r) {
          const intent = intents.get(p.payment_intent);
          const done = [...refunds.values()]
            .filter((x) => x.payment_intent === p.payment_intent && x.status !== "failed")
            .reduce((sum, x) => sum + x.amount, 0);
          if (p.amount > intent.amount - done)
            throw new Stripe.errors.StripeInvalidRequestError({
              message: `Refund amount (${p.amount}) is greater than unrefunded amount on charge (${intent.amount - done})`,
              type: "invalid_request_error",
            } as any);
          r = {
            id: `re_${run}${++n}`,
            created: now(),
            status: state.refund instanceof Error ? "succeeded" : state.refund.status,
            failure_reason: null,
            currency: intent.currency,
            ...p,
          };
          refunds.set(r.id, r);
          byKey.set(o.idempotencyKey, r);
        }
        if (state.refund instanceof Error) throw state.refund;
        return structuredClone(r);
      },
      retrieve: async (id: string) => structuredClone(refunds.get(id)),
      list: (q: any) => list([...refunds.values()], q),
    },
  } as unknown as Stripe;

  const sign = (event: object, o: { secret?: string; timestamp?: number } = {}) => {
    const payload = JSON.stringify(event);
    const signature = real.webhooks.generateTestHeaderString({
      payload,
      secret: o.secret ?? webhookSecret,
      ...(o.timestamp && { timestamp: o.timestamp }),
    });
    return { method: "POST", body: payload, headers: { "content-type": "application/json", "stripe-signature": signature } };
  };
  return {
    client,
    intents,
    refunds,
    state,
    webhookSecret,
    /** The customer pays in Stripe's form. */
    pay: (ref: string, status = "succeeded") => {
      intents.get(ref).status = status;
    },
    /** Somebody makes a refund in Stripe's own dashboard. */
    refundOutside: (ref: string, amount: number, status = "succeeded") => {
      const { currency } = intents.get(ref);
      const r = { id: `re_out_${++n}`, created: now(), payment_intent: ref, amount, currency, status, metadata: {}, failure_reason: null };
      refunds.set(r.id, r);
      return r;
    },
    event: (type: string, object: object, id = `evt_${++n}`) => ({ id, type, livemode: false, data: { object } }),
    /** Headers and body exactly as Stripe would send them. */
    sign,
    send: (url: string, event: object, o: { secret?: string; timestamp?: number } = {}) => fetch(`${url}/webhooks/stripe`, sign(event, o)),
  };
}
export type FakeStripe = ReturnType<typeof fakeStripe>;
