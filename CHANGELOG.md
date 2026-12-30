# Changelog

What changed for someone who uses or runs this server, newest first. There is no numbered release yet.

## Unreleased

### Added

- Accounts: registration, sign-in, refresh tokens that work once, profile, password change and account deletion
- Forgotten password: a code by mail, sent through the SMTP server in `SMTP_URL`
- Change of the email address, proven by a code sent to the new one
- Catalogue with search, brand filter, sorting and home sections; admins edit products and photos
- Phones that an admin takes off sale for a while, or prepares before customers see them
- Related phones for the screen of a product
- Cart, address book and favourites
- The history of a product: who changed the price, the stock or anything else
- Mails about orders survive a restart and a mail server that is down
- Discount codes with a period, a lowest order value and a number of uses, if wanted for one order per customer
- Orders as a CSV file for a spreadsheet, with the filters of the order list
- Checkout from the cart, "buy now" and guest orders, with stock taken in the same transaction
- `Idempotency-Key`, so that an order sent twice is placed once
- Order steps for admins and customers, cancelling with a reason, and a history of who did what
- Orders that were delivered seven days ago are completed by the server when the customer never confirms
- Reviews by customers who received the product, an average rating and replies of the shop
- Storage and colour versions of a phone, linked by `model` and listed in `versions`
- Customers can correct the delivery details of an order until the shop confirms it, admins until it leaves
- Admins see when and by whom the delivery details were last corrected
- Customers can ask to send an order back within seven days; the shop accepts or refuses, and notes the refund
- Mails to the shop about new orders, orders cancelled by the customer and returns, when `SHOP_EMAIL` is set
- Guests can cancel their order with its code and phone number
- Sales report for a span of days, with the best sellers
- A mail to customers who wait for a sold-out phone when it is back
- Support chat between customers and the staff, with new messages as server-sent events
- Customer list for admins, who can block an account, and shop statistics
- OpenAPI description at `/docs/openapi.json` and a page to try it at `/docs`
- `/health` and `/ready`, JSON logs with request ids, rate limits, an orderly stop
- Docker image and compose file
- Commands: `setup`, `seed`, `create-admin`, `backup`, `clean-uploads`
- Reviews can be filtered by their number of stars and come with the count of each
- A mail to customers with an account when their order is received, is on its way or was cancelled by the shop
- A gallery of up to 8 more photos per product
- `originalPrice`: the price before a sale, and the filter `onSale`

### Changed

- `JWT_SECRET` is required everywhere and has to be hard to guess. Before, development had a default. Run `npm run setup` once.
- `/health` no longer asks the database. Use `/ready` to know whether the server can answer requests.
- Answers are compressed for clients that ask for it, as OkHttp does by itself
- Product photos are stored as WebP of at most 1200 pixels a side, upright and without the place where they were taken. Photos from before stay as they are

### Fixed

- A body that says it is compressed and is not answers 400 instead of 500
- Phone numbers that begin with 055, in use since 2020, are accepted
- `npm run clean-uploads -- --delete` with a wrong `DATABASE_PATH` no longer deletes every photo
- A command that starts together with the server after an update no longer fails because both change the database
- An empty number filter, such as `?maxPrice=`, is no filter. It was read as 0, which left an empty list
- A setting left empty, such as `SHIPPING_FEE=`, gets its default. A number used to become 0, so delivery was free
- Loading the sample data no longer leaves mails about the sample orders, which the server sent at its next start
- A phone that never received the answer to a refresh is no longer signed out when it tries again within 30 seconds
- A product form that was open while phones were sold no longer puts the old stock back: send `expectedStock`, and a stock that has changed answers 409 `STOCK_CHANGED`
- A sign-in at the very moment of a password change no longer stays valid after it
- The customer list for admins no longer holds up the server in a shop with many orders
