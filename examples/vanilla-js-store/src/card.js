// The "pure" entry contacts Stripe only when a card form is shown. The normal one does it on every page.
import { loadStripe } from "@stripe/stripe-js/pure";
import { form, h, money, router } from "./shop.js";

const key = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY;

/** Stripe's own form. Card numbers go straight to Stripe and never touch this shop or its server. */
export async function card(checkout, clientSecret) {
  if (!key) return [h("h1", {}, "Pay by card"), h("p", { role: "alert" }, "Set VITE_STRIPE_PUBLISHABLE_KEY to show the card form.")];
  const stripe = await loadStripe(key);
  const elements = stripe.elements({ clientSecret });
  const box = h("div");
  // Stripe can only fill a box that is already on the page.
  setTimeout(() => box.isConnected && elements.create("payment").mount(box));
  const pay = async () => {
    const { error } = await stripe.confirmPayment({
      elements,
      // Some banks ask the customer on a page of their own. They come back to /thanks, which main.js leads to this page.
      confirmParams: { return_url: `${location.origin}/thanks` },
      redirect: "if_required",
    });
    if (error) throw new Error(error.message ?? "The payment did not work");
    // Stripe has accepted the payment. Whether it is paid is still for the server to find out, and the page asks it.
    await router.render();
  };
  return [
    h("h1", {}, `Pay ${money(checkout.amountDue)} by card`),
    form(pay, { className: "tall" }, box, h("button", {}, `Pay ${money(checkout.amountDue)}`)),
  ];
}
