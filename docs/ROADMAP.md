# Roadmap

What the source lacks, why it matters and where it stands. The line changes in the same branch that
does the work. **xong** = done, **đang làm** = in progress, **chưa làm** = not done.

## Kiến trúc

| Missing                                                               | Why it matters                                                                | Status   |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------- | -------- |
| One composition root; services receive what they need                 | Every service builds its own repositories, so nothing can be replaced or seen in one place | xong `refactor/composition-root` |
| Transactions owned by services                                        | Five are hidden in repositories, where a rule cannot join them                | xong `refactor/composition-root` |
| Modules used through their `index.ts` only, without circles           | `auth` and `orders` know each other's tables                                  | xong `refactor/composition-root` |
| Presenters in their own file                                          | JSON shaping is mixed with rules, the order service has 456 lines             | xong `refactor/presenters` |
| No SQL outside repositories, environment read in `config.ts` only     | Two stray queries, three places reading `process.env`                         | xong `refactor/composition-root` |
| Checkout apart from what happens to an order later | `OrderService` had grown to nearly 500 lines with two subjects | xong `refactor/checkout-service` |
| Import rules checked by ESLint                                        | Rules that nobody checks do not last                                          | xong `chore/architecture-rules` |
| Stricter TypeScript options                                           | Missing optional values and forgotten returns are found by the compiler       | xong `chore/architecture-rules` |

## Thư viện nền

| Missing                                             | Why it matters                                                     | Status   |
| --------------------------------------------------- | ------------------------------------------------------------------ | -------- |
| Typed query layer (Drizzle)                         | A wrong column name is only noticed when the query runs            | xong `refactor/drizzle` |
| pino and pino-http                                  | Log levels, redaction and errors in one JSON format                | xong `feat/logging` |
| OpenAPI from the schemas, page at `/docs`           | A client developer can try the API and generate code               | xong `feat/openapi` |

## Bảo mật

| Missing                                                  | Why it matters                                                                       | Status   |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------ | -------- |
| The start fails without a strong `JWT_SECRET`            | A random secret hides a forgotten setting and signs everybody out at each start      | xong `feat/required-secret` |
| Forgotten password                                       | A customer without the password loses the account. Needs a mail service chosen by the owner; plan: one-time hashed token, 30 minutes, ends all sessions | xong `feat/password-reset`; the owner still has to choose a mail service |
| Change of the email address | A mistyped address could never be corrected, and it is the sign-in name. Now a code to the new address and a notice to the old one | xong `feat/change-email` |
| Known holes in dependencies fail the build | Nobody reads advisories every week | xong `test/coverage` |
| A second chance for a refresh whose answer got lost | A bad connection signed the customer out. The cost: a stolen token used within 30 seconds goes unnoticed | xong `fix/refresh-retry` |
| Proof that the email of a new account is its owner's | Somebody can register the address of another person, who then gets the mails about the orders | chưa làm: needs a screen in the app, and the owner has to decide what an unconfirmed account may do. Plan: a time of confirmation on `users`, a purpose more for `one-time-codes`, and order mails only to confirmed addresses |

## Kiểm thử

| Missing                                                   | Why it matters                                                       | Status   |
| --------------------------------------------------------- | -------------------------------------------------------------------- | -------- |
| Tests laid out like `src`, with factories for data        | A reader finds the test of a file; no copied set-up                  | xong `test/layout` |
| Failure paths: broken JSON, large body, huge page, two admins at once | These are the requests a real network sends               | xong `test/failure-paths` |
| Random runs of the order rules | Tests written by hand only cover the orders of events that somebody thought of. Now hundreds of random ones, returns included, and after each the stock, the sales and the discount uses have to add up | xong `test/random-orders` |
| Random input to every route | A value nobody thought of must be refused, not answered with a 500. Now over a thousand random requests, made from the schemas and mixed with rubbish, reach every route but closing the account and changing its password | xong `test/random-input` |
| The server and its commands started as real processes | The tests called the code inside; nothing noticed when the program itself did not start, stop cleanly or report a taken port | xong `test/real-processes` |
| Coverage measured, with a lower limit in CI | A new part without tests should not go unnoticed | xong `test/coverage` |

## Hiệu năng

| Missing                                         | Why it matters                                                                                              | Status   |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | -------- |
| Measured on a large shop: `npm run bench` | SQLite runs inside the server, so one slow query keeps everybody waiting. With 100,000 orders the customer list took 600 ms; an index brought it to 10 | xong `perf/large-shop` |
| Compressed answers | The app reads lists over a phone connection, and JSON shrinks well. OkHttp asks for gzip by itself | xong `perf/compression` |
| Rules for keeping answers | A client had to guess how long an answer stays true. Now the catalogue is kept and checked by its ETag, and personal data is never kept | xong `feat/cache-headers` |
| Smaller versions of product photos              | A list downloads full photos of up to 5 MB each | xong `feat/photo-size`: sharp makes one WebP of at most 1200 pixels, which also removes the GPS place |

## Tài liệu

| Missing                                          | Why it matters                                       | Status                   |
| ------------------------------------------------ | ---------------------------------------------------- | ------------------------ |
| Architecture, with the alternatives considered   | The next module should look like the last one        | xong `docs/architecture` |
| Data model                                       | The tables can only be read from ten migrations      | xong `docs/guides` |
| Troubleshooting and changelog                    | Setup problems repeat; readers want to see what changed | xong `docs/guides` |
| Drawings of the modules, the steps of an order and the checkout | Quicker to grasp than pages of text. Tests compare the first two with the code | xong `docs/diagrams` |

## Vận hành

| Missing                                          | Why it matters                                                                             | Status   |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------ | -------- |
| Readiness check beside `/health`                 | A host must stop sending requests while the server closes                                  | xong `feat/readiness` |
| Dockerfile and compose file                      | One way to run it anywhere                                                                 | xong `feat/docker` |
| Backup command                                   | Copying a live SQLite file can give a broken copy                                          | xong `feat/maintenance` |
| Clean-up of photos that nothing uses             | An interrupted upload leaves its file for ever                                             | xong `feat/maintenance` |
| Real payment gateway                             | Card payment is a marked mock. Needs a merchant contract from the owner                    | chưa làm |
| Push notifications for order status              | Needs a Firebase project and its key from the owner                                        | chưa làm |
| Moving the data of the old Firestore into this database | Phones and orders of the first version of the app are not here. Plan: a command that reads an export of the products and creates them; accounts have to register again, because the old passwords were stored as plain text | chưa làm: only worth it if the owner says that the old data matters, and it needs an export of it |
| Mails about an order: received, on its way, cancelled by the shop | Without push notifications a customer only learns of it by opening the app | xong `feat/order-mails` |
| Mails about orders kept until they are sent | A restart or a mail server that was down for a minute lost them. Now a table that is written with the order, and tries for a day | xong `feat/mail-queue` |
| More than one photo per product | Buyers of a phone want to see its back and sides | xong `feat/product-photos` |
| Sale prices | A shop runs sales, and buyers want to see what they save | xong `feat/sale-price` |
| Returns after delivery | A buyer of a faulty phone could only call, and the refund stayed in the sales figures | xong `feat/returns` |
| Returns that wait for the shop, on the home screen of the admin | A request nobody sees is answered too late | xong `feat/open-returns-in-stats` |
| A mail to the shop about new and cancelled orders and returns | Without push notifications an order waits until somebody opens the app. Off until `SHOP_EMAIL` is set | xong `feat/shop-mails` |
| Orders as a spreadsheet file | The owner has to copy figures by hand for the books | xong `feat/order-export` |
| Discount codes | A shop sells with them. The checkout screen of the app has no field for a code yet | xong `feat/discount-codes` |
| Discount codes for one order per customer | One customer could use up a whole promotion. Such a code needs an account, because guests cannot be told apart | xong `feat/discount-once-per-customer` |
| Who changed a product | With several people at the counter, a wrong price has to be traced to somebody | xong `feat/product-history` |
| Orders whose customer never confirms the delivery | They stayed open for ever, were missing in the revenue and kept the account from being deleted | xong `feat/complete-delivered` |
| Taking a phone off sale for a while | The only way was to delete it, which throws away its photos and cannot be undone. Now an admin hides it, or prepares a new one before anybody sees it | xong `feat/hidden-products` |
| Answering reviews | Admins could only delete a bad review, and had to open every phone to find new ones. Now one list with what waits for an answer, and a reply below the review | xong `feat/review-replies` |
| Support chat | A customer with a question had to call. Now each has one conversation with the shop, which arrives while the screen is open. Without push notifications nobody is told while the app is closed | xong `feature/support-chat` |
| Blocking a customer | The shop could not stop an account that keeps placing orders it never accepts | xong `feat/block-customers` |
| Alert when a sold-out phone is back | Whoever finds a phone sold out leaves, and the shop never learns that they wanted it | xong `feat/stock-alerts` |
| Sales of any period and what sold best | The home screen only knows today, this month and the last seven days | xong `feat/sales-report` |
| Guests cancelling their own order | They could find it by code and phone, and then had to call the shop | xong `feat/guest-cancel` |
| Correcting the address of an order | A wrong digit in the phone number meant cancelling and ordering again | xong `feat/change-delivery` |
| Trace of a corrected delivery | An address changed after the label was printed left no sign, nor who changed it | xong `feat/delivery-change-trace` |
| Related phones on the screen of a product | A phone that is not quite right was a dead end. Now others of the brand and price | xong `feat/related-products` |
| Phones sorted by their reviews | Customers rate phones, but nobody could ask for the best ones. One 5 does not beat hundreds of 4.8 | xong `feat/sort-by-rating` |
| Versions of a phone: storage and colour, each with its price and stock | The app sold one version of each phone. Each version is a product that names its `model`, not a row in a table of variants, so carts, orders and the app of today keep working; choosing one in the app is still to do | xong `feat/phone-versions` |
| Serial number (IMEI) of each phone sold | A warranty claim cannot be matched to the order it came from. Plan: numbers written on the order lines when the shop hands the phones over, and a search by number for the shop | chưa làm: needs screens in the app, and the owner has to say whether the shop records them |
| Stock of an order cancelled on its way | The phones count as in stock again at once, although the parcel still has to come back. Plan: a step in which the shop says they have arrived | chưa làm: the owner has to say whether customers may still cancel at that point |
