# Benchmark: the same shop with and without XEVNOX

Measured on 1 January 2027. **The short answer: for a small shop, an AI assistant was up to a fifth faster with XEVNOX, and needed more tokens, not fewer.** What it got for them was a far larger shop, with no backend rules of its own to maintain.

## Method

Four runs of the same AI model got [the same task](benchmark/TASK.md): a shop with four products, variants, categories, search, cart, discount code, checkout, simulated payment, accounts and orders, and four rules for what must never go wrong. Each worked alone in an empty folder, did not know about the others, and could not see the test. Afterwards [one automatic test](benchmark/acceptance.mjs) with 17 checks in a real browser tried every result, freshly set up.

| Run | What it had |
| --- | --- |
| A | Nothing. Node.js, PostgreSQL, any library, but no finished shop software |
| B | The packages of XEVNOX and `llms.txt` |
| B2 | The same, after the guides were corrected with what B had found missing |
| C | The project generator, and its template to change |

## Results

| | A: without | B: first guides | B2: corrected guides | C: generator |
| --- | --- | --- | --- | --- |
| Checks passed | 17 of 17 | 17 of 17 | 17 of 17 | 17 of 17 |
| Time | 9.9 min | 12.0 min | 8.3 min | 7.7 min |
| Tokens of the assistant | 132,469 | 231,484 | 213,670 | 189,978 |
| Calls of tools | 10 | 33 | 25 | 22 |
| Own code of the backend: tables, rules, sessions | 949 lines | 0 | 0 | 0 |
| Own scripts and settings for the server | included | 143 lines | 92 lines | 93 lines, mostly from the template |
| Problems it had to fix, by its own count | 4 | 3 | 1, and 2 in its own test | 2 |
| Worst of them | Two buyers at once could block each other in the database | The cart kept its old number after a purchase, **a defect of XEVNOX** | Wrong address allowed | Second start failed |

What each shop can do beyond the task:

| | A | B, B2, C |
| --- | --- | --- |
| Dashboard for products, orders, stock and refunds | no | yes |
| Emails, and links for a forgotten password | no | yes, through a provider |
| A plugin for a real payment provider | no | yes, not yet tried with a real account |
| Shipping zones, taxes, refunds, returns, gift cards, staff roles, reports | no | yes |

## What this means

- **It does not save tokens in a task of this size.** An assistant knows how to write a small shop by heart, and has to read about XEVNOX first: about 20,000 tokens for both files, and every later step carries them along.
- **The time was 16 and 22 percent shorter** with corrected guides, and 21 percent longer with the first ones. Good guides mattered more than the software.
- **The quality was the same** in everything the task asked for. Run A was careful and correct.
- **The difference should grow with the task**, because A would have to write everything in the second table. That is a guess: nobody has measured a larger task.

## Limits of this measurement

- One run each. Another run of the same kind could easily differ by a fifth, so the differences in time prove little.
- The author of XEVNOX wrote the task, the test and this page, and is an AI assistant too.
- The runs went in pairs on one machine with other work going on, which costs time for everybody.
- Tokens are the number that the environment reported for each assistant. It does not say how much of it was read from a cache, which is cheaper.
- The test was corrected twice after the runs. It wanted a button "Create account" and "Sign in" where the task allows a link, and B2 had links. All four were then tested again with the final version.
- Nobody compared the looks or had people use the shops.

## What the runs changed in XEVNOX

They were more useful as a test than as a race. Corrected since then: the defect in the React hooks; messages that only said "Invalid input"; and the guides, which now explain how to set up a server in a project, what to do after a declined payment, shipping and discounts in the admin SDK, when Next.js needs a new build, and the simulated payment in React. The templates no longer keep a refused quantity in the cart, and have a command to run the finished shop.

## Do it again

Give an assistant a folder with `benchmark/TASK.md` and, for B and C, the packages from `node scripts/pack.mjs <folder>`. Note its time and tokens. Then, with the shop freshly set up and running:

```sh
node benchmark/acceptance.mjs http://localhost:5100
```

Three runs of each kind and a task with refunds, emails and a dashboard would say much more than this one.
