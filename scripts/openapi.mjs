// Writes packages/server/openapi.json, the description of the whole HTTP API for machines. Nothing in it is written by hand:
//   the routes come from the server, the types from the SDK that calls them, the sentences from API_DOCUMENTATION.md.
// Usage: node scripts/openapi.mjs [--check]      --check fails when the file is not up to date.
// The tests compare it with what the server really answers, see packages/server/test/helpers.ts.
import { readFile, writeFile } from "node:fs/promises";
import ts from "typescript";
import { root } from "./files.mjs";

const read = (file) => readFile(root + file, "utf8");
const TARGET = "packages/server/openapi.json";

// ---- Routes of the server ----
const ROUTE_FILES = ["app", "storefront-routes", "admin-routes", "admin-orders-routes", "admin-settings-routes", "platform-routes"];
const routes = new Map();
for (const f of ROUTE_FILES) {
  const source = await read(`packages/server/src/${f}.ts`);
  for (const [, method, path] of source.matchAll(/app\.(get|post|put|patch|delete)\(\s*"(\/[^"]+)"/g))
    routes.set(`${method} ${path}`, { method, path });
}
const sentences = new Map();
for (const [, method, path, rest] of (await read("API_DOCUMENTATION.md")).matchAll(/^\| `([A-Z]+) (\/[^`]+)` \|(.*)\|$/gm)) {
  const cells = rest.split(/(?<!\\)\|/).map((c) => c.trim());
  sentences.set(`${method.toLowerCase()} ${path}`, { text: cells.at(-1), permissions: cells.length > 1 ? cells[0] : undefined });
}

const plain = (path) => path.replace(/:\w+/g, "{}");

// ---- Types of the SDK ----
const files = ["index", "admin", "platform"].map((f) => `${root}packages/commerce/src/${f}.ts`);
// What the SDK does not call, or keeps to itself.
const REST = `${root}scripts/openapi-rest.ts`;
const program = ts.createProgram([...files, REST], {
  target: ts.ScriptTarget.ES2023,
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  lib: ["lib.es2023.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
  strict: true,
  exactOptionalPropertyTypes: false,
});
const checker = program.getTypeChecker();
const schemas = {};
const comment = (symbol) => ts.displayPartsToString(symbol?.getDocumentationComment(checker)).replace(/\s+/g, " ").trim();
const F = ts.TypeFlags;
function nameOf(type) {
  const symbol = type.aliasSymbol ?? type.symbol;
  if (!symbol || !/^[A-Z]/.test(symbol.name)) return;
  const own = symbol.declarations?.some((d) => d.getSourceFile().fileName.includes("/packages/commerce/src/"));
  if (!own || (!type.aliasSymbol && !(symbol.flags & ts.SymbolFlags.Interface))) return;
  const args = type.aliasSymbol ? type.aliasTypeArguments : checker.getTypeArguments(type);
  const names = (args ?? [])
    .filter((a) => a !== type && !(a.flags & F.TypeParameter))
    .map((a) => nameOf(a) ?? checker.typeToString(a).replace(/\W+/g, ""));
  return names.length ? `${names.join("")}${symbol.name}` : symbol.name;
}
function schema(type, top = false) {
  const name = !top && nameOf(type);
  if (name) {
    if (!(name in schemas)) {
      schemas[name] = {}; // First a place, because types can contain themselves.
      const text = comment(type.aliasSymbol ?? type.symbol);
      schemas[name] = { ...(text && { description: text }), ...schema(type, true) };
    }
    return { $ref: `#/components/schemas/${name}` };
  }
  if (type.flags & (F.Any | F.Unknown)) return {};
  if (type.flags & F.Null) return { type: "null" };
  if (type.flags & F.BooleanLiteral) return { const: type.intrinsicName === "true" };
  if (type.flags & F.Boolean) return { type: "boolean" };
  if (type.flags & (F.StringLiteral | F.NumberLiteral)) return { const: type.value };
  if (type.flags & F.Number) return { type: "number" };
  if (type.flags & (F.String | F.TemplateLiteral)) return { type: "string" };
  if (type.isUnion()) {
    const parts = type.types.filter((t) => !(t.flags & (F.Undefined | F.Void)));
    const literals = parts.filter((t) => t.flags & (F.StringLiteral | F.NumberLiteral)).map((t) => t.value);
    const booleans = parts.filter((t) => t.flags & F.BooleanLiteral);
    const rest = parts.filter((t) => !(t.flags & (F.StringLiteral | F.NumberLiteral | F.BooleanLiteral)));
    const any = [
      ...(literals.length ? [{ enum: literals }] : []),
      ...(booleans.length === 2 ? [{ type: "boolean" }] : booleans.map((t) => schema(t))),
      ...rest.map((t) => schema(t)),
    ];
    return any.length === 1 ? any[0] : { anyOf: any };
  }
  if (checker.isArrayType(type)) return { type: "array", items: schema(checker.getTypeArguments(type)[0]) };
  if (checker.isTupleType(type)) return { type: "array" };
  if (type.symbol?.name === "Blob") return { type: "string", format: "binary" };
  const properties = {};
  const required = [];
  for (const p of checker.getPropertiesOfType(type)) {
    const t = checker.getTypeOfSymbolAtLocation(p, program.getSourceFile(files[0]));
    if (t.flags & F.Never || t.getCallSignatures().length) continue;
    const text = comment(p);
    const s = schema(t);
    properties[p.name] = text ? { ...s, description: text } : s;
    const mayBeMissing = p.flags & ts.SymbolFlags.Optional || (t.isUnion() && t.types.some((x) => x.flags & F.Undefined));
    if (!mayBeMissing) required.push(p.name);
  }
  const index = checker.getIndexInfosOfType(type)[0];
  return {
    type: "object",
    ...(Object.keys(properties).length && { properties }),
    ...(required.length && { required }),
    ...(index && { additionalProperties: schema(index.type) }),
  };
}
const withoutUndefined = (type) => (type.isUnion() ? checker.getNonNullableType(type) : type);

/** Text of a path, where everything that is only known while running becomes {}. */
function pathOf(node, constants) {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isIdentifier(node)) return constants.get(node.text);
  if (!ts.isTemplateExpression(node)) return;
  return (
    node.head.text +
    node.templateSpans.map((s) => ((ts.isIdentifier(s.expression) && constants.get(s.expression.text)) || "{}") + s.literal.text).join("")
  );
}
const calls = new Map();
for (const file of files) {
  const source = program.getSourceFile(file);
  const constants = new Map();
  const visit = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      node.initializer &&
      ts.isStringLiteralLike(node.initializer) &&
      node.initializer.text.startsWith("/v1")
    )
      constants.set(node.name.getText(), node.initializer.text);
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) record(node, node.expression.text);
    ts.forEachChild(node, visit);
  };
  const literal = (node) => {
    const t = node && checker.getTypeAtLocation(node);
    return t?.flags & F.StringLiteral ? t.value : undefined;
  };
  function record(node, called) {
    const [first, second, third] = node.arguments;
    let path = first && pathOf(first, constants);
    let method;
    let body;
    let query;
    if (called === "http" || called === "download") {
      const options = second && ts.isObjectLiteralExpression(second) ? second.properties : [];
      const get = (name) => options.find((p) => p.name?.getText() === name);
      const value = (p) => p && (ts.isShorthandPropertyAssignment(p) ? p.name : p.initializer);
      method = (ts.isStringLiteralLike(value(get("method")) ?? node) && value(get("method")).text) || "GET";
      body = value(get("body"));
      query = value(get("query"));
      if (get("raw")) body = "binary";
    } else if (["post", "patch", "put"].includes(called)) [method, body] = [called, second];
    else if (called === "remove") method = "DELETE";
    else if (called === "cartCall") {
      path = `/v1/carts/{}${path}`;
      [method, body] = [literal(second) ?? "GET", third];
    } else return;
    if (!path?.startsWith("/v1/") || path.includes("{}{}")) return; // The second is the inside of cartCall().
    const key = `${method.toLowerCase()} ${path.split("?")[0]}`;
    const returned = checker.getTypeAtLocation(node);
    const answer = checker.getTypeArguments(returned)[0] ?? checker.getAwaitedType(returned);
    const found = calls.get(key);
    const entry = {
      answer,
      body: body === "binary" ? body : body && withoutUndefined(checker.getTypeAtLocation(body)),
      query: query && checker.getTypeAtLocation(query),
    };
    // Two calls of the same route, like the add by product and by variant: the one that knows its answer wins.
    if (!found || found.answer.flags & F.Unknown) calls.set(key, entry);
  }
  visit(source);
}
{
  const source = program.getSourceFile(REST);
  const rest = source.statements.find((n) => ts.isInterfaceDeclaration(n) && n.name.text === "Rest");
  for (const route of checker.getPropertiesOfType(checker.getTypeAtLocation(rest))) {
    const type = checker.getTypeOfSymbolAtLocation(route, source);
    const part = (name) => {
      const p = type.getProperty(name);
      return p && checker.getTypeOfSymbolAtLocation(p, source);
    };
    const [method, path] = route.name.split(" ");
    const body = part("body");
    calls.set(`${method.toLowerCase()} ${plain(path)}`, {
      answer: part("answer"),
      body: body?.symbol?.name === "Blob" ? "binary" : body,
      query: part("query"),
    });
  }
}

// ---- Put together ----
const HEADERS = {
  customer: ["x-customer-token", "Session of a signed-in customer"],
  cart: ["x-cart-token", "Secret of a guest cart"],
  checkout: ["x-checkout-token", "Secret of the checkout"],
  order: ["x-order-token", "Opens one order without an account"],
};
const headersFor = (path) => [
  ...(/^\/v1\/(customers|orders\/mine|auth\/(logout|verify-email\/resend))|\/review$/.test(path) ? ["customer"] : []),
  ...(/^\/v1\/carts\/(:id|merge)/.test(path) || path === "/v1/checkouts" ? ["cart", "customer"] : []),
  ...(path.startsWith("/v1/checkouts/:id") ? ["checkout"] : []),
  ...(path.startsWith("/v1/orders/track") ? ["order"] : []),
];
const paths = {};
const untyped = [];
for (const [key, { method, path }] of [...routes].sort(([, a], [, b]) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
  const call = calls.get(`${method} ${plain(path)}`);
  const doc = sentences.get(key);
  const area = path.startsWith("/v1/admin")
    ? "admin"
    : path.startsWith("/v1/platform")
      ? "platform"
      : path.startsWith("/v1/")
        ? "shop"
        : "server";
  if (!call) untyped.push(key);
  const params = [
    ...[...path.matchAll(/:(\w+)/g)].map(([, name]) => ({ name, in: "path", required: true, schema: { type: "string" } })),
    ...headersFor(path).map((h) => ({
      name: HEADERS[h][0],
      in: "header",
      required: false,
      description: HEADERS[h][1],
      schema: { type: "string" },
    })),
    ...(/idempotency-key/.test(doc?.text ?? "") || path === "/v1/checkouts"
      ? [
          {
            name: "idempotency-key",
            in: "header",
            required: path !== "/v1/checkouts",
            description: "The same key has an effect only once",
            schema: { type: "string" },
          },
        ]
      : []),
    ...(call?.query
      ? checker.getPropertiesOfType(withoutUndefined(call.query)).map((p) => {
          const text = comment(p);
          return {
            name: p.name,
            in: "query",
            required: false,
            ...(text && { description: text }),
            schema: schema(withoutUndefined(checker.getTypeOfSymbolAtLocation(p, program.getSourceFile(files[0])))),
          };
        })
      : []),
  ];
  const body =
    call?.body === "binary"
      ? { "application/octet-stream": { schema: { type: "string", format: "binary" } } }
      : call?.body && !(call.body.flags & F.Undefined)
        ? { "application/json": { schema: schema(call.body) } }
        : undefined;
  const answer = call?.answer && schema(call.answer);
  const isText = answer?.type === "string";
  paths[path.replace(/:(\w+)/g, "{$1}")] = {
    ...paths[path.replace(/:(\w+)/g, "{$1}")],
    [method]: {
      operationId: `${method}${path.replace(/^\/v1/, "").replace(/[^a-zA-Z0-9]+(\w)/g, (_, c) => c.toUpperCase())}`,
      tags: [area],
      summary: (doc?.text ?? "").replaceAll("`", ""),
      ...(doc?.permissions && doc.permissions !== "none" && { "x-permission": doc.permissions.replaceAll("`", "") }),
      security:
        area === "admin"
          ? path === "/v1/admin/login"
            ? []
            : [{ secretKey: [] }, { staffSession: [] }]
          : area === "platform"
            ? [{ platformToken: [] }]
            : area === "shop" && path !== "/v1/downloads/:token"
              ? [{ publicKey: [] }]
              : [],
      ...(params.length && { parameters: params }),
      ...(body && { requestBody: { required: true, content: body } }),
      responses: {
        200: {
          description: "OK",
          ...(answer && {
            content: { [isText ? (answer.format ? "application/octet-stream" : "text/html") : "application/json"]: { schema: answer } },
          }),
        },
        ...(area !== "server" && { default: { $ref: "#/components/responses/Error" } }),
      },
    },
  };
}
const { version } = JSON.parse(await read("packages/server/package.json"));
const errors = [...(await read("packages/server/src/errors.ts")).matchAll(/^ {2}([A-Z_]+): \d/gm)].map((m) => m[1]);
const apiKey = (name, description) => ({ type: "apiKey", in: "header", name, description });
const document = {
  openapi: "3.1.0",
  info: {
    title: "XEVNOX Commerce",
    version,
    license: { name: "MIT", identifier: "MIT" },
    description:
      "Headless commerce backend. Amounts are integers in minor units (cents, paisa). The shop's routes take a public key, those under /v1/admin a secret key that must stay on a server. In TypeScript use the SDK @xevnox/commerce instead of calling these routes yourself: it keeps the cart, the session and the checkout for you.",
  },
  servers: [{ url: "http://localhost:4000", description: "Development server" }],
  paths,
  components: {
    securitySchemes: {
      publicKey: apiKey("x-api-key", "Public key, pk_... May be in a browser"),
      secretKey: apiKey("x-api-key", "Secret key, sk_... Only on a server"),
      staffSession: apiKey("x-admin-token", "Session of a member of staff"),
      platformToken: { type: "http", scheme: "bearer", description: "PLATFORM_TOKEN of the server" },
    },
    responses: {
      Error: { description: "Anything but success", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
    },
    schemas: {
      Error: {
        type: "object",
        properties: {
          error: {
            type: "object",
            properties: { code: { enum: errors }, message: { type: "string", description: "For people" }, details: {} },
            required: ["code", "message"],
          },
        },
        required: ["error"],
      },
      ...Object.fromEntries(Object.entries(schemas).sort(([a], [b]) => (a < b ? -1 : 1))),
    },
  },
};
const text = `${JSON.stringify(document, null, 1)}\n`;
const orphans = [...calls.keys()].filter((k) => ![...routes.values()].some((r) => `${r.method} ${plain(r.path)}` === k));
if (orphans.length) {
  console.error(`The SDK calls routes that the server does not have: ${orphans.join(", ")}`);
  process.exit(1);
}
if (process.argv.includes("--check")) {
  if (text !== (await read(TARGET).catch(() => ""))) {
    console.error(`${TARGET} is not up to date. Run: node scripts/openapi.mjs`);
    process.exit(1);
  }
} else await writeFile(root + TARGET, text);
console.log(
  `${routes.size} routes, ${routes.size - untyped.length} with types of the SDK, ${Object.keys(schemas).length} types, ${(text.length / 1024).toFixed(0)} KB`,
);
if (untyped.length) {
  console.error(`Nothing is known about ${untyped.join(", ")}. Add them to scripts/openapi-rest.ts`);
  process.exit(1);
}
