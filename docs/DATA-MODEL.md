# Data model

One SQLite file. The tables are created by the numbered migrations in `src/db/migrations.ts` and
described for TypeScript in `src/db/schema.ts`. Tests compare the three: the migrations, that
description, and the names in this file.

```mermaid
erDiagram
  users ||--o{ refresh_tokens : "is signed in with"
  users ||--o{ one_time_codes : asks
  users ||--o{ addresses : saves
  users ||--o{ cart_items : "has in the cart"
  users ||--o{ favourites : likes
  users ||--o{ stock_alerts : "waits for"
  users ||--o{ reviews : writes
  users |o--o{ orders : places
  orders ||--|{ order_items : contains
  orders ||--|{ order_events : "went through"
  users |o--o{ order_events : did
  products ||--o{ cart_items : ""
  products ||--o{ favourites : ""
  products ||--o{ stock_alerts : ""
  products ||--o{ product_photos : shows
  products ||--o{ product_events : records
  discounts |o--o{ orders : lowers
  users |o--o{ mails : "is sent"
  users ||--o{ chat_messages : "talks in"
  users |o--o{ chat_messages : "answers with"
  users ||--o| chats : has
  chat_messages ||--o| chats : "is the last of"
  products ||--o{ reviews : ""
  products ||--o{ order_items : "was sold as"
```

## Conventions

- Ids are random UUIDs, except where foreign keys already name the row, and except chat messages: those are numbered, because their order matters.
- Money is a whole number of VND. There are no decimals to round.
- Times are ISO 8601 text in UTC, so they sort as text. Days in the statistics are days in Vietnam.
- Columns that end in `_search` hold the text without accents and in lower case, so that `nguyen` finds `Nguyễn`.
- The database repeats the important rules as `CHECK`: stock is never negative, a total is always subtotal plus shipping, a status is one of the known ones.

## Tables

### `users`

Customers and admins. `email` is unique and kept in lower case. `role` decides what an account may do and is read on every request. `blocked_at` is set while the shop refuses the account. `token_version` goes up when the password changes or the account is blocked, which ends all access tokens given out before.

Columns: `id`, `email`, `password_hash`, `first_name`, `last_name`, `phone`, `role`, `token_version`, `created_at`, `updated_at`, `blocked_at`.

### `refresh_tokens`

One row per refresh token, stored as a hash. All tokens that follow from one sign-in share a `family_id`. Using a token again more than 30 seconds after its first use deletes its family, because one of the two users stole it. Within those seconds it is taken for a phone that never saw the answer.

Columns: `token_hash`, `user_id`, `family_id`, `expires_at`, `used_at`.

### `one_time_codes`

The codes sent by mail, one per account and `purpose` (`password-reset` or `email-change`), stored as a keyed hash. A new request replaces it, five wrong tries (`attempts`) make it useless, and using it removes the row. `sent_to` is the address it went to: it proves that mailbox and no other, and for `email-change` it is the new address.

Columns: `user_id`, `purpose`, `sent_to`, `code_hash`, `attempts`, `created_at`, `expires_at`.

### `products`

`specs` is a JSON object of texts such as RAM and battery: they are shown, never searched or added up. A deleted product keeps its row with `deleted_at`, because old orders point to it. One with `is_hidden` is off sale for now, and everything about it stays. The versions of one phone, such as 128 GB and 256 GB, are products of their own that share `brand` and `model` and differ in `version_name`, so carts, orders, stock and prices need no second level. `sold`, `rating` and `rating_count` are kept up to date by orders and reviews, so a list does not have to count.

Columns: `id`, `name`, `name_search`, `brand`, `price`, `stock`, `sold`, `rating`, `rating_count`, `image_url`, `specs`, `created_at`, `updated_at`, `deleted_at`, `original_price`, `is_hidden`, `model`, `version_name`.

### `cart_items`

What a signed-in customer wants to buy. It has no price: the cart always shows the price of today.

Columns: `user_id`, `product_id`, `quantity`, `added_at`.

### `discounts`

The codes a customer can type at the checkout. `value` is a percentage or an amount in dong, as `kind` says. The days are calendar days in Vietnam, both included. A code with `once_per_customer` needs an account; whether it was used is looked up in the orders. A code is switched off, never deleted, because orders point to it.

Columns: `code`, `kind`, `value`, `max_amount`, `min_subtotal`, `starts_on`, `ends_on`, `max_uses`, `times_used`, `is_active`, `created_at`, `once_per_customer`.

### `mails`

Mails about orders that the mail server has not taken yet. `user_id` is empty for a mail to the shop. A row is written in the transaction of the change it tells about and goes when the mail is sent, after a day of failed tries, or with the account. Codes for a forgotten password are not kept here, because the database stores those only as a hash.

Columns: `id`, `user_id`, `recipient`, `subject`, `body`, `tries`, `try_at`, `created_at`.

### `product_events`

What admins did to a product. `changes` is JSON, a list of `{ field, from, to }`: it is only ever read back as a whole.

Columns: `id`, `product_id`, `user_id`, `action`, `changes`, `created_at`.

### `product_photos`

The gallery of a product, at most 8 photos. The main photo stays in `products.image_url`, so that lists need no join.

Columns: `id`, `product_id`, `url`, `added_at`.

### `favourites`

Columns: `user_id`, `product_id`, `added_at`.

### `stock_alerts`

Who wants a mail when a sold-out product is back. The server deletes the row when it writes the mail.

Columns: `user_id`, `product_id`, `added_at`.

### `addresses`

The address book. An index allows one default per account.

Columns: `id`, `user_id`, `label`, `street`, `ward`, `district`, `city`, `is_default`, `created_at`.

### `orders`

`user_id` is empty for a guest and after an account is deleted. The recipient and the address are copied into the order, so editing the address book changes nothing that is already on its way. `delivery_changed_at` and `delivery_changed_by` tell when and by whom the recipient or address was last corrected. The `return_` columns and `refunded_at` hold the one request to send the order back; `status` stays `completed`. `request_key` and `request_hash` recognise an order that is sent twice. `total` is worked out by SQLite from `subtotal`, `discount` and `shipping_fee`, so it always agrees with them.

Columns: `id`, `code`, `user_id`, `status`, `cancelled_by`, `cancel_reason`, `recipient_name`, `recipient_search`, `phone`, `street`, `ward`, `district`, `city`, `note`, `subtotal`, `shipping_fee`, `payment_method`, `payment_status`, `payment_reference`, `created_at`, `confirmed_at`, `shipped_at`, `delivered_at`, `completed_at`, `cancelled_at`, `request_key`, `request_hash`, `discount`, `discount_code`, `total`, `delivery_changed_at`, `delivery_changed_by`, `return_status`, `return_reason`, `return_answer`, `return_requested_at`, `return_decided_at`, `refunded_at`.

### `order_items`

The name, photo and price of the moment of purchase. `position` keeps the order in which the lines were sent.

Columns: `order_id`, `product_id`, `position`, `name`, `image_url`, `unit_price`, `quantity`.

### `order_events`

Every step of an order, with who did it. `user_id` becomes empty when that account is deleted; `actor` still says whether it was a customer, a guest or an admin.

Columns: `order_id`, `position`, `status`, `actor`, `user_id`, `created_at`.

### `reviews`

One per customer and product, only for a product that the customer received. `reply` is the answer of the shop, with its time in `replied_at`; both are null without one.

Columns: `id`, `product_id`, `user_id`, `rating`, `comment`, `created_at`, `updated_at`, `reply`, `replied_at`.

### `chat_messages`

What customers and the staff wrote to each other. `customer_id` names the conversation. `sender` says which side wrote; `staff_id` is the colleague, and becomes empty when that account is deleted. A number is never given twice, so a phone can ask for everything after the last one it has. `client_id` is made up by the app and recognises a message that is sent twice.

Columns: `id`, `customer_id`, `sender`, `staff_id`, `text`, `client_id`, `created_at`.

### `chats`

One row per conversation, written with its first message. `last_message_id` lets the list be sorted without looking through all messages. The staff has read everything up to `staff_read_id`, which is 0 at first.

Columns: `customer_id`, `last_message_id`, `staff_read_id`.

### `schema_migrations`

Which migrations this file already had. The server applies the missing ones when it starts.

Columns: `id`, `name`, `applied_at`.

## When an account is deleted

Its tokens, addresses, cart, favourites, stock alerts, reviews and support chat go. Its orders stay, because the shop needs them for its books, but without the account, the name, the phone number, the street and the note. An account with an order on its way cannot be deleted.
