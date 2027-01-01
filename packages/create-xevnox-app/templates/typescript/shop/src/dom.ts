import { CommerceError } from "@xevnox/commerce";

type Child = Node | string | number | null | undefined | false | Child[];
/** Creates an element. Text is always inserted as text, so nothing that comes from the server can become markup. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, unknown> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === false || value === null) continue;
    if (name.startsWith("on")) node.addEventListener(name.slice(2), value as EventListener);
    else node.setAttribute(name, value === true ? "" : String(value));
  }
  for (const child of (children as unknown[]).flat(9) as Child[])
    if (child !== null && child !== undefined && child !== false) node.append(child instanceof Node ? child : String(child));
  return node;
}
export const go = (href: string) => {
  history.pushState(null, "", href);
  dispatchEvent(new PopStateEvent("popstate"));
  scrollTo(0, 0);
};
export const link = (href: string, ...children: Child[]) =>
  h(
    "a",
    {
      href,
      "aria-current": href === location.pathname + location.search && "page",
      onclick: (e: MouseEvent) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
        e.preventDefault();
        go(href);
      },
    },
    ...children,
  );
/** A form whose button cannot be pressed twice. What goes wrong is shown below the button. */
export function form(label: string, fields: Child, submit: (values: Record<string, string>) => Promise<unknown>, attributes = {}) {
  const button = h("button", { type: "submit" }, label);
  const problem = h("p", { role: "alert" });
  return h(
    "form",
    {
      ...attributes,
      onsubmit: async (e: SubmitEvent) => {
        e.preventDefault();
        button.disabled = true;
        problem.textContent = "";
        const values = [...new FormData(e.target as HTMLFormElement)].map(([k, v]) => [k, String(v).trim()] as const);
        try {
          await submit(Object.fromEntries(values.filter(([, v]) => v)));
        } catch (error) {
          problem.textContent = error instanceof CommerceError ? error.message : "Something went wrong. Please try again.";
          if (!(error instanceof CommerceError)) console.error(error);
        }
        button.disabled = false;
      },
    },
    fields,
    button,
    problem,
  );
}
export const field = (label: string, name: string, attributes: Record<string, unknown> = {}) =>
  h("label", {}, label, h("input", { name, required: true, ...attributes }));
/** One line per entry: what it is, and how much. The last can be the total. */
export const sums = (rows: [Child, string][], total?: [string, string]) =>
  h(
    "table",
    {},
    h(
      "tbody",
      {},
      rows.map(([name, amount]) => h("tr", {}, h("th", { scope: "row" }, name), h("td", {}, amount))),
      total && h("tr", { class: "total" }, h("th", { scope: "row" }, total[0]), h("td", {}, total[1])),
    ),
  );
