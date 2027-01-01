import "@fontsource-variable/besley/wght.css";
import "@fontsource-variable/public-sans/wght.css";
import "./style.css";
import { order, orders, resetPassword, track, verifyEmail } from "./account.js";
import { counter, thanks } from "./counter.js";
import { basket, item, shelves, vouchers } from "./shelves.js";
import { commerce, h, router, say, showCount, store } from "./shop.js";

// Emails and card payments lead to ordinary addresses such as /track?token=... This store routes by hash, so they are moved there.
// A hash is never sent to a server, which also keeps the token out of logs and Referer headers.
const fromEmail = location.pathname.match(/\/(track|verify-email|reset-password|thanks)$/);
if (fromEmail) history.replaceState(null, "", `/#/${fromEmail[1]}${location.search}`);

const view = document.querySelector("#view");
const routes = {
  "": shelves,
  item,
  basket,
  pay: counter,
  thanks,
  vouchers,
  orders,
  order,
  track,
  "verify-email": verifyEmail,
  "reset-password": resetPassword,
};
let latest = 0;
router.render = async () => {
  const turn = ++latest;
  const [path, query = ""] = location.hash.replace(/^#\/?/, "").split("?");
  const [name, id] = path.split("/");
  let content;
  try {
    content = await (routes[name] ?? shelves)(new URLSearchParams(query), id && decodeURIComponent(id));
  } catch (error) {
    const missing = { PRODUCT_NOT_FOUND: "We do not stock that", ORDER_NOT_FOUND: "We cannot find this order" }[error.code];
    content = [
      h("h1", {}, missing ?? "The shop is not answering"),
      h("p", {}, missing ? "" : error.message, " ", h("a", { href: "#/" }, "Back to the shelves")),
    ];
  }
  if (turn !== latest) return; // The visitor has already moved on.
  view.replaceChildren(...content.flat(5).filter(Boolean));
};
addEventListener("hashchange", () => {
  say("");
  scrollTo(0, 0);
  void router.render().then(() => view.focus({ preventScroll: true }));
});
commerce.store
  .get()
  .then(
    (s) => Object.assign(store, s),
    () => {},
  )
  .finally(router.render);
commerce.cart.get().then(showCount, () => {});
