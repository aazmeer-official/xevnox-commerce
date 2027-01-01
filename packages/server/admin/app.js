// The frame of the dashboard: sign-in, navigation and which page is shown.
import { catalogPages } from "./catalog.js";
import { moneyPages } from "./money.js";
import { home, sales } from "./sales.js";
import { systemPages } from "./system.js";
import { $, api, button, can, el, form, loadMe, me, router, say, session, setToken, view } from "./ui.js";

const pages = { ...sales, ...moneyPages, ...catalogPages, ...systemPages };
const GROUPS = [
  ["Sell", ["overview", "orders", "returns", "customers"]],
  ["Money", ["payments", "refunds", "transfers", "reconciliation", "gift-cards", "reports"]],
  ["Catalogue", ["products", "categories", "collections", "stock", "discounts", "reviews"]],
  ["Store", ["settings", "staff", "plugins", "webhooks", "keys", "emails", "audit"]],
];
/** Until two-step sign-in is set up, the server refuses everything else, so nothing else is offered. */
const mustSetUp = () => me.mfa.required && !me.mfa.enabled;
const allowed = (name) => (mustSetUp() ? name === "account" : !pages[name].permission || can(pages[name].permission));
const menu = $("menu");
function openMenu(open) {
  menu.setAttribute("aria-expanded", String(open));
  $("nav").classList.toggle("open", open);
}
menu.addEventListener("click", () => openMenu(menu.getAttribute("aria-expanded") !== "true"));

function frame(current) {
  $("bar").hidden = !me;
  document.body.classList.toggle("signed-in", !!me);
  if (!me) return;
  $("store").textContent = me.store.name;
  const item = (name) => el("li", {}, el("a", { href: `#${name}`, "aria-current": name === current && "page" }, pages[name].title));
  $("nav").replaceChildren(
    ...GROUPS.map(([title, names]) => [title, names.filter(allowed)])
      .filter(([, names]) => names.length)
      .map(([title, names]) => el("section", {}, el("h2", {}, title), el("ul", {}, names.map(item)))),
    el("section", {}, el("h2", {}, me.email), el("ul", {}, item("account"))),
  );
}
let visit = 0;
async function route() {
  if (!me) return;
  const [path, query = ""] = location.hash.slice(1).split("?");
  const [name, id] = path.split("/");
  const page = pages[name];
  if (!page || !allowed(name)) {
    location.hash = mustSetUp() ? "account" : home();
    return;
  }
  const mine = ++visit;
  frame(name);
  // What is on the screen still belongs to the page before. Nobody should type into it or press its buttons while the next one loads.
  view.inert = true;
  let content;
  try {
    content = await page.render(id, new URLSearchParams(query));
  } catch (e) {
    if (mine === visit || !me) say(e.message); // Without "me" the session has ended, and the sign-in form is already there.
    content = [button("Try again", route)];
  }
  // Somebody who clicks quickly must not see an earlier, slower page appear afterwards.
  if (mine !== visit) return;
  view.inert = false;
  document.title = `${page.title}, ${me.store.name}`;
  view.replaceChildren(el("h1", {}, page.title), ...content.flat(9).filter((c) => c !== null && c !== undefined && c !== false));
}
function forgotten() {
  view.replaceChildren(
    el("h1", {}, "Forgotten password"),
    form(
      [["email", "Email", { type: "email" }]],
      "Send link",
      (f) => api("/password-reset", "POST", f),
      "If there is a login with this email, a link is on its way. It is valid for one hour.",
    ),
    button("Back", start),
  );
}
/** Opened from the email. The link works once, so it is taken out of the address afterwards. */
function choosePassword(token) {
  view.replaceChildren(
    el("h1", {}, "Choose a new password"),
    form([["password", "New password", { type: "password", hint: "At least 12 characters" }]], "Save password", async ({ password }) => {
      await api("/password-reset/confirm", "POST", { token, password });
      history.replaceState(null, "", "/admin");
      await start();
      say("Your password is changed. Please sign in.", true);
      return false;
    }),
  );
}
async function start() {
  visit++; // Whatever is still loading belongs to the session before.
  view.inert = false;
  await loadMe();
  frame();
  if (me) return route();
  document.title = "Sign in";
  const [, link] = /^#reset\/([\w-]+)$/.exec(location.hash) ?? [];
  if (link) return choosePassword(link);
  const enter = async (f) => {
    setToken((await api("/login", "POST", f)).token);
    await start();
  };
  const first = form(
    [
      ["email", "Email", { type: "email" }],
      ["password", "Password", { type: "password", autocomplete: "current-password" }],
    ],
    "Sign in",
    async (f) => {
      try {
        await enter(f);
      } catch (e) {
        if (e.code !== "MFA_REQUIRED") throw e;
        const second = form(
          [["code", "Code from your app, or a recovery code", { autocomplete: "one-time-code" }]],
          "Continue",
          ({ code }) => enter({ ...f, code }),
        );
        view.replaceChildren(el("h1", {}, "Second step"), second, button("Back", start));
        second.querySelector("input").focus();
      }
    },
  );
  view.replaceChildren(el("h1", {}, "Sign in"), first, button("Forgotten password", forgotten));
}
router.route = route;
session.expired = start;
addEventListener("hashchange", () => {
  say("");
  openMenu(false);
  scrollTo(0, 0);
  void route();
});
void start();
