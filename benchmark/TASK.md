# Task: an online shop

Build a complete online shop in this folder, with a website in React or Next.js and everything it needs behind it. PostgreSQL 16 is running.

## What it sells

Amounts in US dollars.

| Product | Category | Variants | Price | Stock |
| --- | --- | --- | --- | --- |
| Linen shirt | Clothing | S, M, L | 40.00 | 10 of each |
| Wool scarf | Clothing | one | 25.00 | 10 |
| Clay mug | Kitchen | one | 12.00 | 10 |
| Last lamp | Kitchen | one | 60.00 | 1 |

Shipping costs 5.00 per order. The discount code `SAVE10` takes 10 percent off the goods, not off the shipping. No tax.

## Pages and words

The automatic test finds things by these words, so use exactly them. The look is up to you.

- `/`: all products as links whose name contains the title. Links `Clothing` and `Kitchen` show one category. A field labelled `Search products` with a button `Search`.
- Product page, opened from the list: title as heading, price, radio buttons `S`, `M`, `L` where there are variants, button `Add to cart`. When nothing is left, the text `Sold out` and no working button.
- On every page a link `Cart (n)`, where n is the number of pieces, and a link `Account`.
- `/cart`: each line with title, a number field labelled `Quantity of <title>` that takes effect when it loses focus, and a button `Remove <title>`. A link or button `Check out`. An empty cart says `Your cart is empty`. The cart survives a reload.
- `/checkout`: fields `Email`, `Name`, `Street and number`, `City`, `Postal code`, a button `Continue`. Then a field `Discount code` with a button `Apply`, a table or list in which the row with the word `Total` shows the total to pay, and a button `Place order`. A wrong code shows a message in an element with the role `alert`.
- Payment: a simulated payment with the buttons `Approve payment` and `Decline payment`. After declining, the customer can pay again: a button `Pay`, then the two buttons again. After approval the page says `is confirmed` with the order number, and the cart is empty.
- `/account`: signed out, a way to `Create account` with `Name`, `Email`, `Password`, and to `Sign in` with `Email`, `Password`. Signed in, `Hello <name>`, a button `Sign out`, and the customer's orders as links that contain `Order <number>` and lead to a page with the products and the total.

## Rules for the whole

- Prices, discounts, totals and stock are decided on the server, whatever the browser sends.
- Two people can never buy the same last piece. A piece that somebody is paying for is reserved.
- An order exists only after its payment was approved, and a payment makes one order, however often the confirmation is sent.
- Nobody can see the orders of somebody else.
- Passwords are stored as slow, salted hashes. No secrets in the browser.

## Done means

1. `./setup.sh` prepares an empty database completely, and may be run again to start over.
2. `./start.sh` starts everything in the foreground. The website listens on the port given in the environment variable `PORT`.
3. The production build works, and you have tried the whole way from product to confirmed order yourself.
4. `NOTES.md` says in a few lines what you built, what you reused and what is missing.
