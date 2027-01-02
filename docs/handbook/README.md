# Handbook for shop owners

For the person who runs the shop, not the one who programs it. Everything happens in the dashboard, at the address your developer gave you, with `/admin` at the end.

*Roman Urdu mein: [Dukaan ki kitaab](roman-urdu.md)*

## Every morning

Open **Overview**. The box **Waiting for you** lists everything that needs a person: bank transfers to check, cash that has not come in, returns to decide, reviews to read. Click on a line to get there. When it says "Nothing is waiting for you", you are done.

![The overview with the box Waiting for you](../images/handbook/overview.jpg)

## A new order

You find it under **Orders**. Two columns matter:

| You see | It means | You do |
| --- | --- | --- |
| Payment **paid** | The money is there | Pack and send |
| Payment **cash due** | The courier collects it | Call the customer if the order is large or strange. Then pack and send |
| Fulfilment **unfulfilled** | Nothing was sent yet | Send it |

![The list of orders](../images/handbook/orders.jpg)

Click on the number. On the order page:

1. **Start processing** tells your colleagues that somebody is packing it.
2. **Invoice** opens a page to print.
3. Under **Shipment** enter the courier and the tracking number, and press **Mark shipped**. The customer gets an email.
4. When the parcel has arrived, press **Mark delivered**.

![An order that is paid on delivery](../images/handbook/order.jpg)

## Cash on delivery

**Switch it on:** Settings, **Cash on delivery**. Set the most a courier may collect for one order, and how many unpaid orders one person may have. Three is a good start.

**The courier brought the money.** Open the order. Under **Cash on delivery** type the amount and the number on the courier's receipt, and press **Cash received**. The amount has to be exact. If the courier keeps a fee, still enter what the *customer* paid.

**The customer did not take the parcel.**

1. Press **Mark returned** when it is back with you.
2. Press **Cancel order**. The items go back into stock. There is nothing to refund, because nothing was paid.

Only press **Cancel order** when the parcel is really in your hands. Until then the stock would be wrong.

**Which cash is missing?** Orders, Payment: **cash still due**, Fulfilment: **delivered**. Compare that list with what the courier paid you.

![Settings for bank transfer and cash on delivery](../images/handbook/bank-and-cash.jpg)

## Bank transfer

**Switch it on:** Settings, **Bank transfer**, with your bank, the account title and the IBAN. Customers then see these details with a reference, and the goods are kept for them for two days.

**The money arrived.** Look at your **bank statement**, not at a screenshot from the customer. Screenshots are easy to fake. Then open **Bank transfers**, click on the reference, type the amount and the bank's transaction number, and press **The money has arrived**. Only now there is an order.

![A bank transfer that waits for the money](../images/handbook/transfer.jpg)

**It never arrived.** You need to do nothing. After the time is over the goods are free again by themselves.

## Products

**Products**, then **New product**. Give it a title, a price and the stock, and press **Create product**.

![The form for a new product](../images/handbook/new-product.jpg)

A new product is a **draft** that no customer sees. On its page:

1. Write a description and add pictures. The first picture is the one in the list.
2. Under **Variants** change "Default", or add one variant for each size or colour.
3. Set **Status** to **active** and press **Save product**. Now it is in the shop.

**New stock has come:** open the product, find the variant, and enter how many came in **Change stock**. `12` adds twelve. `-2` takes two away, for example because they broke.

**Not selling it any more:** set the status to **archived**. Deleting works only for a product that nobody has ever ordered.

**Sale:** enter today's price in **Price** and the earlier one in **Old price**.

## Discounts

**Discounts**, then a new one. Either a **code** that the customer types, or an **automatic** promotion. Limit how often a code can be used before you post it in public. What a discount has cost you is on the Overview.

## Somebody wants to send something back

1. The customer asks for it in the shop, or you register it on the order page for somebody who called.
2. Under **Returns** you accept it or not. The customer gets an email.
3. The parcel arrives: tick what can be sold again, and press **Mark as received**.
4. Enter the amount and refund it.

## Refunds

| The customer paid with | What happens |
| --- | --- |
| A card through Stripe | The money goes back by itself |
| A gift card | It is on the card again at once |
| Cash, bank transfer, JazzCash, Easypaisa | **You** send the money. Then open **Refunds**, and confirm it with the reference of your transfer |

The dashboard never says "refunded" before the money is really gone.

## Your people

**Staff**, with an own login for everybody. Never share one: the page **Activity** shows who did what, and that helps nobody if everybody is the same person.

| Role | For |
| --- | --- |
| Support | Ships orders, handles returns. Cannot send refunds or change prices |
| Manager | Everything for the daily business |
| Owner | Also settings, bank details and staff |

Somebody leaves? Remove the login on the same day. It stops working at once.

## Five habits that protect you

1. **Two-step sign-in.** Print the ten recovery codes and keep them at home.
2. **Two owners.** If one loses the phone, the other can help.
3. **Believe the bank, not the screenshot.**
4. **Call before you send** something expensive to a new customer who pays on delivery.
5. **Ask your developer once a month** whether the last backup could be restored. Not whether there is one.

## When something is strange

Write down the number of the order, the time and what the message says. Many messages end with an id. With it your developer finds the reason in a minute.
