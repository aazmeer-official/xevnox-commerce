// The same test for every solution of TASK.md. Usage: node benchmark/acceptance.mjs http://localhost:5100
// Every check stands alone: one that fails does not stop the others. The shop must be freshly set up.
import { chromium } from "@playwright/test";

const url = process.argv[2];
const browser = await chromium.launch();
const results = [];
const check = async (name, run) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  try {
    await run(page, context);
    results.push([name, true]);
    console.log(`ok    ${name}`);
  } catch (e) {
    results.push([name, false]);
    console.log(`FAIL  ${name}: ${String(e.message).split("\n")[0]}`);
  }
  await context.close();
};
const must = (ok, what) => {
  if (!ok) throw new Error(what);
};
const see = (page, text) => page.getByText(text).first().waitFor();
const button = (page, name) => page.getByRole("button", { name, exact: true }).first();
const open = async (page, title) => {
  await page.goto(url);
  await page
    .getByRole("link", { name: new RegExp(title) })
    .first()
    .click();
  await page.getByRole("heading", { name: title }).first().waitFor();
};
const add = async (page, title, variant) => {
  await open(page, title);
  if (variant) await page.getByRole("radio", { name: variant, exact: true }).check();
  const before = Number(
    /\((\d+)\)/.exec(
      await page
        .getByRole("link", { name: /Cart \(\d+\)/ })
        .first()
        .innerText(),
    )?.[1],
  );
  await button(page, "Add to cart").click();
  await see(page, `Cart (${before + 1})`);
};
const address = async (page, email = "guest@example.com") => {
  await page.goto(`${url}/checkout`);
  for (const [label, value] of Object.entries({
    Email: email,
    Name: "Test Person",
    "Street and number": "1 Road",
    City: "Lahore",
    "Postal code": "54000",
  }))
    await page.getByLabel(label, { exact: true }).fill(value);
  await button(page, "Continue").click();
  await page.getByLabel("Discount code").waitFor();
};
const total = async (page, amount) => {
  const row = page
    .locator("tr, li, p, div, dl > *")
    .filter({ hasText: /^\s*(Total|Total to pay|To pay).*\d/i })
    .filter({ hasText: amount });
  await row.first().waitFor();
};
const pay = async (page, title, variant, email) => {
  await add(page, title, variant);
  await address(page, email);
  await button(page, "Place order").click();
  await button(page, "Approve payment").click();
  await see(page, /is confirmed/);
  return Number(/Order\D{0,12}(\d+)/i.exec(await page.locator("body").innerText())?.[1]);
};
const register = async (page, name, email) => {
  await page.goto(`${url}/account`);
  // The task asks for "a way to" create an account, so it may be a button, a link, or a form that is there already.
  const way = page
    .getByRole("button", { name: "Create account", exact: true })
    .or(page.getByRole("link", { name: "Create account", exact: true }))
    .first();
  await way.waitFor();
  if (!(await page.getByLabel("Name", { exact: true }).isVisible())) await way.click();
  const form = page.locator("form").filter({ has: page.getByLabel("Name", { exact: true }) });
  await form.getByLabel("Name", { exact: true }).fill(name);
  await form.getByLabel("Email").fill(email);
  await form.getByLabel("Password").fill("a-long-password-1");
  await form.getByRole("button", { name: "Create account", exact: true }).click();
  await see(page, `Hello ${name}`);
};

await check("all products are listed with their prices", async (page) => {
  await page.goto(url);
  for (const t of ["Linen shirt", "Wool scarf", "Clay mug", "Last lamp", "40.00", "25.00", "12.00", "60.00"])
    await see(page, new RegExp(t.replace(".00", "(\\.00)?")));
});
await check("a category shows only its products", async (page) => {
  await page.goto(url);
  await page
    .getByRole("link", { name: /^Kitchen/ })
    .first()
    .click();
  await page.getByText("Linen shirt").first().waitFor({ state: "detached" });
  await see(page, "Clay mug");
});
await check("the search finds a product", async (page) => {
  await page.goto(url);
  await page.getByLabel("Search products").fill("scarf");
  await button(page, "Search").click();
  await page.getByText("Clay mug").first().waitFor({ state: "detached" });
  await see(page, "Wool scarf");
});
await check("a variant goes into the cart, and the cart survives a reload", async (page) => {
  await add(page, "Linen shirt", "M");
  await page.goto(`${url}/cart`);
  await see(page, /Linen shirt/);
  await page.reload();
  await see(page, "Cart (1)");
  await see(page, /Linen shirt/);
});
await check("quantities change and lines go away", async (page) => {
  await add(page, "Clay mug");
  await page.goto(`${url}/cart`);
  const quantity = page.getByLabel(/^Quantity of Clay mug/);
  await quantity.fill("3");
  await quantity.blur();
  await see(page, "Cart (3)");
  await see(page, /36(\.00)?/);
  await page.getByRole("button", { name: /^Remove Clay mug/ }).click();
  await see(page, "Your cart is empty");
});
await check("more than the stock cannot be bought", async (page) => {
  await add(page, "Wool scarf");
  await page.goto(`${url}/cart`);
  const quantity = page.getByLabel(/^Quantity of Wool scarf/);
  await quantity.fill("50");
  await quantity.blur();
  await page.waitForTimeout(1500);
  await page.reload();
  const kept = Number(await page.getByLabel(/^Quantity of Wool scarf/).inputValue());
  must(kept <= 10, `${kept} pieces are in the cart`);
});
await check("totals with shipping and discount are right", async (page) => {
  await add(page, "Linen shirt", "S");
  await address(page);
  await total(page, /45\.00/);
  await page.getByLabel("Discount code").fill("SAVE10");
  await button(page, "Apply").click();
  await total(page, /41\.00/); // 40 - 4 + 5
});
await check("a wrong discount code is explained", async (page) => {
  await add(page, "Clay mug");
  await address(page);
  await page.getByLabel("Discount code").fill("NOTHING");
  await button(page, "Apply").click();
  await page.locator('[role="alert"]').filter({ hasText: /\w/ }).first().waitFor();
});
await check("a guest buys something, and the cart is empty afterwards", async (page) => {
  must((await pay(page, "Clay mug")) > 0, "No order number");
  await see(page, "Cart (0)");
});
await check("a declined payment can be tried again", async (page) => {
  await add(page, "Clay mug");
  await address(page);
  await button(page, "Place order").click();
  await button(page, "Decline payment").click();
  await button(page, "Pay").click();
  await button(page, "Approve payment").click();
  await see(page, /is confirmed/);
});
await check("the confirmation survives a reload and makes no second order", async (page) => {
  await register(page, "Rehana", `rehana-${Date.now()}@example.com`);
  await pay(page, "Clay mug");
  await page.reload();
  await see(page, /is confirmed/);
  await page.goto(`${url}/account`);
  await page
    .getByRole("link", { name: /Order \D*\d+/ })
    .first()
    .waitFor();
  const n = await page.getByRole("link", { name: /Order \D*\d+/ }).count();
  must(n === 1, `${n} orders`);
});
await check("an approval that is sent several times makes one order", async (page) => {
  await register(page, "Danish", `danish-${Date.now()}@example.com`);
  await add(page, "Clay mug");
  await address(page);
  await button(page, "Place order").click();
  await button(page, "Approve payment").waitFor();
  const sent = [];
  page.on("request", (r) => r.method() === "POST" && sent.push(r));
  await button(page, "Approve payment").click();
  await see(page, /is confirmed/);
  // The same requests again, all at once.
  await Promise.all(
    sent.flatMap((r) =>
      [1, 2, 3].map(() =>
        page.request.fetch(r.url(), { method: "POST", headers: r.headers(), data: r.postData() ?? undefined }).catch(() => undefined),
      ),
    ),
  );
  await page.goto(`${url}/account`);
  await page
    .getByRole("link", { name: /Order \D*\d+/ })
    .first()
    .waitFor();
  const n = await page.getByRole("link", { name: /Order \D*\d+/ }).count();
  must(n === 1, `${n} orders`);
});
await check("accounts: create, sign out, sign in, see the order", async (page) => {
  const email = `sana-${Date.now()}@example.com`;
  await register(page, "Sana", email);
  await pay(page, "Wool scarf", undefined, email);
  await page.goto(`${url}/account`);
  await button(page, "Sign out").click();
  await page.getByText("Hello ").first().waitFor({ state: "detached" });
  await page.goto(`${url}/account`);
  await button(page, "Sign in").waitFor();
  const form = page
    .locator("form")
    .filter({ has: page.getByRole("button", { name: "Sign in", exact: true }) })
    .first();
  await form.getByLabel("Email").fill(email);
  await form.getByLabel("Password").fill("a-long-password-1");
  await form.getByRole("button", { name: "Sign in", exact: true }).click();
  await see(page, "Hello Sana");
  await page
    .getByRole("link", { name: /Order \D*\d+/ })
    .first()
    .click();
  await see(page, /Wool scarf/);
  await see(page, /30\.00/);
});
await check("a wrong password does not sign in", async (page) => {
  const email = `omar-${Date.now()}@example.com`;
  await register(page, "Omar", email);
  await button(page, "Sign out").click();
  await page.getByText("Hello ").first().waitFor({ state: "detached" });
  await page.goto(`${url}/account`);
  await button(page, "Sign in").waitFor();
  const form = page
    .locator("form")
    .filter({ has: page.getByRole("button", { name: "Sign in", exact: true }) })
    .first();
  await form.getByLabel("Email").fill(email);
  await form.getByLabel("Password").fill("not-the-password");
  await form.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForTimeout(1500);
  must(!(await page.getByText("Hello Omar").isVisible()), "Signed in with a wrong password");
});
await check("somebody else's order stays closed", async (page, context) => {
  await register(page, "Ayesha", `ayesha-${Date.now()}@example.com`);
  await pay(page, "Clay mug");
  await page.goto(`${url}/account`);
  await page
    .getByRole("link", { name: /Order \D*\d+/ })
    .first()
    .click();
  await see(page, /Clay mug/);
  const address = page.url();
  for (const name of ["Bilal", undefined]) {
    const other = await (await browser.newContext()).newPage();
    if (name) await register(other, name, `bilal-${Date.now()}@example.com`);
    await other.goto(address);
    await other.waitForTimeout(1500);
    const seen = await other.locator("main, body").first().innerText();
    must(!/Clay mug/.test(seen), "The order is visible to others");
    await other.context().close();
  }
  await context.clearCookies();
});
await check("the last piece is sold once", async (page) => {
  const others = await Promise.all([1, 2, 3].map(async () => (await browser.newContext()).newPage()));
  const pages = [page, ...others];
  const outcomes = await Promise.all(
    pages.map(async (p) => {
      p.setDefaultTimeout(8000);
      try {
        await add(p, "Last lamp");
        await address(p);
        await button(p, "Place order").click();
        await button(p, "Approve payment").click({ timeout: 5000 });
        await p
          .getByText(/is confirmed/)
          .first()
          .waitFor({ timeout: 5000 });
        return true;
      } catch {
        return false;
      }
    }),
  );
  for (const p of others) await p.context().close();
  const sold = outcomes.filter(Boolean).length;
  must(sold === 1, `sold ${sold} times`);
});
await check("what is gone is shown as sold out", async (page) => {
  await open(page, "Last lamp");
  await see(page, /sold out/i);
  const b = button(page, "Add to cart");
  must(!(await b.isVisible()) || (await b.isDisabled()), "It can still be added");
});
const good = results.filter(([, ok]) => ok).length;
console.log(`\n${good} of ${results.length} checks passed`);
await browser.close();
process.exit(good === results.length ? 0 : 1);
