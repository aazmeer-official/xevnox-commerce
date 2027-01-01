// Do the tests notice when a protection is missing? One protection after another is switched off in the built server,
// and the tests that should catch it are run. A change that no test notices is reported as SURVIVED and fails this check.
// Usage: pnpm build && node scripts/check-tests.mjs [part of a name ...]      It needs the same test database as `pnpm test`.
import { spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { root, shell } from "./files.mjs";

const SERVER = "packages/server/dist/";
/** [what is switched off, file, text in that file, replacement, test files] */
const CHANGES = [
  ["a repeated webhook is acted on again", "payments.js", 'return "duplicate";', ";", ["payments"]],
  [
    "the amount in the provider's answer is not compared",
    "payments.js",
    "intent.amount !== null && intent.amount !== pay.amount",
    "false",
    ["payments"],
  ],
  ["a message about another payment is accepted", "payments.js", "if (wrong) {", "if (false) {", ["payments"]],
  ["an unpaid payment counts as paid", "payments.js", 'if (intent.status !== "succeeded") {', "if (false) {", ["payments"]],
  [
    "the row lock on the checkout is missing",
    "payments.js",
    'const co = await one(c, "SELECT * FROM checkouts WHERE id=$1 FOR UPDATE", [found.checkout_id]);',
    'const co = await one(c, "SELECT * FROM checkouts WHERE id=$1", [found.checkout_id]);',
    ["payments", "integration", "gift-cards"],
  ],
  [
    "more can be refunded than was paid",
    "payments.js",
    'if (left > 0)\n            fail("VALIDATION_ERROR"',
    'if (false)\n            fail("VALIDATION_ERROR"',
    ["payments"],
  ],
  ["the same refund request pays out twice", "payments.js", "if (!before.length)", "if (true)", ["payments", "gift-cards"]],
  [
    "a card is refunded although its gift cards were spent",
    "payments.js",
    "if (payments.length && refunded + asked > paid - n)",
    "if (false)",
    ["gift-cards"],
  ],
  [
    "any signature is accepted",
    "../../commerce-stripe/dist/index.js",
    "const event = stripe.webhooks.constructEvent(rawBody, signature, secret);",
    "const event = JSON.parse(rawBody.toString());",
    ["payments"],
  ],
  [
    "a price in dinars is charged at a tenth",
    "../../commerce-stripe/dist/index.js",
    "THREE_DECIMALS.has(currency.toLowerCase()) ? 10 : 1",
    "1",
    ["payments"],
  ],
  ["live events reach a test server", "../../commerce-stripe/dist/index.js", "if (event.livemode !== live)", "if (false)", ["payments"]],
  ["an order is restocked before its refund has arrived", "orders.js", "if (money.pending > 0)", "if (false)", ["payments", "hardening"]],
  [
    "an order is cancelled although its refund was declined",
    "orders.js",
    "if (money.returned < money.paid) {",
    "if (false) {",
    ["payments", "hardening"],
  ],
  ["stock is sold twice", "inventory.js", "AND on_hand-reserved >= $3", "AND $3::int IS NOT NULL", ["integration"]],
  ["an expired gift card is spent", "gift-cards.js", "if (card.expires_at && card.expires_at <= new Date())", "if (false)", ["gift-cards"]],
  ["an expired gift card looks fine to staff", "gift-cards.js", "g.expires_at <= now() AS expired", "false AS expired", ["gift-cards"]],
  [
    "wrong gift card codes are not counted",
    "storefront-routes.js",
    'await limitAttempts(pool, "gift-card", [storeId, clientKey(req.ip)], 20, 600)',
    "{ undo: async () => undefined }",
    ["gift-cards"],
  ],
  ["roles are not checked", "admin-routes.js", "if (!who.permissions.includes(permission))", "if (false)", ["hardening"]],
  ["people give away rights they do not have", "staff.js", "if (missing.length)", "if (false)", ["security"]],
  [
    "orders of other customers can be opened",
    "orders.js",
    "AND ($3::text IS NULL OR o.customer_id=$3)`",
    "AND ($3::text IS NULL OR true)`",
    ["security"],
  ],
  [
    "orders of other stores can be opened",
    "orders.js",
    "WHERE o.store_id=$1 AND o.id=$2",
    "WHERE $1::text IS NOT NULL AND o.id=$2",
    ["security", "integration"],
  ],
  [
    "a cart opens without its token",
    "cart.js",
    "AND (token_hash=$3 OR customer_id=$4) AND status='active'",
    "AND ($3::text IS NOT NULL OR customer_id=$4) AND status='active'",
    ["security"],
  ],
  [
    "a checkout opens without its token",
    "checkout.js",
    "FROM checkouts WHERE store_id=$1 AND id=$2 AND token_hash=$3`, [storeId, id, sha256(token)]",
    "FROM checkouts WHERE store_id=$1 AND id=$2 AND $3::text IS NOT NULL`, [storeId, id, sha256(token)]",
    ["security"],
  ],
  ["attempts are never limited", "limits.js", "if (row.count > max)", "if (false)", ["security"]],
  [
    "a changed price is charged without asking",
    "checkout.js",
    "if (d.expectedTotal !== undefined && d.expectedTotal !== t.total)",
    "if (false)",
    ["commerce"],
  ],
  ["sold files can be downloaded for ever", "orders.js", "AND d.remaining > 0", "AND true", ["features"]],
  [
    "webhooks reach private addresses",
    "events.js",
    "export const isPublicAddress = (ip) =>",
    "export const isPublicAddress = (ip) => ip !== '' ||",
    ["analytics-webhooks-plugins", "security"],
  ],
  ["plugins see personal data", "plugins.js", 'this.sees(name, "customer-data") ? row.payload', "true ? row.payload", ["features"]],
  ["formulas reach the spreadsheet", "reports.js", "/^[=+\\-@\\t\\r]/.test(s)", "false", ["reports"]],
  // biome-ignore lint/suspicious/noTemplateCurlyInString: this is the text of the file that is changed
  ["markup in names reaches the invoice", "invoice.js", ".replace(/[&<>\"']/g, (ch) => `&#${ch.charCodeAt(0)};`)", "", ["features"]],
  ["a deadlock is not repeated", "db.js", 'new Set(["40P01", "40001"])', "new Set()", ["gift-cards", "commerce", "hardening"]],
  [
    "the ledger of gift cards can be rewritten",
    "../migrations/004_payment_ledger.sql",
    "CREATE TRIGGER gift_card_entries_append_only BEFORE UPDATE OR DELETE ON gift_card_entries FOR EACH ROW EXECUTE FUNCTION refuse_change();",
    "",
    ["gift-cards"],
  ],
  [
    "a balance can be changed without the ledger",
    "../migrations/004_payment_ledger.sql",
    "CREATE TRIGGER gift_card_balance_protected BEFORE UPDATE OF balance ON gift_cards FOR EACH ROW EXECUTE FUNCTION protect_gift_card_balance();",
    "",
    ["gift-cards"],
  ],
  [
    "the currency in the provider's answer is not compared",
    "payments.js",
    "intent.currency.toLowerCase() !== pay.currency",
    "false",
    ["payments"],
  ],
  [
    "the provider's answer may be about another payment of ours",
    "payments.js",
    "intent.paymentId && intent.paymentId !== pay.id",
    "false",
    ["payments"],
  ],
  [
    "a late message moves a refund backwards",
    "payments.js",
    "if (r.status === status || !canTransition(refundTransitions, r.status, status))",
    "if (r.status === status)",
    ["payments"],
  ],
  [
    "the key of one refund is accepted for another",
    "payments.js",
    "if (before.reduce((n, r) => n + r.amount, 0) !== amount || before.some((r) => !paymentIds.includes(r.payment_id)))",
    "if (false)",
    ["payments", "gift-cards"],
  ],
  [
    "one cart becomes two orders",
    "payments.js",
    'SELECT 1 FROM orders o JOIN checkouts k ON k.id=o.checkout_id WHERE k.cart_id=$1 LIMIT 1", [cartId]',
    'SELECT 1 FROM orders o JOIN checkouts k ON k.id=o.checkout_id WHERE k.cart_id=$1 AND false LIMIT 1", [cartId]',
    ["payments"],
  ],
  [
    "the row lock on the cart is missing",
    "payments.js",
    "SELECT 1 FROM carts WHERE id=$1 FOR NO KEY UPDATE",
    "SELECT 1 FROM carts WHERE id=$1",
    ["payments"],
  ],
  ["late money uses a discount code that is used up", "payments.js", "await claimCouponsAgain(c, co);", "", ["payments"]],
  [
    "late money for a deleted account becomes an order without an address",
    "payments.js",
    "if (ordered || co.email === DELETED_EMAIL) {",
    "if (ordered) {",
    ["payments"],
  ],
  [
    "nobody asks about requests that a customer has left behind",
    "payments.js",
    "THEN now() + interval '2 days' END",
    "THEN NULL::timestamptz END",
    ["providers"],
  ],
  ["a new checkout keeps the goods of the one that is paid", "payments.js", "if (other)", "if (false)", ["providers", "payments"]],
  [
    "open requests stay open after the cart was paid",
    "payments.js",
    "for (const other of result.pointless ?? [])",
    "for (const other of [])",
    ["payments"],
  ],
  [
    "a wrong key at the provider looks like a mistake of the customer",
    "payments.js",
    "...providers.map(guarded)",
    "...providers",
    ["payments"],
  ],
  ["a return is paid back twice", "returns.js", "if (running.parts && !running.failed)", "if (false)", ["features"]],
  [
    "anybody can write messages in JazzCash's name",
    "../../commerce-jazzcash/dist/index.js",
    "if (!hashMatches(fields, o.integritySalt))",
    "if (false)",
    ["providers"],
  ],
  [
    "answers with a wrong JazzCash signature are believed",
    "../../commerce-jazzcash/dist/index.js",
    "if (answer.pp_SecureHash && !hashMatches(answer, o.integritySalt))",
    "if (false)",
    ["providers"],
  ],
  [
    "Easypaisa may answer about another payment",
    "../../commerce-easypaisa/dist/index.js",
    "((answer.orderId && String(answer.orderId) !== ref) || (answer.storeId && String(answer.storeId) !== o.storeId))",
    "false",
    ["providers"],
  ],
  [
    "a blocked gift card is spent",
    "gift-cards.js",
    'if (card.status !== "active" || card.currency !== currency)',
    "if (card.currency !== currency)",
    ["gift-cards"],
  ],
  [
    "saved gift cards of other customers can be spent",
    "gift-cards.js",
    "WHERE store_id=$1 AND id=$2 AND customer_id=$3",
    "WHERE store_id=$1 AND id=$2 AND $3::text IS NOT NULL",
    ["gift-cards", "security"],
  ],
  [
    "a public key opens the admin API",
    "admin-routes.js",
    'if (key.kind !== "secret")',
    "if (false)",
    ["security", "integration", "hardening"],
  ],
  [
    "orders of a customer are shown without the right to see orders",
    "admin-orders-routes.js",
    'permissions.includes("orders:read")',
    "true",
    ["security"],
  ],
  [
    "a link for a new password works twice",
    "recovery.js",
    "AND used_at IS NULL AND expires_at > now()",
    "AND expires_at > now()",
    ["email-admin", "security"],
  ],
  [
    "other devices stay signed in after a new password",
    "customers.js",
    "DELETE FROM sessions WHERE store_id=$1 AND customer_id=$2 AND token_hash<>$3",
    "DELETE FROM sessions WHERE store_id=$1 AND customer_id=$2 AND false AND token_hash<>$3",
    ["security", "hardening", "commerce", "features"],
  ],
  [
    "a discount code is used more often than allowed",
    "cart.js",
    'if (coupon.usageLimit !== null && (await used("", [])) >= coupon.usageLimit)',
    "if (false)",
    ["integration"],
  ],
  ["the row lock on discount codes is missing", "cart.js", 'read(" FOR UPDATE")', 'read("")', ["integration"]],
  [
    "the row lock on gift cards is missing",
    "gift-cards.js",
    "id = ANY($2) ORDER BY id FOR UPDATE",
    "id = ANY($2) ORDER BY id",
    ["gift-cards"],
  ],
  [
    "any file is accepted as a picture",
    "storage.js",
    "KINDS.find((k) => k.test(body)) ??",
    "KINDS[0] ??",
    ["security", "hardening", "commerce", "features"],
  ],
  ["everybody is told to be the first to start a payment", "payments.js", "AND data->>'requested' IS DISTINCT FROM 'true'", "", ["audit"]],
  ["a payment whose start got lost blocks the customer", "payments.js", "&& this.unanswered(step.payment)", "&& false", ["audit"]],
  ["paid without an amount is believed", "payments.js", "if (missing) {", "if (false) {", ["audit"]],
  [
    "an unsigned answer of JazzCash is believed",
    "../../commerce-jazzcash/dist/index.js",
    "&& !answer.pp_SecureHash",
    "&& false",
    ["providers"],
  ],
  [
    "a refund is looked for on Stripe's first page only",
    "../../commerce-stripe/dist/index.js",
    "for await (const r of stripe.refunds.list({ payment_intent: ref, limit: 100 }))",
    "for (const r of (await stripe.refunds.list({ payment_intent: ref, limit: 100 })).data)",
    ["audit"],
  ],
  ["an owner works without a second step", "admin-routes.js", "if (context.staffMfaRequired &&", "if (false &&", ["staff-mfa"]],
  ["a code of the app works twice", "mfa.js", "AND totp_last_step < $2", "AND $2::bigint IS NOT NULL", ["staff-mfa"]],
  ["a session from before the second step stays valid", "staff.js", "AND (s.mfa OR u.totp_enabled_at IS NULL)", "", ["staff-mfa"]],
  ["sensitive changes ask for nothing", "admin-routes.js", "mfa.SENSITIVE.includes(permission)", "false", ["staff-mfa"]],
  ["an empty HOST opens the server to the whole network", "cli.js", "delete env[name];", ";", ["cli"]],
  ["a mistyped request limit is no limit at all", "cli.js", "/^[1-9]\\d{0,8}$/.test(value)", "true", ["cli"]],
  [
    "old messages can be sent to a receiver again",
    "../../commerce/dist/webhooks.js",
    "if (age > (options.toleranceSeconds ?? 300))",
    "if (false)",
    ["analytics-webhooks-plugins"],
  ],
  [
    "the reason why a receiver cannot be reached is lost",
    "events.js",
    "reasonOf(e).slice(0, 300)",
    "e.message",
    ["analytics-webhooks-plugins"],
  ],
  ["an expired API key still works", "db.js", "AND (expires_at IS NULL OR expires_at > now())", "", ["categories-keys"]],
  ["a limited API key may do everything", "admin-routes.js", "key.permissions ? all.filter", "false ? all.filter", ["categories-keys"]],
  [
    "somebody can make a key with more rights than their own",
    "admin-settings-routes.js",
    "staff.assertCovers(permissions, b.permissions ?? staff.PERMISSIONS.secret_key);",
    ";",
    ["security"],
  ],
  ["two people can build a circle of categories", "catalog.js", "WHERE id=$1 FOR NO KEY UPDATE", "WHERE id=$1", ["categories-keys"]],
  ["any platform token is accepted", "platform-routes.js", "if (!timingSafeEqual(given, expected))", "if (false)", ["platform"]],
  [
    "two requests can both take the last place of a plan",
    "platform.js",
    'one(c, "SELECT 1 FROM platform_accounts WHERE id=$1 FOR NO KEY UPDATE", [accountId]);\n    if (!found)',
    'one(c, "SELECT 1 FROM platform_accounts WHERE id=$1", [accountId]);\n    if (!found)',
    ["platform"],
  ],
  ["the limits of a plan do not count", "platform.js", "if (used + more > limit)", "if (false)", ["platform"]],
  ["paying brings back a store that was suspended by hand", "platform.js", "AND suspended_for='payment'", "", ["platform"]],
  [
    "the customer reads what staff might pay back",
    "storefront-routes.js",
    "({ suggestedRefund: _forStaff, ...r }) => r",
    "(r) => r",
    ["features"],
  ],
  ["cash on delivery counts as paid at once", "orders.js", 'due ? "pending" : "paid"', '"paid"', ["cash"]],
  ["any amount of cash settles an order", "payments.js", "if (pay.amount !== input.amount)", "if (false)", ["cash"]],
  ["one person can order without end for cash", "payments.js", "if (n >= rules.maxOpenOrders)", "if (false)", ["cash"]],
  [
    "orders for cash that arrive together are not counted one after the other",
    "payments.js",
    'await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 14))"',
    'await c.query("SELECT length($1)"',
    ["cash"],
  ],
  ["a parcel can be cancelled while the courier still collects its cash", "payments.js", "if (!back)", "if (false)", ["cash"]],
  ["files are sold for cash on delivery", "payments.js", "if (physical(lines).length !== lines.length)", "if (false)", ["cash"]],
  ["unpaid cash is given back when an order is cancelled", "orders.js", " AND status='succeeded') AS paid", ") AS paid", ["cash"]],
];

const only = process.argv.slice(2);
const chosen = CHANGES.filter(([what]) => !only.length || only.some((part) => what.includes(part)));
const used = [...new Set(chosen.flatMap(([, , , , tests]) => tests))];
/** True when all tests pass. */
const passes = (tests) =>
  spawnSync("pnpm", ["exec", "vitest", "run", "--bail", "1", ...tests.map((t) => `packages/server/test/${t}.test.ts`)], {
    cwd: root,
    shell,
    env: { ...process.env, NODE_ENV: "test" },
    timeout: 300_000,
  }).status === 0;
// Without this, tests that fail for another reason would look like tests that notice everything.
if (!passes(used)) {
  console.error("The tests fail before anything was changed");
  process.exit(1);
}
let survived = 0;
let original;
let path;
const restore = () => original !== undefined && writeFile(path, original);
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => void Promise.resolve(restore()).then(() => process.exit(1)));
for (const [what, file, find, replace, tests] of chosen) {
  path = join(root, SERVER, file);
  original = await readFile(path, "utf8");
  const count = original.split(find).length - 1;
  if (count !== 1) {
    original = undefined;
    console.log(`BROKEN    ${what}: the text was found ${count} times in ${file}. Update this script.`);
    survived++;
    continue;
  }
  const started = Date.now();
  let unnoticed;
  try {
    await writeFile(
      path,
      original.replace(find, () => replace),
    );
    unnoticed = passes(tests);
  } finally {
    await restore();
    original = undefined;
  }
  if (unnoticed) survived++;
  console.log(`${unnoticed ? "SURVIVED " : "noticed  "} ${what} (${Math.round((Date.now() - started) / 1000)} s)`);
}
console.log(survived ? `${survived} of ${chosen.length} changes went unnoticed` : `All ${chosen.length} changes were noticed by a test`);
process.exit(survived ? 1 : 0);
