// Fills a database with a shop of realistic size, starts the real server on it, and measures it over HTTP.
// Usage: pnpm build && LOAD_DATABASE_URL=postgres://.../xevnox_load node scripts/load-test.mjs [seconds per measurement] [name of one part]
// The database is emptied first, so its name has to contain "load". Results are printed and written to .load/results.json.
import { spawn } from "node:child_process";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { Agent, request } from "node:http";
import { cpus, totalmem } from "node:os";
import { performance } from "node:perf_hooks";
import { checkIntegrity, createAdminUser, createPool, createStore, migrate } from "@xevnox/commerce-server";
import { root } from "./files.mjs";

const url = process.env.LOAD_DATABASE_URL ?? "postgres://xev:xev@127.0.0.1:5432/xevnox_load";
if (!new URL(url).pathname.includes("load")) throw new Error('The name of the database must contain "load", because it is emptied');
const SECONDS = Number(process.argv[2] ?? 15);
const only = process.argv[3];
const SIZE = { customers: 10_000, products: 5_000, orders: 50_000, reviews: 20_000 };
const PASSWORD = "a-load-test-password";
const pool = createPool(url, { max: 4 });
const sql = (text, params) => pool.query(text, params);

// ---- A shop with two years of history ----
async function fill() {
  await sql("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
  await migrate(pool);
  const store = await createStore(pool, "Load Store", { currency: "pkr", timezone: "Asia/Karachi" });
  const s = store.storeId;
  await createAdminUser(pool, s, "owner@load.example", PASSWORD);
  const { password_hash: hash } = (await sql("SELECT password_hash FROM admin_users")).rows[0];
  const { id: place } = (await sql("SELECT id FROM locations")).rows[0];
  const c = await pool.connect();
  const run = (text, params = []) => c.query(text, params);
  await run("SET statement_timeout = 0");
  await run("BEGIN");
  await run("INSERT INTO shipping_zones (id,store_id,name,countries) VALUES ('zone_load',$1,'Pakistan','{PK}')", [s]);
  await run(
    "INSERT INTO shipping_methods (id,store_id,name,zone_id,price,free_over) VALUES ('ship_load',$1,'Standard','zone_load',25000,NULL)",
    [s],
  );
  await run("INSERT INTO tax_rates (store_id,country,name,rate_bps) VALUES ($1,'PK','GST',1800)", [s]);
  await run("INSERT INTO coupons (id,store_id,code,type,value) VALUES ('cpn_load',$1,'LOAD10','percent',10)", [s]);
  await run(
    "INSERT INTO customers (id,store_id,email,name,password_hash,created_at) SELECT 'cus_'||n, $1, 'user'||n||'@load.example', 'Load User '||n, $2, now() - n * interval '1 hour' FROM generate_series(1,$3::int) n",
    [s, hash, SIZE.customers],
  );
  await run(
    `INSERT INTO products (id,store_id,title,slug,description,category,status,tags,attributes,images,created_at)
    SELECT 'prod_'||n, $1, (ARRAY['Cotton','Linen','Woven','Printed','Quilted','Striped','Plain','Heavy','Light','Winter','Summer','Everyday'])[1+n%12] || ' ' ||
      (ARRAY['shirt','scarf','blanket','bag','apron','cap','jacket','towel','curtain','cushion','kurta','trousers','shawl','tote','robe','rug','sheet','belt','vest','glove','sock','tie','sweater','coat','napkin'])[1+(n/12)%25] || ' ' || n,
      'item-'||n, 'Made in small batches from cloth that was woven nearby. Wash it cold and dry it in the shade. It gets softer with every wash and keeps its colour. Number ' || n || ' of the range.',
      (ARRAY['tops','bottoms','home','kitchen','winter','summer','accessories','bags','children','gifts','outlet','new'])[1+n%12], 'active', ARRAY['tag-'||n%40,'season-'||n%4], '{"Material":"Cotton","Origin":"Faisalabad"}',
      to_jsonb(ARRAY['https://images.example.com/'||n||'.webp']), now() - n * interval '3 hours' FROM generate_series(1,$2::int) n`,
    [s, SIZE.products],
  );
  await run(
    `INSERT INTO variants (id,store_id,product_id,sku,title,options,price,position,weight_grams)
    SELECT 'var_'||n||'_'||k, $1, 'prod_'||n, 'SKU-'||n||'-'||k, (ARRAY['S','M','L'])[k], jsonb_build_object('size',(ARRAY['S','M','L'])[k]), 50000 + (n*7919)%40*10000 + k*1000, k, 300
    FROM generate_series(1,$2::int) n, generate_series(1,3) k WHERE k <= 1 + n%3`,
    [s, SIZE.products],
  );
  await run(
    "INSERT INTO collections (id,store_id,slug,title) SELECT 'col_'||n, $1, 'collection-'||n, 'Collection '||n FROM generate_series(1,20) n",
    [s],
  );
  await run(
    "INSERT INTO collection_products (store_id,collection_id,product_id,position) SELECT $1, 'col_'||n, 'prod_'||((n*100+k)%$2::int+1), k FROM generate_series(1,20) n, generate_series(1,100) k",
    [s, SIZE.products],
  );
  await run(
    `INSERT INTO reviews (id,store_id,product_id,customer_id,author,rating,title,body,status,created_at) SELECT 'rev_'||n, $1, 'prod_'||(n%$2::int+1), 'cus_'||((n*13)%$3::int+1), 'Load', 3+n%3, 'Good', 'Does what it should.', 'approved', now() - n * interval '30 minutes'
    FROM generate_series(1,$4::int) n ON CONFLICT DO NOTHING`,
    [s, SIZE.products, SIZE.customers, SIZE.reviews],
  );
  // Orders of one or two lines. Newer days are busier than older ones.
  await run(
    "CREATE TEMP TABLE v ON COMMIT DROP AS SELECT row_number() OVER (ORDER BY id) - 1 AS i, id, product_id, price, title, sku FROM variants",
  );
  await run("CREATE INDEX ON v (i)");
  await run(
    `CREATE TEMP TABLE o ON COMMIT DROP AS SELECT n, now() - power(1 - n::float8/$1::int, 2) * interval '700 days' - interval '2 hours' AS at, (n*7919)%$2::int+1 AS customer FROM generate_series(1,$1::int) n`,
    [SIZE.orders, SIZE.customers],
  );
  await run(
    `CREATE TEMP TABLE l ON COMMIT DROP AS SELECT o.n, o.at, k, v.*, 1+(o.n+k)%3 AS quantity FROM o CROSS JOIN generate_series(0,1) k JOIN v ON v.i = (o.n::bigint*31 + k*977) % (SELECT count(*) FROM v) WHERE k <= o.n%2`,
  );
  await run(
    "CREATE TEMP TABLE t ON COMMIT DROP AS SELECT n, sum(price*quantity)::bigint AS goods, round(sum(price*quantity)*0.18)::bigint AS tax FROM l GROUP BY 1; CREATE INDEX ON t (n); CREATE INDEX ON l (n); ANALYZE o; ANALYZE l; ANALYZE t",
  );
  const home = JSON.stringify({ name: "Load User", line1: "1 Street", city: "Lahore", postalCode: "54000", country: "PK" });
  await run(
    "INSERT INTO carts (id,store_id,token_hash,customer_id,status,updated_at) SELECT 'cart_'||n, $1, md5(n::text), 'cus_'||customer, 'converted', at FROM o",
    [s],
  );
  await run(
    `INSERT INTO checkouts (id,store_id,cart_id,token_hash,customer_id,email,shipping_address,billing_address,lines,currency,subtotal,discount,shipping,tax,total,status,expires_at,created_at)
    SELECT 'chk_'||o.n, $1, 'cart_'||o.n, md5('c'||o.n), 'cus_'||customer, 'user'||customer||'@load.example', $2::jsonb, $2::jsonb, (SELECT jsonb_agg(jsonb_build_object('variantId',id,'productId',product_id,'sku',sku,'title',title,'unitPrice',price,'quantity',quantity,'kind','physical')) FROM l WHERE l.n=o.n),
      'pkr', t.goods, 0, 25000, t.tax, t.goods+25000+t.tax, 'completed', at, at FROM o JOIN t USING (n)`,
    [s, home],
  );
  await run(
    `INSERT INTO orders (id,store_id,number,checkout_id,customer_id,email,shipping_address,billing_address,currency,subtotal,discount,shipping,tax,total,status,payment_status,fulfillment_status,created_at,shipping_label,tax_lines)
    SELECT 'ord_'||o.n, $1, 1000+o.n, 'chk_'||o.n, 'cus_'||customer, 'user'||customer||'@load.example', $2::jsonb, $2::jsonb, 'pkr', t.goods, 0, 25000, t.tax, t.goods+25000+t.tax, 'confirmed', CASE WHEN o.n%20=0 THEN 'partially_refunded' ELSE 'paid' END,
      CASE WHEN at > now() - interval '2 days' THEN 'unfulfilled' ELSE 'delivered' END, at, 'Standard', jsonb_build_array(jsonb_build_object('name','GST','rateBps',1800,'taxable',t.goods,'amount',t.tax)) FROM o JOIN t USING (n)`,
    [s, home],
  );
  await run("UPDATE stores SET order_counter=1000+$2 WHERE id=$1", [s, SIZE.orders]);
  await run(
    "INSERT INTO order_items (id,store_id,order_id,variant_id,product_id,title,sku,unit_price,quantity,tax) SELECT 'oi_'||n||'_'||k, $1, 'ord_'||n, id, product_id, title, sku, price, quantity, 0 FROM l",
    [s],
  );
  await run("INSERT INTO order_item_stock (store_id,order_item_id,location_id,quantity) SELECT $1, 'oi_'||n||'_'||k, $2, quantity FROM l", [
    s,
    place,
  ]);
  await run(
    "INSERT INTO payments (id,store_id,checkout_id,order_id,provider,provider_ref,amount,currency,status,created_at,updated_at) SELECT 'pay_'||o.n, $1, 'chk_'||o.n, 'ord_'||o.n, 'mock', 'mock_'||o.n, t.goods+25000+t.tax, 'pkr', 'succeeded', at, at FROM o JOIN t USING (n)",
    [s],
  );
  await run(
    "INSERT INTO refunds (id,store_id,payment_id,amount,idempotency_key,group_key,provider_ref,status,created_at,settled_at) SELECT 're_'||n, $1, 'pay_'||n, 10000, 'load-'||n, 'load-'||n, 'mockre_'||n, 'succeeded', at, at FROM o WHERE n%20=0",
    [s],
  );
  await run(
    "INSERT INTO shipments (id,store_id,order_id,carrier,tracking_number,status,created_at,updated_at) SELECT 'shp_'||n, $1, 'ord_'||n, 'TCS', 'TCS-'||n, 'delivered', at + interval '1 day', at + interval '2 days' FROM o WHERE at <= now() - interval '2 days'",
    [s],
  );
  await run(
    "INSERT INTO inventory_transactions (store_id,variant_id,delta,reason,location_id,created_at) SELECT $1, id, 100000, 'initial', $2, now() - interval '701 days' FROM v",
    [s, place],
  );
  await run(
    "INSERT INTO inventory_transactions (store_id,variant_id,delta,reason,reference,location_id,created_at) SELECT $1, id, -quantity, 'sale', 'ord_'||n, $2, at FROM l",
    [s, place],
  );
  await run(
    "INSERT INTO stock_levels (store_id,variant_id,location_id,on_hand) SELECT $1, v.id, $2, 100000 - COALESCE((SELECT sum(quantity) FROM l WHERE l.id=v.id),0) FROM v",
    [s, place],
  );
  await run("COMMIT");
  c.release();
  await sql("VACUUM ANALYZE");
  return store;
}

// ---- Measuring ----
const agent = new Agent({ keepAlive: true, maxSockets: 1000 });
/** One request. The time ends when the whole answer has arrived. */
const call = (base, method, path, headers = {}, body) =>
  new Promise((resolve, reject) => {
    const text = body === undefined ? undefined : JSON.stringify(body);
    const req = request(
      base + path,
      {
        agent,
        method,
        headers: { ...headers, ...(text && { "content-type": "application/json", "content-length": Buffer.byteLength(text) }) },
      },
      (res) => {
        const parts = [];
        res.on("data", (d) => parts.push(d));
        res.on("end", () => resolve({ status: res.statusCode, text: () => Buffer.concat(parts).toString() }));
      },
    );
    req.on("error", reject);
    req.end(text);
  });
const at = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;
const round = (n) => Math.round(n * 10) / 10;
function summary(times, seconds) {
  const sorted = [...times].sort((a, b) => a - b);
  return {
    requests: sorted.length,
    perSecond: round(sorted.length / seconds),
    p50: round(at(sorted, 0.5)),
    p95: round(at(sorted, 0.95)),
    p99: round(at(sorted, 0.99)),
    max: round(at(sorted, 1)),
  };
}
/** Processor time in seconds that the server and PostgreSQL have used so far, including connections that are already closed. */
async function processorTime(pid) {
  let server = 0;
  let database = 0;
  for (const p of await readdir("/proc")) {
    if (!/^\d+$/.test(p)) continue;
    const stat = await readFile(`/proc/${p}/stat`, "utf8").catch(() => "");
    const name = stat.slice(stat.indexOf("(") + 1, stat.lastIndexOf(")"));
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    const seconds = (Number(fields[11]) + Number(fields[12])) / 100;
    if (Number(p) === pid) server = seconds;
    else if (name.startsWith("postgres")) database += seconds + (Number(fields[13]) + Number(fields[14])) / 100;
  }
  return { server, database };
}
const memory = async (pid) => Math.round(Number((await readFile(`/proc/${pid}/status`, "utf8")).match(/VmRSS:\s+(\d+)/)[1]) / 1024);

const results = [];
/** Keeps `people` busy for some seconds: everybody starts the next round as soon as the last one is finished. */
async function measure(server, name, people, round_, seconds = SECONDS) {
  if (only && !name.includes(only)) return;
  const times = [];
  const problems = new Map();
  const cpu = await processorTime(server.pid);
  const started = performance.now();
  const end = started + seconds * 1000;
  await Promise.all(
    Array.from({ length: people }, async (_, person) => {
      for (let n = 0; performance.now() < end; n++) {
        const t = performance.now();
        const problem = await round_(person, n).catch((e) => e.message);
        times.push(performance.now() - t);
        if (problem) problems.set(problem, (problems.get(problem) ?? 0) + 1);
      }
    }),
  );
  const took = (performance.now() - started) / 1000;
  const after = await processorTime(server.pid);
  const row = {
    name,
    people,
    ...summary(times, took),
    problems: Object.fromEntries(problems),
    serverCpu: Math.round(((after.server - cpu.server) / took) * 100),
    databaseCpu: Math.round(((after.database - cpu.database) / took) * 100),
    memoryMb: await memory(server.pid),
  };
  results.push(row);
  print(row);
  return row;
}
function print(r) {
  const bad = Object.entries(r.problems ?? {})
    .map(([k, v]) => `${v} x ${k}`)
    .join(", ");
  console.log(
    `${r.name.padEnd(46)} ${String(r.people).padStart(4)} ${String(r.perSecond).padStart(8)}/s  p50 ${String(r.p50).padStart(7)}  p95 ${String(r.p95).padStart(7)}  p99 ${String(r.p99).padStart(7)}  max ${String(r.max).padStart(7)} ms  cpu ${r.serverCpu}%+${r.databaseCpu}%  ${r.memoryMb} MB${bad ? `  PROBLEMS: ${bad}` : ""}`,
  );
}

let port = 4600;
async function serve(env = {}) {
  port++;
  const child = spawn(process.execPath, [`${root}packages/server/dist/cli.js`, "serve"], {
    cwd: `${root}.load`, // Without the project's own .env and plugins.
    env: {
      PATH: process.env.PATH,
      NODE_ENV: "development",
      ENABLE_MOCK_PAYMENTS: "true",
      DATABASE_URL: url,
      PORT: String(port),
      RATE_LIMIT_MAX: "100000000",
      RATE_LIMIT_STRICT_MAX: "100000000",
      TRUST_PROXY: "1",
      METRICS_TOKEN: "load-test-metrics-token",
      PUBLIC_URL: `http://127.0.0.1:${port}`,
      ...env,
    },
    stdio: ["ignore", "ignore", "inherit"],
  });
  process.once("exit", () => child.kill()); // Also when this script fails.
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    if (
      await call(base, "GET", "/health/ready").then(
        (r) => r.status === 200,
        () => false,
      )
    )
      break;
    if (i > 100) throw new Error("The server did not start");
    await new Promise((r) => setTimeout(r, 100));
  }
  return {
    base,
    pid: child.pid,
    stop: () =>
      new Promise((r) => {
        child.once("exit", r);
        child.kill("SIGTERM");
      }),
  };
}

// ---- What people do ----
const pick = (n) => 1 + Math.floor(Math.random() * n);
const words = ["cotton", "linen", "shirt", "scarf", "blanket", "kurta", "winter shawl", "striped bag", "SKU-77-1", "faisalabad towel"];
const expect200 = (r, step) => (r.status === 200 ? undefined : `${step} ${r.status}`);
const shopper = (base, key) => {
  // Everybody has an address of their own, as behind a proxy. The limits for guessing are counted per address.
  const from = () => ({ "x-api-key": key, "x-forwarded-for": `10.${pick(250)}.${pick(250)}.${pick(250)}` });
  const get = (path, step) => async () => expect200(await call(base, "GET", path(), from()), step);
  const steps = { list: [], add: [], quote: [], checkout: [], pay: [], confirm: [] };
  return {
    steps,
    list: get(() => `/v1/products?limit=20&offset=${20 * (pick(20) - 1)}`, "list"),
    category: get(() => "/v1/products?category=home&sort=price_asc&limit=20", "category"),
    search: get(() => `/v1/products?limit=20&search=${encodeURIComponent(words[pick(words.length) - 1])}`, "search"),
    product: get(() => `/v1/products/item-${pick(SIZE.products)}`, "product"),
    reviews: get(() => `/v1/products/item-${pick(SIZE.products)}/reviews`, "reviews"),
    async login() {
      const body = { email: `user${pick(SIZE.customers)}@load.example`, password: PASSWORD };
      return expect200(await call(base, "POST", "/v1/auth/login", from(), body), "login");
    },
    /** From an empty cart to an order number, with every request a browser would send. */
    async buy(variantId, { payOnly = true } = {}) {
      const h = from();
      const timed = async (step, method, path, headers, body) => {
        const t = performance.now();
        const r = await call(base, method, path, { ...h, ...headers }, body);
        steps[step]?.push(performance.now() - t);
        if (r.status !== 200) throw new Error(`${step} ${r.status} ${payOnly ? "" : JSON.parse(r.text()).error.code}`.trim());
        return JSON.parse(r.text());
      };
      const { cart, token: cartToken } = await timed("cart", "POST", "/v1/carts", {});
      const mine = { "x-cart-token": cartToken };
      await timed("add", "POST", `/v1/carts/${cart.id}/items`, mine, { variantId, quantity: 1 });
      await timed("quote", "POST", `/v1/carts/${cart.id}/quote`, mine, {
        country: "PK",
        shippingMethodId: "ship_load",
        couponCode: "LOAD10",
      });
      const { checkout, token: checkoutToken } = await timed("checkout", "POST", "/v1/checkouts", mine, {
        cartId: cart.id,
        email: `user${pick(SIZE.customers)}@load.example`,
        shippingAddress: { name: "Load User", line1: "1 Street", city: "Lahore", postalCode: "54000", country: "PK" },
        shippingMethodId: "ship_load",
        couponCode: "LOAD10",
      });
      const token = { "x-checkout-token": checkoutToken };
      await timed("pay", "POST", `/v1/checkouts/${checkout.id}/payment`, token, { provider: "mock" });
      await timed("mock", "POST", `/v1/checkouts/${checkout.id}/mock-pay`, token, {});
      const done = await timed("confirm", "POST", `/v1/checkouts/${checkout.id}/sync`, token, {});
      if (!done.order) throw new Error("no order");
    },
  };
};
const anyVariant = () => `var_${1 + pick(SIZE.products - 1)}_1`; // The first product sells out in a part of its own.

await mkdir(`${root}.load`, { recursive: true });
console.log(
  `Filling ${new URL(url).pathname.slice(1)}: ${Object.entries(SIZE)
    .map(([k, v]) => `${v} ${k}`)
    .join(", ")}`,
);
const filling = performance.now();
const store = await fill();
console.log(
  `Ready after ${round((performance.now() - filling) / 1000)} s. ${cpus().length} processors (${cpus()[0].model}), ${Math.round(totalmem() / 2 ** 30)} GB. The load comes from the same machine.\n`,
);
const before = await checkIntegrity(pool);
if (before.length) throw new Error(`The generated data is not consistent: ${JSON.stringify(before)}`);

let server = await serve();
const idle = await memory(server.pid);
let person = shopper(server.base, store.publicKey);
await measure({ ...server }, "warm-up", 20, person.list, 3);
results.length = 0;
await measure(server, "product list", 50, person.list);
await measure(server, "category, cheapest first", 50, person.category);
await measure(server, "search", 50, person.search);
await measure(server, "product page", 50, person.product);
await measure(server, "reviews of a product", 50, person.reviews);
await measure(server, "sign in", 10, person.login);
for (const people of [10, 50, 100, 200]) {
  for (const list of Object.values(person.steps)) list.length = 0;
  const row = await measure(server, "whole purchase, 7 requests", people, () => person.buy(anyVariant()));
  if (row) {
    row.steps = Object.fromEntries(["add", "quote", "checkout", "pay", "confirm"].map((k) => [k, summary(person.steps[k], 1)]));
    console.log(
      `   ${Object.entries(row.steps)
        .map(([k, v]) => `${k} p50 ${v.p50} p95 ${v.p95}`)
        .join(" | ")}`,
    );
  }
}

// ---- Staff ----
const admin = { "x-api-key": store.secretKey };
const staff = (path, step) => async () => expect200(await call(server.base, "GET", `/v1/admin/${path()}`, admin), step);
const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
await measure(
  server,
  "admin: orders, newest first",
  5,
  staff(() => "orders?limit=50", "orders"),
);
await measure(
  server,
  "admin: order search by email",
  5,
  staff(() => `orders?limit=50&search=user${pick(SIZE.customers)}@load.example`, "search"),
);
await measure(
  server,
  "admin: customers",
  5,
  staff(() => "customers?limit=50", "customers"),
);
await measure(
  server,
  "admin: dashboard numbers, 30 days",
  5,
  staff(() => `analytics?from=${day(29)}&to=${day(0)}`, "analytics"),
);
await measure(
  server,
  "admin: dashboard numbers, 365 days",
  2,
  staff(() => `analytics?from=${day(364)}&to=${day(0)}`, "analytics"),
);
for (const name of ["sales", "orders", "customers", "products", "inventory"])
  await measure(
    server,
    `admin: report ${name}, 365 days, CSV`,
    1,
    staff(() => `reports/${name}?from=${day(364)}&to=${day(0)}&format=csv`, name),
    Math.min(SECONDS, 8),
  );

// ---- Everything at once, for longer. Shows whether memory keeps growing and whether one kind of request slows down the others. ----
/** Runs one of several actions and keeps the times of each kind apart. */
const kinds = {};
const timedAs = async (kind, run) => {
  const t = performance.now();
  const problem = await run();
  kinds[kind] ??= [];
  kinds[kind].push(performance.now() - t);
  return problem;
};
const perKind = (row, seconds) => {
  row.kinds = Object.fromEntries(Object.entries(kinds).map(([k, times]) => [k, summary(times, seconds)]));
  for (const k of Object.keys(kinds)) delete kinds[k];
  for (const [k, v] of Object.entries(row.kinds))
    console.log(`   ${k.padEnd(12)} ${String(v.perSecond).padStart(7)}/s  p50 ${v.p50}  p95 ${v.p95}  p99 ${v.p99} ms`);
};
if (!only || "mixed".includes(only)) {
  const samples = [];
  const timer = setInterval(async () => samples.push(await memory(server.pid).catch(() => 0)), 2000);
  const mixed = await measure(
    server,
    "mixed",
    40,
    () => {
      const r = Math.random();
      if (r < 0.35) return timedAs("list", person.list);
      if (r < 0.7) return timedAs("product", person.product);
      if (r < 0.85) return timedAs("search", person.search);
      if (r < 0.87) return timedAs("sign in", person.login);
      return timedAs("purchase", () => person.buy(anyVariant()));
    },
    SECONDS * 8,
  );
  clearInterval(timer);
  perKind(mixed, SECONDS * 8);
  mixed.memoryOverTime = samples;
  console.log(`   memory: ${idle} MB before any request, then ${samples.filter((_, i) => i % 5 === 0).join(", ")} MB`);
}
if (!only || "rush".includes(only)) {
  const rush = await measure(server, "rush: 60 sign in at once while 10 browse", 70, (who) =>
    who < 60 ? timedAs("sign in", person.login) : timedAs("product", person.product),
  );
  perKind(rush, SECONDS);
}

// ---- One thing that everybody wants ----
if (!only || "scarce".includes(only)) {
  const [variant, pieces, buyers] = ["var_1_1", 100, 400];
  await sql("UPDATE stock_levels SET on_hand=$2 WHERE variant_id=$1", [variant, pieces]);
  await sql(
    "INSERT INTO inventory_transactions (store_id,variant_id,delta,reason) SELECT store_id, id, on_hand - (SELECT sum(delta) FROM inventory_transactions WHERE variant_id=$1), 'count' FROM variants WHERE id=$1",
    [variant],
  );
  const t = performance.now();
  const answers = await Promise.all(
    Array.from({ length: buyers }, () =>
      person.buy(variant, { payOnly: false }).then(
        () => "order",
        (e) => e.message,
      ),
    ),
  );
  const tally = [...new Set(answers)].map((a) => [a, answers.filter((x) => x === a).length]);
  const left = (await sql("SELECT on_hand, reserved FROM variants WHERE id=$1", [variant])).rows[0];
  const row = { name: "scarce", buyers, pieces, seconds: round((performance.now() - t) / 1000), answers: Object.fromEntries(tally), left };
  results.push(row);
  console.log(
    `\n${buyers} buyers at the same moment for ${pieces} pieces: ${tally.map(([a, n]) => `${n} x ${a}`).join(", ")}. Left: ${left.on_hand}, reserved: ${left.reserved}. ${row.seconds} s`,
  );
}
await server.stop();

// ---- Connections to the database ----
for (const size of [2, 5, 10, 20]) {
  if (only && !"pool".includes(only)) break;
  server = await serve({ DATABASE_POOL_MAX: String(size) });
  person = shopper(server.base, store.publicKey);
  let waiting = 0;
  const timer = setInterval(async () => {
    const text = (await call(server.base, "GET", "/metrics", { authorization: "Bearer load-test-metrics-token" })).text();
    waiting = Math.max(waiting, Number(text.match(/state="waiting"} (\d+)/)?.[1] ?? 0));
  }, 500);
  const row = await measure(server, `pool of ${size}, whole purchase`, 50, () => person.buy(anyVariant()));
  clearInterval(timer);
  if (row) row.mostWaiting = waiting;
  await server.stop();
}

// ---- The limit for one visitor ----
if (!only || "limit".includes(only)) {
  server = await serve({ RATE_LIMIT_MAX: "", RATE_LIMIT_STRICT_MAX: "", TRUST_PROXY: "1" });
  const visit = (ip) => call(server.base, "GET", "/v1/products?limit=1", { "x-api-key": store.publicKey, "x-forwarded-for": ip });
  const greedy = { 200: 0, 429: 0 };
  const t = performance.now();
  const [, others] = await Promise.all([
    Promise.all(
      Array.from({ length: 20 }, async () => {
        for (let i = 0; i < 100; i++) greedy[(await visit("203.0.113.9")).status]++;
      }),
    ),
    Promise.all(Array.from({ length: 200 }, async (_, i) => (await visit(`198.51.100.${i}`)).status)),
  ]);
  const row = {
    name: "limit",
    requests: 2000,
    answered: greedy[200],
    refused: greedy[429],
    othersAnswered: others.filter((s) => s === 200).length,
    others: others.length,
    seconds: round((performance.now() - t) / 1000),
  };
  results.push(row);
  console.log(
    `\nLimit of 300 a minute: one visitor sent 2000 requests in ${row.seconds} s, ${row.answered} were answered and ${row.refused} refused. Of ${row.others} other visitors ${row.othersAnswered} were answered.`,
  );
  await server.stop();
}

const after = await checkIntegrity(pool);
const orders = (
  await sql("SELECT count(*)::int AS n FROM orders WHERE id NOT LIKE 'ord\\_%\\_' AND number > 1000 + $1::int", [SIZE.orders])
).rows[0].n;
console.log(
  `\n${orders} orders were placed during the test. ${after.length ? `INCONSISTENT: ${JSON.stringify(after)}` : "Stock, orders, payments and refunds are consistent."}`,
);
await writeFile(
  `${root}.load/results.json`,
  JSON.stringify(
    {
      at: new Date().toISOString(),
      processors: cpus().length,
      model: cpus()[0].model,
      memoryGb: Math.round(totalmem() / 2 ** 30),
      node: process.version,
      size: SIZE,
      secondsPerMeasurement: SECONDS,
      idleMemoryMb: idle,
      results,
      ordersPlaced: orders,
      problems: after,
    },
    null,
    2,
  ),
);
await pool.end();
agent.destroy();
process.exit(after.length ? 1 : 0);
