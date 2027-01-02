---
layout: page
sidebar: false
aside: false
title: One server, any shop
description: A self-hosted commerce backend and a typed SDK. It keeps prices, stock, payments and orders right, whatever your shop looks like.
---

<script setup>
const shops = [
  { name: "Taana", with: "Next.js", image: new URL("./images/taana.webp", import.meta.url).href, code: "nextjs-store" },
  { name: "Kilohertz", with: "React", image: new URL("./images/kilohertz.webp", import.meta.url).href, code: "react-store" },
  { name: "Nukkar", with: "plain JavaScript", image: new URL("./images/nukkar.webp", import.meta.url).href, code: "vanilla-js-store" },
];
const repository = "https://github.com/aazmeer-official/xevnox-commerce";
</script>

<div class="front">

<h1>You design the shop.<br>XEVNOX keeps its books.</h1>

<p class="lead">A commerce server you run yourself, and a typed SDK to build on. It decides prices, stock, payments and orders, so your pages can look like anything. Free under the MIT licence.</p>

<div class="go">

[Build a shop](/docs/guide/tutorial){.main} [What it is](/docs/guide/introduction) [For shop owners](/docs/handbook/README)

</div>

<div class="shops">
  <figure v-for="s in shops" :key="s.name">
    <a :href="`${repository}/tree/main/examples/${s.code}`"><img :src="s.image" :alt="`The demo shop ${s.name}`" width="1200" height="900"></a>
    <figcaption>{{ s.name }}, in {{ s.with }}</figcaption>
    <p v-if="s.name === 'Taana'" class="under">Three demo shops on one server. They share no design and no page code, only the SDK.</p>
  </figure>
</div>

## What happens when it goes wrong

A shop is easy to draw and hard to keep right. Each of these has a test.

<dl>
<dt>Two people buy the last one at the same moment</dt><dd>One gets it. The other is told before paying.</dd>
<dt>A customer pays and closes the page</dt><dd>The order is made all the same, from what the payment provider says.</dd>
<dt>The provider sends the same message five times</dt><dd>One order, one email.</dd>
<dt>The price was changed in the browser</dt><dd>It does not matter. The server never reads a price from the shop.</dd>
<dt>The courier brings a parcel back unpaid</dt><dd>The items return to stock. There is nothing to refund, and the report says what never came.</dd>
<dt>The server stops in the middle of a refund</dt><dd>It goes on after the restart, and pays once.</dd>
</dl>

## How customers can pay

| | Needs | Tried with real money |
| --- | --- | --- |
| [Cash on delivery](/PAYMENTS#cash-on-delivery) | Nothing. Switch it on | No outside service to try |
| Bank transfer | Your account number | No outside service to try |
| [Gift cards](/GIFT_CARDS) | Nothing | No outside service to try |
| [JazzCash](/packages/commerce-jazzcash/README), [Easypaisa](/packages/commerce-easypaisa/README) | A merchant account | **Not yet** |
| [Stripe](/docs/payments/stripe) | An account, which Pakistan is not offered | **Not yet** |

## Start

With Node.js 22, pnpm and PostgreSQL or Docker:

```sh
git clone https://github.com/aazmeer-official/xevnox-commerce.git
cd xevnox-commerce && pnpm install && pnpm build
node scripts/pack.mjs /tmp/xevnox-packages
npx --package /tmp/xevnox-packages/xevnox-0.2.0.tgz xevnox create ~/my-store --packages /tmp/xevnox-packages
```

You get a working shop and its dashboard, with sample products. On npm it will be one line, `npx xevnox create my-store`; the package is [not there yet](/docs/guide/install).

## Before you sell with it

This is version 0.2. No shop has used it with real customers, and no independent expert has reviewed its security. What is missing is written down: [known limitations](/project/KNOWN_LIMITATIONS), [release readiness](/project/RELEASE_READINESS), [security](/SECURITY).

</div>

<style scoped>
.front {
  --green: #0b5b46;
  --marigold: #f4b11b;
  max-width: 1120px;
  margin: 0 auto;
  padding: 56px 24px 96px;
}
.dark .front {
  --green: #7fd1b5;
}
.front h1,
.front :deep(h2) {
  font-family: "Schibsted Grotesk Variable", var(--vp-font-family-base);
  letter-spacing: -0.02em;
  text-wrap: balance;
}
.front h1 {
  max-width: 20ch;
  font-size: clamp(2.5rem, 7vw, 4.75rem);
  font-weight: 800;
  line-height: 1.02;
}
.front :deep(h2) {
  margin: 80px 0 16px;
  padding: 0;
  border: 0;
  font-size: clamp(1.6rem, 3.5vw, 2.25rem);
  font-weight: 750;
  line-height: 1.15;
}
.front :deep(p) {
  max-width: 62ch;
  margin: 16px 0;
  line-height: 1.65;
}
.front .lead {
  margin-top: 24px;
  font-size: 1.2rem;
}
.front :deep(a) {
  color: var(--green);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.front .go :deep(.main) {
  display: inline-block;
  margin-right: 20px;
  padding: 12px 22px;
  background: var(--marigold);
  color: #1d1600;
  text-decoration: none;
}
.front .go :deep(.main:hover) {
  background: #ffc53d;
}
.front :deep(a:focus-visible) {
  outline: 3px solid var(--green);
  outline-offset: 3px;
}
.shops {
  display: grid;
  grid-template-columns: 1.55fr 1fr;
  gap: 20px;
  margin-top: 56px;
}
.shops figure {
  margin: 0;
}
.shops figure:first-child {
  grid-row: span 2;
}
.shops img {
  display: block;
  width: 100%;
  height: auto;
  border: 1px solid var(--vp-c-divider);
}
.shops figcaption {
  padding-top: 6px;
  color: var(--vp-c-text-2);
  font-size: 0.9rem;
}
.front .under {
  max-width: 34ch;
  margin-top: 28px;
  font-size: 1.15rem;
  line-height: 1.45;
}
.front :deep(table) {
  width: 100%;
  border-collapse: collapse;
  border-top: 2px solid var(--green);
}
.front :deep(:is(th, td)) {
  padding: 12px 20px 12px 0;
  border-bottom: 1px solid var(--vp-c-divider);
  text-align: left;
  vertical-align: top;
  line-height: 1.5;
}
.front :deep(pre) {
  margin: 20px 0;
  padding: 18px 20px;
  overflow-x: auto;
  background: var(--vp-c-bg-alt);
  font-size: 0.875rem;
  line-height: 1.7;
}
.front :deep(:is(.lang, button.copy)) {
  display: none;
}
dl {
  margin-top: 24px;
  border-top: 2px solid var(--green);
}
dt,
dd {
  margin: 0;
}
dt {
  padding-top: 14px;
  font-weight: 650;
}
dd {
  padding-bottom: 14px;
  border-bottom: 1px solid var(--vp-c-divider);
}
@media (min-width: 720px) {
  dl {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }
  dt,
  dd {
    padding: 14px 24px 14px 0;
    border-bottom: 1px solid var(--vp-c-divider);
  }
}
@media (max-width: 719px) {
  .front {
    padding-top: 32px;
  }
  .shops {
    grid-template-columns: 1fr;
  }
}
</style>
