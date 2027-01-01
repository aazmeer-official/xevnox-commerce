import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fakeStripe } from "./fake-stripe.js";

/** The same stand-in as fakeStripe, but reached over HTTP by Stripe's own library. It can stop answering at a chosen moment. */
export async function stripeServer() {
  const fake = fakeStripe();
  const control = {
    /** "before": Stripe never got the request. "after": Stripe did what was asked, but the answer never arrives. */
    hang: null as { path: RegExp; when: "before" | "after" } | null,
    requests: [] as string[],
  };
  const api = fake.client as any;
  const nested = (form: URLSearchParams) => {
    const out: any = {};
    for (const [key, value] of form) {
      const [, head, inner] = key.match(/^([^[]+)(?:\[([^\]]+)\])?$/)!;
      if (inner) {
        out[head!] ??= {};
        out[head!][inner] = value;
      } else out[head!] = /^(amount|limit)$/.test(head!) ? Number(value) : value;
    }
    if (out.created) out.created = { gte: Number(out.created.gte), lt: Number(out.created.lt) };
    return out;
  };
  const server = createServer(async (req, res) => {
    let text = "";
    for await (const chunk of req) text += chunk;
    const url = new URL(req.url!, "http://stripe");
    const call = `${req.method} ${url.pathname}`;
    control.requests.push(call);
    if (control.hang?.path.test(call) && control.hang.when === "before") return;
    const options = { idempotencyKey: String(req.headers["idempotency-key"] ?? "") };
    const [, , kind, id, action] = url.pathname.split("/");
    const resource = kind === "payment_intents" ? api.paymentIntents : api.refunds;
    let status = 200;
    let body: any;
    try {
      if (req.method === "GET" && id) body = await resource.retrieve(id);
      else if (req.method === "GET")
        body = { object: "list", has_more: false, url: url.pathname, data: (await resource.list(nested(url.searchParams))).data };
      else if (action === "cancel") body = await resource.cancel(id);
      else body = await resource.create(nested(new URLSearchParams(text)), options);
    } catch (e) {
      status = 400;
      body = { error: { type: "invalid_request_error", message: (e as Error).message } };
    }
    if (control.hang?.path.test(call)) return;
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    ...fake,
    control,
    port: (server.address() as AddressInfo).port,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
