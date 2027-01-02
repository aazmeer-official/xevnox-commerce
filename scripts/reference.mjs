// Writes docs/reference from the source of the SDK: every method, hook and type, with the comment that stands above it. So the reference and
// what an editor shows are the same words. A method without a comment is an error. Usage: node scripts/reference.mjs [--check]

import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import ts from "typescript";
import { root, shell } from "./files.mjs";

const file = (name) => `${root}packages/${name}`;
const SOURCES = {
  sdk: file("commerce/src/index.ts"),
  admin: file("commerce/src/admin.ts"),
  webhooks: file("commerce/src/webhooks.ts"),
  types: file("commerce/src/types.ts"),
  hooks: file("commerce-react/src/hooks.ts"),
  provider: file("commerce-react/src/provider.tsx"),
  query: file("commerce-react/src/query.ts"),
};
const program = ts.createProgram(Object.values(SOURCES), {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  lib: ["lib.es2023.d.ts", "lib.dom.d.ts"],
  jsx: ts.JsxEmit.ReactJSX,
  strict: true,
  skipLibCheck: true,
});
const checker = program.getTypeChecker();
const source = (name) => program.getSourceFile(SOURCES[name]);
const missing = [];
const oneLine = (text) =>
  text
    .replace(/import\("[^"]+"\)\./g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ")
    .replace(/,? ([)}\]])/g, (_, end) => (end === ")" ? ")" : ` ${end}`))
    .replace(/\( /g, "(")
    .trim();
/** The comment above a node, as Markdown. */
function comment(node) {
  const doc = node.jsDoc?.at(-1);
  const text = doc ? ts.getTextOfJSDocComment(doc.comment) : undefined;
  return text
    ?.replace(/\s*\n\s*/g, " ")
    .replace(/<(?=\w)/g, "&lt;")
    .trim();
}

// ---- Types ----
const types = new Map();
for (const name of ["types", "admin", "webhooks", "query", "provider"])
  for (const s of source(name).statements)
    if ((ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s)) && s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword))
      if (!/^(Admin|Commerce|Platform)$/.test(s.name.text)) types.set(s.name.text, { from: name, doc: comment(s), text: s.getText() });
/** Links to every type of ours that a signature names. */
const linked = (signature) =>
  [...new Set(signature.match(/\b[A-Z]\w+\b/g) ?? [])]
    .filter((t) => types.has(t))
    .map((t) => `[${t}](types.md#${t.toLowerCase()})`)
    .join(", ");

// ---- Methods of the object that createCommerce and createAdmin return ----
function methods(from, creator) {
  const create = source(from).statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === creator);
  const returned = create.body.statements.findLast(ts.isReturnStatement).expression;
  const groups = new Map();
  const visit = (object, path) => {
    for (const p of object.properties) {
      const name = p.name.getText();
      let value = ts.isPropertyAssignment(p) ? p.initializer : p;
      if (value && ts.isObjectLiteralExpression(value)) {
        visit(value, [...path, name]);
        continue;
      }
      const type = checker.getTypeAtLocation(value);
      const signature = type.getCallSignatures()[0];
      if (!signature) continue;
      // An object of functions may name one that is written further up.
      const declared = signature.getDeclaration();
      value = declared ?? value;
      const parameters = value.parameters.map((x) => oneLine(x.getText())).join(", ");
      const result = checker.typeToString(signature.getReturnType(), value, ts.TypeFormatFlags.NoTruncation);
      const full = [...path, name].join(".");
      const doc = comment(p) ?? comment(value);
      if (!doc) missing.push(`${creator}: ${full}`);
      const group = path[0] ?? "Everything else";
      groups.set(group, [...(groups.get(group) ?? []), { full, doc, signature: `${full}(${parameters}): ${oneLine(result)}` }]);
    }
  };
  visit(returned, []);
  return groups;
}
/** All signatures at once through the formatter of this repository, so that long ones get lines. A name with dots is none, so it waits aside. */
function pretty(entries) {
  const code = entries.map((e, i) => `declare function f${i}${e.signature.slice(e.full.length)};`).join("\n");
  const made = execFileSync("npx", ["biome", "format", "--stdin-file-path=reference.d.ts"], {
    input: code,
    encoding: "utf8",
    cwd: root,
    shell,
  });
  const parts = made.split(/^declare function f\d+/m).slice(1);
  entries.forEach((e, i) => {
    e.signature = e.full + parts[i].trim().replace(/;$/, "");
  });
}
const block = (code) => `\`\`\`typescript\n${code}\n\`\`\``;
const entry = ({ full, doc, signature }) => {
  const see = linked(signature);
  return `### ${full}\n\n${doc}\n\n${block(signature)}\n${see ? `\nTypes: ${see}\n` : ""}`;
};
const GENERATED = "<!-- Made by scripts/reference.mjs from the comments in the source. Change them there. -->\n";
function page(title, intro, groups) {
  pretty([...groups.values()].flat());
  return `${GENERATED}# ${title}\n\n${intro}\n\n${[...groups].map(([name, list]) => `## ${name}\n\n${list.map(entry).join("\n")}`).join("\n")}`;
}

// ---- Hooks ----
const hooks = [];
for (const from of ["provider", "hooks"])
  for (const s of source(from).statements) {
    const exported = s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    const d = ts.isVariableStatement(s) ? s.declarationList.declarations[0] : s;
    const name = d.name?.getText();
    if (!exported || !name || !/^(use|CommerceProvider$)/.test(name) || name === "useContextValue") continue;
    const signature = checker.getTypeAtLocation(d).getCallSignatures()[0];
    const fn = signature.getDeclaration();
    const doc = comment(s);
    if (!doc) missing.push(`React: ${name}`);
    const result = checker.typeToString(signature.getReturnType(), fn, ts.TypeFormatFlags.NoTruncation);
    hooks.push({
      full: name,
      doc,
      signature: `${name}(${fn.parameters.map((x) => oneLine(x.getText())).join(", ")}): ${oneLine(result)}`,
    });
  }

pretty(hooks);
const group = (title, names) =>
  `## ${title}\n\n${[...types]
    .filter(([, t]) => names.includes(t.from))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, t]) => `### ${name}\n\n${t.doc ? `${t.doc}\n\n` : ""}${block(t.text.replace(/^export /, ""))}\n`)
    .join("\n")}`;
const out = {
  "sdk.md": page(
    "SDK for shops",
    "Every method of `createCommerce()` from `@xevnox/commerce`. How to use them together is in the [guides](../README.md). All of them fail with a [CommerceError](../storefront/errors.md), and amounts are whole numbers in the smallest unit of the currency.",
    methods("sdk", "createCommerce"),
  ),
  "admin.md": page(
    "SDK for your own servers",
    "Every method of `createAdmin()` from `@xevnox/commerce/admin`. It needs a secret key, so it never belongs in a browser. Start with the [guide](../admin/sdk.md). Which permission each call needs is in the [HTTP API](../../API_DOCUMENTATION.md). `Paging` is `{ limit?: number; offset?: number }`.",
    methods("admin", "createAdmin"),
  ),
  "react.md": `${GENERATED}# React hooks\n\nEverything in \`@xevnox/commerce-react\`, which \`@xevnox/commerce-next\` offers as well. The [React guide](../integrations/react.md) explains how they work together.\n\n${hooks.map((h) => entry(h).replace("### ", "## ")).join("\n")}`,
  "types.md": `${GENERATED}# Types\n\nAll of them can be imported, for example \`import type { Cart } from "@xevnox/commerce"\`.\n\n${[
    group("Shop", ["types"]),
    group("Your own servers", ["admin"]),
    group("Webhooks", ["webhooks"]),
    group("React", ["query", "provider"]),
  ].join("\n")}`,
};
if (missing.length) {
  console.error(`No comment above:\n${missing.join("\n")}`);
  process.exit(1);
}
await mkdir(`${root}docs/reference`, { recursive: true });
for (const [name, text] of Object.entries(out)) {
  const path = `${root}docs/reference/${name}`;
  if (process.argv.includes("--check")) {
    if (text !== (await readFile(path, "utf8").catch(() => ""))) {
      console.error(`docs/reference/${name} is not up to date. Run: node scripts/reference.mjs`);
      process.exit(1);
    }
  } else await writeFile(path, text);
}
console.log("docs/reference: the SDK, the admin SDK, the hooks and the types");
