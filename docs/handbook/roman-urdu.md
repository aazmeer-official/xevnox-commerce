# Dukaan ki kitaab

Yeh us shakhs ke liye hai jo dukaan chalata hai, programming ke liye nahi. Sab kuch dashboard mein hota hai. Uska address aap ka developer dega, aur uske aakhir mein `/admin` likha hoga.

Dashboard English mein hai, is liye buttons ke naam yahan bhi English mein hain.

*In English: [Handbook for shop owners](README.md)*

## Roz subah

**Overview** kholein. **Waiting for you** wale box mein har woh kaam likha hota hai jis ke liye insaan chahiye: bank transfer check karna, courier se cash lena, return ka faisla, review parhna. Line par click karein, seedha wahan pohanch jayenge. Jab likha ho "Nothing is waiting for you", to kaam khatam.

![Overview, aur us mein Waiting for you ka box](../images/handbook/overview.jpg)

## Naya order

**Orders** mein milega. Do khane dekhein:

| Kya likha hai | Matlab | Aap kya karein |
| --- | --- | --- |
| Payment **paid** | Paisa aa chuka hai | Pack karein aur bhej dein |
| Payment **cash due** | Courier cash layega | Order bara ya ajeeb lage to pehle customer ko call karein. Phir bhej dein |
| Fulfilment **unfulfilled** | Abhi kuch nahi bheja | Bhejna baqi hai |

![Orders ki list](../images/handbook/orders.jpg)

Order ke number par click karein. Phir:

1. **Start processing** se baqi staff ko pata chal jata hai ke koi pack kar raha hai.
2. **Invoice** se print karne wala page khulta hai.
3. **Shipment** mein courier ka naam aur tracking number likhein, aur **Mark shipped** dabayein. Customer ko email chali jati hai.
4. Parcel pohanch jaye to **Mark delivered** dabayein.

![Cash on delivery wala order](../images/handbook/order.jpg)

## Cash on delivery

**On karna:** Settings mein **Cash on delivery**. Yahan likhein ke courier ek order par zyada se zyada kitna cash le sakta hai, aur ek bande ke kitne unpaid orders chal sakte hain. Shuru mein 3 theek hai.

**Courier ne paisa de diya.** Order kholein. **Cash on delivery** ke neeche raqam aur courier ki receipt ka number likhein, aur **Cash received** dabayein. Raqam bilkul poori honi chahiye. Agar courier apni fee kaat leta hai, tab bhi woh raqam likhein jo *customer* ne di thi.

**Customer ne parcel nahi liya.**

1. Parcel wapas aap ke paas aa jaye to **Mark returned** dabayein.
2. Phir **Cancel order** dabayein. Cheezein dobara stock mein aa jati hain. Refund kuch nahi, kyun ke paisa aaya hi nahi tha.

**Cancel order** tab hi dabayein jab parcel sach mein aap ke haath mein ho. Warna stock ghalat ho jayega.

**Kaunsa cash abhi baqi hai?** Orders mein Payment: **cash still due** aur Fulfilment: **delivered** chunein. Yeh list courier ki payment se milayein.

![Bank transfer aur cash on delivery ki settings](../images/handbook/bank-and-cash.jpg)

## Bank transfer

**On karna:** Settings mein **Bank transfer**. Bank ka naam, account title aur IBAN likhein. Customer ko yeh details aur ek reference number nazar aata hai, aur cheezein do din tak us ke liye rakhi jati hain.

**Paisa aa gaya.** Apni **bank statement** dekhein, customer ka screenshot nahi. Screenshot aasani se nakli ban jata hai. Phir **Bank transfers** kholein, reference par click karein, raqam aur bank ka transaction number likhein, aur **The money has arrived** dabayein. Order ab banta hai, is se pehle nahi.

![Bank transfer jis ka paisa abhi aana hai](../images/handbook/transfer.jpg)

**Paisa nahi aaya.** Kuch karne ki zaroorat nahi. Waqt khatam hone par cheezein khud wapas sale par aa jati hain.

## Products

**Products**, phir **New product**. Naam, price aur stock likhein, aur **Create product** dabayein.

![Naye product ka form](../images/handbook/new-product.jpg)

Naya product **draft** hota hai, customer ko nazar nahi aata. Uske page par:

1. Description likhein aur pictures lagayein. List mein pehli picture nazar aati hai.
2. **Variants** mein "Default" ko badlein, ya har size aur rang ke liye alag variant banayein.
3. **Status** ko **active** karein aur **Save product** dabayein. Ab product dukaan mein hai.

**Naya maal aaya:** product kholein, variant dhoondein, aur **Change stock** mein likhein ke kitna aaya. `12` likhne se barah barh jayenge. `-2` se do kam ho jayenge, maslan agar toot gaye hon.

**Ab nahi bechna:** status **archived** kar dein. Delete sirf woh product hota hai jo kabhi kisi ne order nahi kiya.

**Sale lagani hai:** nayi price **Price** mein, aur purani **Old price** mein likhein.

## Discount

**Discounts** mein naya banayein. Ya to **code** jo customer khud likhe, ya **automatic** jo khud lag jaye. Code social media par dalne se pehle us par limit lagayein ke kitni dafa chal sakta hai. Discount par kitna kharcha hua, yeh Overview mein nazar aata hai.

## Koi cheez wapas karna chahta hai

1. Customer dukaan ki website se request bhejta hai. Agar phone par kahe to aap order ke page par khud darj kar dein.
2. **Returns** mein faisla karein ke lena hai ya nahi. Customer ko email jati hai.
3. Parcel aa jaye to un cheezon par tick karein jo dobara bik sakti hain, aur **Mark as received** dabayein.
4. Raqam likhein aur refund karein.

## Refund

| Customer ne kaise diya tha | Kya hota hai |
| --- | --- |
| Card, Stripe se | Paisa khud wapas jata hai |
| Gift card | Foran card par wapas aa jata hai |
| Cash, bank transfer, JazzCash, Easypaisa | Paisa **aap** bhejte hain. Phir **Refunds** mein apni transfer ka reference likh kar confirm karein |

Dashboard "refunded" tab hi likhta hai jab paisa sach mein chala gaya ho.

## Aap ka staff

**Staff** mein har bande ka apna login banayein. Ek login sab mein na baantein. **Activity** ke page par likha hota hai ke kis ne kya kiya, aur agar sab ka login ek ho to yeh kisi kaam ka nahi.

| Role | Kis ke liye |
| --- | --- |
| Support | Orders bhejna, returns sambhalna. Refund nahi kar sakta, price nahi badal sakta |
| Manager | Roz ka sara kaam |
| Owner | Settings, bank details aur staff bhi |

Koi naukri chhor de to usi din login hata dein. Foran band ho jata hai.

## Paanch aadatein jo aap ko bachayengi

1. **Two-step sign-in.** Das recovery codes print karein aur ghar par rakhein.
2. **Do owner.** Ek ka phone kho jaye to doosra madad kar sake.
3. **Bank par yaqeen karein, screenshot par nahi.**
4. **Pehle call karein,** jab naya customer mehngi cheez cash on delivery par mangwaye.
5. **Mahine mein ek dafa developer se poochein** ke kya aakhri backup restore ho kar chala. Sirf yeh nahi ke backup hai ya nahi.

## Kuch ajeeb ho jaye

Order ka number, waqt aur message likh lein. Bohat se messages ke aakhir mein ek id hoti hai. Us se developer foran wajah dhoond leta hai.
