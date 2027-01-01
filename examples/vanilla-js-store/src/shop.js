// The connection to the store and the few helpers every page uses. The whole storefront is @xevnox/commerce and the DOM, no framework.
import { createCommerce, formatMoney } from "@xevnox/commerce";

export const commerce = createCommerce({
  apiUrl: import.meta.env.VITE_COMMERCE_API_URL,
  publicKey: import.meta.env.VITE_COMMERCE_PUBLIC_KEY,
});
/** Filled before the first page is shown. */
export const store = { currency: "pkr", paymentMethods: [], returnWindowDays: 0 };
export const money = (v) => formatMoney(v, store.currency);
export const day = (v) => new Date(v).toLocaleDateString("en-GB", { dateStyle: "long" });
export const router = { render: async () => {} };
const notice = document.querySelector("#notice");
export const say = (text) => {
  notice.textContent = text;
};

/** Builds elements with text, never HTML strings, so product data cannot inject markup. */
export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined) continue;
    if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...children.flat(5).filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}
export const field = (label, name, props = {}) => h("label", {}, label, h("input", { name, required: true, ...props }));
export const choice = (label, name, options, value) =>
  h(
    "label",
    {},
    label,
    h(
      "select",
      { name },
      options.map(([v, text]) => h("option", { value: v, selected: v === value }, text)),
    ),
  );
export const button = (text, onclick, className = "") => h("button", { type: "button", onclick: guard(onclick), className }, text);
/** A form that hands its values to `run`, without the empty ones. */
export const form = (run, props, ...children) =>
  h(
    "form",
    {
      ...props,
      onsubmit: guard((e) =>
        run(Object.fromEntries([...new FormData(e.target)].map(([k, v]) => [k, String(v).trim()]).filter(([, v]) => v)), e.target),
      ),
    },
    ...children,
  );
/** Shows SDK errors to the customer and stops double clicks. */
export function guard(run) {
  return async (event) => {
    event?.preventDefault();
    const control = event?.submitter ?? event?.currentTarget;
    if (control) control.disabled = true;
    say("");
    try {
      await run(event);
    } catch (error) {
      say(error.message);
    }
    if (control) control.disabled = false;
  };
}
/** A line of a receipt: text on the left, an amount on the right. */
export const line = (text, amount, className = "") =>
  h("li", { className }, h("span", {}, text), h("span", { className: "amount" }, typeof amount === "number" ? money(amount) : amount));
export function showCount(cart) {
  const n = cart.items.reduce((sum, i) => sum + i.quantity, 0);
  document.querySelector("#count").textContent = n ? `(${n})` : "";
  return cart;
}
/** Things without a photograph get a voucher drawn in CSS. */
export const picture = (src, title, label) =>
  src
    ? h("img", { src, alt: title, width: 800, height: 800, loading: "lazy" })
    : h("span", { className: "voucher", "aria-hidden": "true" }, h("b", {}, label), "Nukkar");

export const COUNTRIES = [
  ["PK", "Pakistan"],
  ["GB", "United Kingdom"],
  ["US", "United States"],
];
export const addressFields = (a = {}) => [
  field("Name", "name", { autocomplete: "name", value: a.name ?? "" }),
  field("Street and house", "line1", { autocomplete: "address-line1", value: a.line1 ?? "" }),
  field("City", "city", { autocomplete: "address-level2", value: a.city ?? "" }),
  field("Postal code (optional)", "postalCode", { autocomplete: "postal-code", required: false, value: a.postalCode ?? "" }),
  field("Phone (optional)", "phone", { type: "tel", autocomplete: "tel", required: false, value: a.phone ?? "" }),
  choice("Country", "country", COUNTRIES, a.country ?? "PK"),
];
