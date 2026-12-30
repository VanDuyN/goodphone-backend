# Good Phone API contract

This file is the agreement between the backend and the Android app. When the two disagree, one of them has a bug.

- Base URL in development: `http://localhost:4000`; from the Android emulator: `http://10.0.2.2:4000`
- All routes below start with `/api/v1`, except `/health`, `/ready` and `/uploads/...`
- The same routes in OpenAPI 3.1, for code generators: `/docs/openapi.json`; as a page to try them on: `/docs`

## Conventions

| Topic | Rule |
|---|---|
| Body format | JSON in UTF-8, `Content-Type: application/json`, camelCase names. Image upload uses `multipart/form-data`. |
| Money | Integer number of Vietnamese dong, no decimals. Use `long` in Java. |
| Time | ISO 8601 in UTC, for example `2026-12-29T16:45:00.000Z`. A time that has not happened yet is `null`. |
| Ids | Opaque strings, except chat messages, whose ids are numbers that grow. |
| Auth | `Authorization: Bearer <accessToken>` |
| Images | `imageUrl` is a path such as `/uploads/ab12.webp`, or `null`. Put the base URL (without `/api/v1`) in front of it. |
| Unknown fields | Ignored in request bodies. |

**Access** in the tables below: `public` needs no token, `user` needs any valid token, `admin` needs a token of an account whose role is `admin`. The role is read from the database on every request, never from what the client claims.

### Errors

Every error, whatever the route, has this shape:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request is not valid",
    "details": [{ "field": "email", "message": "Invalid email address" }]
  }
}
```

`details` is always an array, empty when there is nothing to add. Branch on `code`; `message` is English text for developers and may change.

| Status | Codes |
|---|---|
| 400 | `VALIDATION_ERROR`, `INVALID_JSON`, `INVALID_BODY`, `INVALID_UPLOAD`, `INVALID_URL`, `INVALID_RESET_CODE`, `INVALID_EMAIL_CODE` |
| 401 | `UNAUTHORIZED` (no token or not usable), `TOKEN_EXPIRED` (refresh it), `INVALID_CREDENTIALS`, `INVALID_REFRESH_TOKEN` |
| 403 | `FORBIDDEN`, `NOT_PURCHASED`, `ACCOUNT_BLOCKED` (only at sign-in) |
| 404 | `NOT_FOUND`, `ROUTE_NOT_FOUND` |
| 409 | `EMAIL_TAKEN`, `INSUFFICIENT_STOCK`, `QUANTITY_LIMIT`, `PRODUCT_UNAVAILABLE`, `CART_ITEM_MISSING`, `TOTAL_CHANGED`, `STOCK_CHANGED`, `IN_STOCK`, `TOO_MANY_PHOTOS`, `INVALID_STATUS_CHANGE`, `RETURN_NOT_POSSIBLE`, `IDEMPOTENCY_KEY_REUSED`, `ORDERS_IN_PROGRESS`, `EXPORT_TOO_LARGE`, `DISCOUNT_NOT_VALID`, `DISCOUNT_BELOW_MINIMUM`, `DISCOUNT_EXISTS` |
| 413 | `FILE_TOO_LARGE`, `BODY_TOO_LARGE` |
| 429 | `TOO_MANY_REQUESTS` |
| 500 | `INTERNAL_ERROR` |
| 503 | `NOT_READY`, `MAIL_UNAVAILABLE` |

### Rate limits

These routes answer 429 `TOO_MANY_REQUESTS` when one client asks too often. The `Retry-After` header holds the number of seconds to wait.

| Route | Limit |
|---|---|
| `/auth/login` | 10 failures in 15 minutes per email, 100 in total |
| `/auth/register` | 20 requests an hour |
| `/auth/password-reset/request` | 10 requests an hour |
| `/auth/password-reset/confirm` | 20 failures in 15 minutes |
| `/me/password`, `/me/email` and `/me/delete` together | 10 failures in 15 minutes per account |
| `/me/email` | 10 requests an hour |
| `/me/email/confirm` | 20 failures in 15 minutes |
| `/orders/lookup` and `/orders/lookup/cancel` together | 30 failures in 15 minutes |
| `/orders`, placing one without an account | 20 requests an hour |
| `/me/chat/messages`, sending | 20 requests a minute per account |
| `/admin/chats/:customerId/messages`, sending | 60 requests a minute per account |
| `/me/chat/events` | 30 requests a minute per account |
| `/admin/chats/events` | 30 requests a minute per account |

Limits without a "per" count per network address. Failures are answers with status 400 or higher; a success does not count.

### Request id

Every answer has an `X-Request-Id` header. The server writes the same id in its log, so quote it when reporting a problem.

### Caching

Answers about products and brands carry `Cache-Control: private, no-cache` and an `ETag`. A client may keep them, but has to ask each time with `If-None-Match`; when nothing changed the server answers 304 without a body. An HTTP client with a cache, such as OkHttp, does this by itself. Every other answer is `no-store`. Photos under `/uploads` never change and may be kept for a year.

### Pagination

List routes accept `page` (from 1, default 1) and `limit` (1 to 100, default 20) and answer:

```json
{
  "items": [],
  "pagination": { "page": 1, "limit": 20, "total": 0, "totalPages": 0 }
}
```

## Health

`GET /health` → 200 `{ "status": "ok" }` while the server runs.

`GET /ready` → 200 `{ "status": "ready" }` when the database answers too, 503 `NOT_READY` when it does not. While the server closes it takes no new connections, so both stop answering.

## Auth and profile

| Method and path | Access | Success |
|---|---|---|
| `POST /auth/register` | public | 201 Session |
| `POST /auth/login` | public | 200 Session |
| `POST /auth/refresh` | public | 200 Session |
| `POST /auth/logout` | public | 204 |
| `POST /auth/password-reset/request` | public | 204 |
| `POST /auth/password-reset/confirm` | public | 204 |
| `GET /me` | user | 200 User |
| `PATCH /me` | user | 200 User |
| `POST /me/password` | user | 204 |
| `POST /me/email` | user | 204 |
| `POST /me/email/confirm` | user | 200 User |
| `POST /me/delete` | user | 204 |

**User**

```json
{
  "id": "6b0c...",
  "email": "customer@example.com",
  "firstName": "An",
  "lastName": "Nguyen",
  "phone": "0912345678",
  "role": "customer",
  "createdAt": "2026-12-29T16:45:00.000Z"
}
```

`role` is `customer` or `admin`. Registration always creates a `customer`.

**Session**

```json
{
  "user": { "...": "User" },
  "accessToken": "eyJ...",
  "refreshToken": "f3a9...",
  "expiresIn": 3600
}
```

`expiresIn` is the life of the access token in seconds. When a request answers 401 `TOKEN_EXPIRED`, call `/auth/refresh` once and repeat it. A refresh token works once: each refresh returns a new pair, so store both. When the answer to a refresh got lost, the same token can be sent again within 30 seconds of its first use and gives another pair. Presenting a used token later than that ends the sign-in.

`POST /auth/register`

```json
{
  "email": "customer@example.com",
  "password": "at least 8",
  "firstName": "An",
  "lastName": "Nguyen",
  "phone": "0912345678"
}
```

- `email`: valid address, stored in lower case, unique → 409 `EMAIL_TAKEN`
- `password`: 8 to 50 characters
- `firstName`, `lastName`: 1 to 30 characters after trimming
- `phone`: a Vietnamese mobile number, `0` or `84` or `+84` then 9 digits, with a prefix that a network in Vietnam uses

`POST /auth/login` takes `{ "email", "password" }`. A wrong email and a wrong password give the same 401 `INVALID_CREDENTIALS`. The right password of an account that the shop blocked gives 403 `ACCOUNT_BLOCKED`.

`POST /auth/refresh` and `POST /auth/logout` take `{ "refreshToken" }`. Logout answers 204 even when the token is unknown.

A forgotten password takes two steps:

1. `POST /auth/password-reset/request` with `{ "email" }` mails a code of 8 digits. It answers 204 for an unknown address too, so tell the customer to look in the mailbox "if this address has an account". Asking again within a minute sends nothing new. A server without mail settings answers 503 `MAIL_UNAVAILABLE`; a development server writes the mail to its log instead.
2. `POST /auth/password-reset/confirm` with `{ "email", "code", "newPassword" }` sets the password and ends every sign-in of the account; sign in with the new password next. A code works once, for 15 minutes and at most 5 wrong tries. A wrong, old or used code and an unknown address all give 400 `INVALID_RESET_CODE`.

`PATCH /me` takes any of `firstName`, `lastName`, `phone`, at least one.

`POST /me/password` takes `{ "currentPassword", "newPassword" }`. A wrong current password gives 401 `INVALID_CREDENTIALS`. Every sign-in of the account ends, including this one: access tokens already issued stop working too.

The email is the sign-in name, so changing it takes two steps:

1. `POST /me/email` with `{ "email", "password" }` mails a code of 8 digits to the new address. A wrong password gives 401 `INVALID_CREDENTIALS`, an address that has an account 409 `EMAIL_TAKEN`. A second request within a minute gives 429 `TOO_MANY_REQUESTS`, without a `Retry-After` header. 503 `MAIL_UNAVAILABLE` means that the mail could not be sent; it can be tried again at once.
2. `POST /me/email/confirm` with `{ "code" }` changes the address. A code works once, for 15 minutes and at most 5 wrong tries; a wrong, old or used one gives 400 `INVALID_EMAIL_CODE`. The account stays signed in, and the old address gets a notice.

`POST /me/delete` takes `{ "password" }` and deletes the account for good, with its cart, addresses, favourites, stock alerts and reviews. Finished orders stay for the shop's sales figures, but without the account, recipient, phone, street, note and the customer's reason for cancelling: those become empty strings. The email can be registered again.

- wrong password → 401 `INVALID_CREDENTIALS`
- an order that is not yet `completed` or `cancelled`, or whose return is still open → 409 `ORDERS_IN_PROGRESS`
- an admin account → 403 `FORBIDDEN`

## Products and brands

| Method and path | Access | Success |
|---|---|---|
| `GET /products` | public | 200 page of ProductSummary |
| `GET /products/home` | public | 200 HomeSections |
| `GET /products/:id` | public | 200 Product |
| `GET /products/:id/related` | public | 200 `{ "items": [ProductSummary] }` |
| `GET /brands` | public | 200 `{ "items": [{ "name": "Xiaomi", "productCount": 4 }] }` |
| `GET /admin/products` | admin | 200 page of AdminProductSummary |
| `GET /admin/products/:id` | admin | 200 AdminProduct |
| `POST /admin/products` | admin | 201 AdminProduct |
| `PATCH /admin/products/:id` | admin | 200 AdminProduct |
| `GET /admin/products/:id/history` | admin | 200 page of ProductEvent |
| `PUT /admin/products/:id/image` | admin | 200 AdminProduct |
| `POST /admin/products/:id/photos` | admin | 201 AdminProduct |
| `DELETE /admin/products/:id/photos/:photoId` | admin | 204 |
| `DELETE /admin/products/:id` | admin | 204 |

**ProductSummary**

```json
{
  "id": "c1d2...",
  "name": "Sample Phone X",
  "brand": "Xiaomi",
  "price": 8990000,
  "originalPrice": 9990000,
  "stock": 25,
  "sold": 3,
  "rating": 4.3,
  "ratingCount": 3,
  "imageUrl": "/uploads/c1d2.webp"
}
```

`price` is what the customer pays. `originalPrice` is the price before a sale, to show struck through, and `null` when there is no sale.

`rating` is the average score from 1 to 5 with one decimal, `0` while nobody has rated the product. `ratingCount` is the number of reviews.

**Product** is ProductSummary plus `createdAt`, `updatedAt`, `specs`, `model`, `versionName`, `versions` and `photos`, the photos besides `imageUrl`, oldest first:

```json
{
  "model": "Demo Plus",
  "versionName": "128 GB",
  "versions": [
    { "id": "0a4f...", "versionName": "128 GB", "price": 8490000, "stock": 26, "imageUrl": "/uploads/1b2c.webp" },
    { "id": "77d1...", "versionName": "256 GB", "price": 9990000, "stock": 8, "imageUrl": "/uploads/5e6f.webp" }
  ],
  "photos": [{ "id": "4f0c...", "url": "/uploads/9a7e.webp" }],
  "specs": {
    "screenSize": "6.7 inch",
    "screenTechnology": "AMOLED",
    "screenFeature": "120 Hz",
    "rearCamera": "50 MP",
    "rearVideo": "4K 60 fps",
    "frontCamera": "16 MP",
    "frontVideo": "1080p 30 fps",
    "chipset": "Sample Chip 8",
    "ram": "8 GB",
    "rom": "256 GB",
    "battery": "5000 mAh",
    "charger": "67 W",
    "operatingSystem": "Android 16",
    "network": "5G",
    "wifi": "Wi-Fi 6",
    "bluetooth": "5.3",
    "gps": "GPS, GLONASS",
    "waterproof": "IP68",
    "audio": "Stereo"
  }
}
```

How the names map to the old Firestore fields: `stock` is `Quantity`, `brand` is `ProductionCompany`, `rating` is `SumRating`, `rearVideo` is `VideoRearCamera`, `frontVideo` is `VideoFrontCamera`, `battery` is `Pin`, `network` is `NetworkSupport`, `wifi` is `WifiProduct`, `audio` is `AudioTechnology`. The rest keep their name in camelCase.

`GET /products` query parameters, all optional and combined with AND:

| Name | Meaning |
|---|---|
| `q` | Text contained in the product name; letter case and Vietnamese accents do not matter |
| `brand` | Brand name, case ignored. `other` means every brand except iPhone, Samsung, Xiaomi and OPPO |
| `minPrice`, `maxPrice` | Price range in dong, both ends included; left empty it is no limit |
| `inStock` | `true` keeps only products with stock |
| `onSale` | `true` keeps only products with an `originalPrice` |
| `maxStock` | Keeps products with at most this many in stock |
| `sort` | `newest` (default), `price_asc`, `price_desc`, `best_selling`, `top_rated`, `name`, `stock_asc`. `top_rated` counts five more reviews of 3 stars for each phone, so that a single 5 does not beat hundreds of 4.8 |
| `page`, `limit` | See Pagination |

`GET /products/:id/related?limit=10` suggests phones that are in stock: the same brand first, then the nearest in price. `limit` is 1 to 20, default 10; there may be fewer.

`GET /products/home?limit=10` returns what the home screen shows in one request. `limit` is per section, 1 to 20, default 10. Sections come in this order; an empty one has an empty `items`. `key` is the value to pass as `brand` to open the full list; for `all`, leave `brand` out.

```json
{
  "sections": [
    { "key": "all", "items": [] },
    { "key": "iPhone", "items": [] },
    { "key": "Samsung", "items": [] },
    { "key": "Xiaomi", "items": [] },
    { "key": "OPPO", "items": [] },
    { "key": "other", "items": [] }
  ]
}
```

`versions` lists every version, the product itself too, from the cheapest up, and is empty when `model` is `null`. Each version is a product with its own price, stock, photos and reviews: to switch, load the product with that `id`, and put that `id` in the cart. Lists show each version as a product. Customers do not see hidden versions in `versions`; admins do.

**AdminProductSummary** and **AdminProduct** are ProductSummary and Product with one field more, `isHidden`. A hidden product is not on sale for now: customers do not find it anywhere, `GET /products/:id` answers 404 and it cannot be ordered. It keeps its photos, reviews and history, and comes back to the carts and favourites that held it once it is shown again.

`GET /admin/products` takes the parameters of `GET /products`, and `isHidden`: `true` for the hidden products only, `false` for the others only, both without it. `GET /admin/products/:id` also finds a hidden product, so an edit screen should load from here.

`POST /admin/products` accepts either a JSON body, or `multipart/form-data` with a text part `data` holding that same JSON and an optional file part `image`:

```json
{
  "name": "Sample Phone X",
  "brand": "Xiaomi",
  "price": 8990000,
  "stock": 25,
  "specs": { "screenSize": "6.7 inch" }
}
```

- `name` 1 to 150 characters, `brand` 1 to 50, `price` from 1 to 1000000000, `stock` from 0 to 100000
- `specs` and each field inside it are optional, at most 300 characters each; a missing one is stored as `""`
- `originalPrice` optional, higher than `price`. Send `null` to end a sale. A `price` raised to it or above ends the sale as well
- `isHidden` optional, `false` for a new product. Add one with `true` to finish it before customers see it
- `model` and `versionName` optional, 1 to 100 and 1 to 60 characters, both or neither. Products of one brand with the same `model` (upper and lower case count as equal) are versions of one phone. Send `null` for both to take a product out. Carts and orders show only `name`, so give each version its own, such as "Demo Plus 256 GB"
- `sold`, `rating` and `ratingCount` cannot be set by a client

`PATCH /admin/products/:id` takes the same fields, all optional, at least one. Inside `specs` only the fields sent are changed. Editing never resets `sold` or `rating`.

`GET /admin/products/:id/history` tells who added, changed or deleted a product, newest first, also after it was deleted. What orders take from the stock is not in it, nor are the photos besides the main one.

```json
{
  "at": "2026-12-29T16:45:00.000Z",
  "action": "changed",
  "name": "Lan Nguyễn",
  "changes": [{ "field": "price", "from": 12990000, "to": 11990000 }]
}
```

`action` is `created`, `changed` or `deleted`. `changes` is filled for `changed` only; a specification is called `specs.ram` and so on. `name` is `null` when the account is gone.

`stock` in a `PATCH` replaces the stored number, so an edit screen that was open while customers bought would put sold phones back on the shelf. Send `expectedStock`, the stock the screen loaded, next to `stock`: if the stored number is different by now, nothing is changed and the answer is 409 `STOCK_CHANGED`. Leave `stock` out when the admin did not touch it.

`PUT /admin/products/:id/image` is `multipart/form-data` with one file part `image`: JPEG, PNG or WebP, at most 5 MB. The type is checked from the file content, not from its name → 400 `INVALID_UPLOAD`. The new image gets a new URL, so image caches in the app never show the old one. Whatever was sent, the server keeps a WebP file of at most 1200 × 1200 pixels, turned upright and without camera data such as the place. A damaged file or one with more than 50 million pixels is refused with the same code.

`POST /admin/products/:id/photos` takes the same kind of file and adds it to `photos`, which holds at most 8 → 409 `TOO_MANY_PHOTOS`.

`DELETE /admin/products/:id` takes the product out of the shop for good: it leaves every list, is removed from all carts and `GET /products/:id` answers 404. To stop selling it for a while, send `isHidden` instead. Existing orders keep their own copy of its name, image and price.

## Reviews

| Method and path | Access | Success |
|---|---|---|
| `GET /products/:id/reviews` | public | 200 page of Review with `ratingCounts`, newest first |
| `GET /products/:id/reviews/me` | user | 200 `{ "canReview": true, "review": Review or null }` |
| `PUT /products/:id/reviews/me` | user | 200 Review |
| `DELETE /products/:id/reviews/me` | user | 204, also when there was no review |
| `GET /admin/reviews` | admin | 200 page of AdminReview, newest first |
| `PUT /admin/reviews/:id/reply` | admin | 200 AdminReview |
| `DELETE /admin/reviews/:id/reply` | admin | 204, also when there was no reply |
| `DELETE /admin/reviews/:id` | admin | 204 |

**Review**

```json
{
  "id": "e77a...",
  "rating": 5,
  "comment": "Fast delivery, good battery",
  "authorName": "An N.",
  "createdAt": "2026-12-29T16:45:00.000Z",
  "updatedAt": "2026-12-29T16:45:00.000Z",
  "reply": { "text": "Thank you, see you again", "at": "2026-12-29T17:10:00.000Z" }
}
```

`reply` is what the shop answered, `null` without an answer. **AdminReview** is Review with one field more, `"product": { "id", "name", "imageUrl" }`.

`GET /products/:id/reviews` takes `rating` (1 to 5) besides `page` and `limit`, to list only the reviews with that many stars. Next to `items` and `pagination` the answer has `"ratingCounts": { "1": 0, "2": 1, "3": 0, "4": 6, "5": 12 }`: how many customers gave each rating. The filter does not change these counts.

Only a customer with a `completed` order that contains the product may write one; `canReview` says so in advance, to show or hide the button. Otherwise → 403 `NOT_PURCHASED`. `PUT` takes `{ "rating", "comment" }`: `rating` is a whole number from 1 to 5, `comment` is optional and at most 500 characters. Each customer has one review per product, so sending it again replaces it and keeps its place in the list. `authorName` is the first name and the first letter of the family name; reviews never carry an account id or email.

`GET /admin/reviews` lists the reviews of every product that was not deleted, hidden ones included. Besides `rating`, `page` and `limit` it takes `product`, the id of one product, and `answered`: `false` for the reviews that wait for a reply, `true` for the others. A review that its customer changed after the reply waits again. `PUT /admin/reviews/:id/reply` takes `{ "text" }`, 1 to 500 characters, and replaces an earlier reply.

## Favourites

| Method and path | Access | Success |
|---|---|---|
| `GET /me/favourites` | user | 200 page of ProductSummary, last added first |
| `GET /me/favourites/ids` | user | 200 `{ "productIds": ["c1d2..."] }` |
| `PUT /me/favourites/:productId` | user | 204 |
| `DELETE /me/favourites/:productId` | user | 204 |

`PUT` and `DELETE` may be repeated without an error. `/ids` returns all of them at once, so a product list can fill in the hearts with a single request. A product that the shop has deleted drops out of both lists.

## Stock alerts

| Method and path | Access | Success |
|---|---|---|
| `GET /me/stock-alerts` | user | 200 `{ "productIds": ["c1d2..."] }`, last added first |
| `PUT /me/stock-alerts/:productId` | user | 204 |
| `DELETE /me/stock-alerts/:productId` | user | 204 |

For the button "tell me when it is back" on a sold-out phone. The server looks every five minutes for phones that are back, sends one mail to everybody who waits and forgets the alert. The mail reserves nothing. A phone that is in stock → 409 `IN_STOCK`. `PUT` and `DELETE` may be repeated. A phone that is hidden or deleted drops out of the list, and a hidden one returns with its alerts. A server without a mail server in its settings sends nothing.

## Cart

| Method and path | Access | Success |
|---|---|---|
| `GET /cart` | user | 200 Cart |
| `POST /cart/items` | user | 200 Cart |
| `PUT /cart/items/:productId` | user | 200 Cart |
| `DELETE /cart/items/:productId` | user | 200 Cart |
| `DELETE /cart` | user | 200 Cart |

**Cart**

```json
{
  "items": [
    {
      "product": { "...": "ProductSummary" },
      "quantity": 2,
      "lineTotal": 17980000,
      "available": true
    }
  ],
  "totalQuantity": 2,
  "subtotal": 17980000
}
```

`available` is `false` when the stock has fallen below `quantity`; checkout would refuse that line. `subtotal` covers every line. For a subset the customer ticked, add up `lineTotal` or ask `/orders/quote`.

`POST /cart/items` takes `{ "productId", "quantity" }` and **adds** to what the cart already holds. `PUT` takes `{ "quantity" }` and **sets** it. Quantity is a whole number from 1; one product may reach 10 in a cart → 409 `QUANTITY_LIMIT`; it may not pass the stock → 409 `INSUFFICIENT_STOCK`. `PUT` and `DELETE` on a product that is not in the cart give 404.

## Addresses

| Method and path | Access | Success |
|---|---|---|
| `GET /addresses` | user | 200 `{ "items": [Address] }`, default first |
| `POST /addresses` | user | 201 Address |
| `PATCH /addresses/:id` | user | 200 Address |
| `DELETE /addresses/:id` | user | 204 |

**Address**

```json
{
  "id": "a1b2...",
  "label": "Home",
  "street": "12 Example Street",
  "ward": "Ward 1",
  "district": "District 1",
  "city": "TP. Hồ Chí Minh",
  "isDefault": true
}
```

`street`, `ward`, `district` are required, 1 to 100 characters (`addressNumber`, `wards`, `district` in Firestore). `label` defaults to `Home`, at most 30. `city` defaults to `TP. Hồ Chí Minh`, the only city the app delivers to today, at most 100. The first address becomes the default; setting `isDefault: true` moves the mark. `isDefault: false` is refused with 400: make another address the default instead. Deleting the default passes the mark to the most recent remaining address. An account can hold 20 addresses → 409 `QUANTITY_LIMIT`.

## Checkout and customer orders

| Method and path | Access | Success |
|---|---|---|
| `POST /orders/quote` | public or user | 200 Quote |
| `POST /orders` | public or user | 201 Order |
| `POST /orders/lookup` | public | 200 Order |
| `POST /orders/lookup/cancel` | public | 200 Order |
| `GET /orders` | user | 200 page of OrderSummary |
| `GET /orders/:id` | user | 200 Order |
| `POST /orders/:id/cancel` | user | 200 Order |
| `PATCH /orders/:id/delivery` | user | 200 Order |
| `POST /orders/:id/confirm-received` | user | 200 Order |
| `POST /orders/:id/return` | user | 200 Order |

As in the app, a visitor can order without an account. Send the token when there is one: that is what ties the order to the customer. A token that is present but expired gives 401 instead of quietly creating a guest order.

**What to buy**, in both `quote` and `orders`, is exactly one of:

- `"items": [{ "productId": "...", "quantity": 1 }]`: buy now, no cart involved. Up to 10 of one product signed in, up to 5 as a guest → 409 `QUANTITY_LIMIT`. A product may appear once in the list, which holds at most 50
- `"cartProductIds": ["..."]`: the ticked cart lines, quantities taken from the server's cart. Needs a token. An id that is not in the cart → 409 `CART_ITEM_MISSING`

`POST /orders/quote` answers with the numbers for the payment screen, without creating anything:

```json
{
  "items": [
    { "product": { "...": "ProductSummary" }, "quantity": 2, "lineTotal": 17980000, "available": true }
  ],
  "subtotal": 17980000,
  "discountCode": null,
  "discount": 0,
  "shippingFee": 30000,
  "total": 18010000
}
```

Both also take an optional `"discountCode": "TET2027"`, in capitals or not. It lowers the price of the goods, not the shipping fee: `total` is `subtotal - discount + shippingFee`. A code that does not exist, is switched off, has ended or is used up → 409 `DISCOUNT_NOT_VALID`; goods for less than the code asks → 409 `DISCOUNT_BELOW_MINIMUM`. Nothing is ordered then, and the app can ask for a quote without the code. Cancelling an order gives the use back.

`POST /orders`

```json
{
  "cartProductIds": ["c1d2..."],
  "recipientName": "Nguyen An",
  "phone": "0912345678",
  "shippingAddress": {
    "street": "12 Example Street",
    "ward": "Ward 1",
    "district": "District 1",
    "city": "TP. Hồ Chí Minh"
  },
  "note": "Call before delivery",
  "paymentMethod": "cod",
  "saveAddress": true,
  "expectedTotal": 18010000
}
```

- `recipientName` 1 to 100 characters; `phone` as in registration; address fields as in Addresses, `city` optional
- `note` optional, at most 500 characters
- `paymentMethod`: `cod` (default) or `mock_card`, see Payment
- `saveAddress` optional: also makes this address the customer's default, saving it first if it is new. Ignored for guests
- `expectedTotal` optional: the total the customer saw. If the server computes another one → 409 `TOTAL_CHANGED`, and nothing is created. Ask for a new quote and show it

The server reads prices and stock itself inside one transaction, takes the stock, writes the order and its lines, and removes the bought lines from the cart. Either all of it happens or none. Too little stock → 409 `INSUFFICIENT_STOCK` with one entry in `details` per product, `field` being the product id. A deleted product → 409 `PRODUCT_UNAVAILABLE`.

**Repeating a request.** Send an `Idempotency-Key` header, 8 to 100 characters, for example a UUID made when the checkout screen opens. If the connection drops before the answer arrives, send the same request with the same key again: the answer is the order that was already placed, and no stock is taken twice. An order that failed does not use up its key. Keys never expire, and each account has its own; guests share one set, which is why the key should be random.

The same key with a different order → 409 `IDEMPOTENCY_KEY_REUSED`, with the code of the order that was placed in `details` (`field` is `code`). `expectedTotal` is not compared. After a dropped connection, repeat the `POST` itself before asking for a new quote, because the bought lines may already have left the cart.

**Order**

```json
{
  "id": "9f8e...",
  "code": "GP-7K3M9QXA",
  "isGuest": false,
  "status": "pending",
  "cancelledBy": null,
  "cancelReason": null,
  "recipientName": "Nguyen An",
  "phone": "0912345678",
  "shippingAddress": { "street": "...", "ward": "...", "district": "...", "city": "..." },
  "note": "Call before delivery",
  "items": [
    {
      "productId": "c1d2...",
      "name": "Sample Phone X",
      "imageUrl": "/uploads/c1d2.webp",
      "unitPrice": 8990000,
      "quantity": 2,
      "lineTotal": 17980000
    }
  ],
  "itemCount": 2,
  "subtotal": 17980000,
  "discountCode": null,
  "discount": 0,
  "shippingFee": 30000,
  "total": 18010000,
  "payment": { "method": "cod", "status": "unpaid", "reference": null },
  "allowedActions": ["cancel", "change_delivery"],
  "return": null,
  "createdAt": "2026-12-29T16:45:00.000Z",
  "confirmedAt": null,
  "shippedAt": null,
  "deliveredAt": null,
  "completedAt": null,
  "cancelledAt": null
}
```

`itemCount` is the number of phones, not of lines. Names, images and prices are copies taken when the order was placed.

**OrderSummary** is Order without `items`, `shippingAddress` and `note`.

### Status flow

| `status` | Text in the app | Moves to |
|---|---|---|
| `pending` | Chờ xác nhận | `confirmed`, `cancelled` |
| `confirmed` | Chờ giao hàng | `shipping`, `cancelled` |
| `shipping` | Đang giao hàng | `delivered` (order of an account), `completed` (guest order), `cancelled` |
| `delivered` | Đã giao cho khách | `completed`, `cancelled` (admin only) |
| `completed` | Thành công | final |
| `cancelled` | `Quản lý hủy` when `cancelledBy` is `admin`, `Khách hàng hủy` when it is `customer` | final |

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> confirmed
  confirmed --> shipping
  shipping --> delivered: account
  shipping --> completed: guest
  delivered --> completed
  pending --> cancelled
  confirmed --> cancelled
  shipping --> cancelled
  delivered --> cancelled: admin only
```

Any other move → 409 `INVALID_STATUS_CHANGE`. A guest order has no `delivered` step, because a guest cannot confirm the delivery; its `deliveredAt` equals its `completedAt`. Cancelling puts the stock back. `sold` goes up when the goods reach the customer and goes back down if a delivered order is cancelled.

A customer with an account gets a mail (in Vietnamese) when the order is received, when it becomes `shipping`, when the shop cancels it, and when it answers a return or gives the money back. Guests get none, and a server without `SMTP_URL` sends none. With `SHOP_EMAIL` set, the shop gets a mail when an order comes in, when its customer cancels it, and when a customer asks to send one back.

`allowedActions` lists what the caller may do with the order right now, so the app does not need its own copy of these rules. For a customer: `cancel`, `change_delivery`, `confirm_received`, `request_return`. For an admin: `cancel`, `change_delivery`, `advance`, `accept_return`, `reject_return`, `refund_return`. For a guest, in the answers to `POST /orders` and `lookup`: `cancel_by_lookup`. `lookup` of an order that belongs to an account offers nothing.

`GET /orders` returns the caller's own orders, newest first. Filters: `status` (one status), or `group` for the tabs of the app: `active` (everything not finished), `completed`, `cancelled`. Plus `page`, `limit`.

`GET /orders/:id`, `cancel`, `delivery` and `confirm-received` answer 404 for an order of somebody else.

`POST /orders/:id/cancel` takes `{ "reason" }`, 10 to 500 characters after trimming. Allowed for the customer while the order is `pending`, `confirmed` or `shipping`.

`PATCH /orders/:id/delivery` corrects a wrong phone number or address: any of `recipientName`, `phone`, `shippingAddress` (complete, it replaces the old one) and `note`. Allowed for the customer while the order is `pending` and for an admin, under `/admin/orders`, also while it is `confirmed`; later → 409 `INVALID_STATUS_CHANGE`. The address book stays as it is.

`POST /orders/:id/confirm-received` has no body. Allowed when the order is `delivered`; it becomes `completed`. A customer who never confirms leaves nothing open: the server completes an order seven days after the delivery (setting `COMPLETE_ORDERS_AFTER_DAYS`, 0 turns it off).

`POST /orders/lookup` takes `{ "code", "phone" }` and is how a guest finds an order again. Both must match, otherwise 404. `0912345678`, `84912345678` and `+84912345678` count as the same number.

`POST /orders/lookup/cancel` takes `{ "code", "phone", "reason" }` and cancels a guest order, under the same rule as `cancel`. An order of an account → 404: its owner signs in and uses `cancel`.

### Payment

No real payment takes place anywhere in this project.

| `method` | Behaviour |
|---|---|
| `cod` | `unpaid`, then `paid` when the order is `completed` |
| `mock_card` | A stand-in for a card gateway. It never fails, takes no card data, and is `paid` at once with a `reference` that starts with `MOCK-`. Cancelling sets `refunded` |

### Returns

A customer with an account can ask to send a whole order back, once, within seven days of `deliveredAt` (setting `RETURN_DAYS`; 0 turns returns off). `POST /orders/:id/return` takes `{ "reason" }`, 10 to 500 characters. The order must be `delivered` or `completed`; a `delivered` one becomes `completed`, because asking to send it back says that it arrived. The order then stays `completed`, and `return` in Order tells how far the return is:

```json
{
  "status": "requested",
  "reason": "The screen flickers all day",
  "answer": null,
  "requestedAt": "2026-12-30T01:00:00.000Z",
  "decidedAt": null,
  "refundedAt": null
}
```

| `return.status` | Meaning | Moves to |
|---|---|---|
| `requested` | The shop has to answer | `accepted`, `rejected` |
| `accepted` | The customer sends the phones back | `refunded` |
| `rejected` | The shop said no, with the reason in `answer` | final |
| `refunded` | The phones came back and the money was returned | final |

A request too late, a second one, or a step that does not fit → 409 `RETURN_NOT_POSSIBLE`. A guest has to call the shop.

## Admin orders

| Method and path | Access | Success |
|---|---|---|
| `GET /admin/orders` | admin | 200 page of AdminOrderSummary |
| `GET /admin/orders/export` | admin | 200, a CSV file |
| `GET /admin/orders/:id` | admin | 200 AdminOrder |
| `POST /admin/orders/:id/advance` | admin | 200 AdminOrder |
| `POST /admin/orders/:id/cancel` | admin | 200 AdminOrder |
| `PATCH /admin/orders/:id/delivery` | admin | 200 AdminOrder |
| `POST /admin/orders/:id/return/accept` | admin | 200 AdminOrder |
| `POST /admin/orders/:id/return/reject` | admin | 200 AdminOrder |
| `POST /admin/orders/:id/return/refund` | admin | 200 AdminOrder |

`AdminOrder` and `AdminOrderSummary` are Order and OrderSummary plus:

```json
{
  "customer": { "id": "6b0c...", "email": "customer@example.com", "firstName": "An", "lastName": "Nguyen" },
  "nextStatus": "confirmed"
}
```

`customer` is `null` for a guest order and for the order of a deleted account. `nextStatus` is where `advance` would take the order, or `null` when it is finished.

`AdminOrder` also has `history`, every step of the order from the oldest to the newest:

```json
[
  { "status": "pending", "at": "2026-12-30T01:00:00.000Z", "by": "guest", "name": null },
  { "status": "confirmed", "at": "2026-12-30T01:20:00.000Z", "by": "admin", "name": "Demo Admin" }
]
```

`by` is `customer`, `guest` or `admin`, and `name` the name of that account, `null` for a guest or a deleted account. Both are `null` when the server completed the order by itself, and on orders older than this feature where it was not recorded.

`deliveryChange` is the last correction of the delivery details, such as `{ "at": "2026-12-30T01:10:00.000Z", "by": "customer" }`, with `by` being `customer` or `admin`, and `null` when there was none. It tells the shop that a label printed before that moment is out of date.

`GET /admin/orders` lists orders of all customers and guests together. Query parameters, all optional and combined with AND:

| Name | Meaning |
|---|---|
| `status`, `group` | As in `GET /orders` |
| `q` | Part of the order code, recipient name or phone; the name with or without accents |
| `customer` | `registered` for customers with an account, `guest` for those without, or the id of one customer |
| `returnStatus` | `requested`, `accepted`, `rejected` or `refunded`: orders whose return is there |
| `from`, `to` | Days in Vietnam, `YYYY-MM-DD`, both included, from 2000 to 2100, compared with `createdAt` |
| `sort` | `newest` (default), `oldest`, `highest_total` |
| `page`, `limit` | See Pagination |

`GET /admin/orders/export` takes the same parameters except `page` and `limit`, and answers with `orders.csv` (`text/csv`, UTF-8) in place of JSON: one row per order, with Vietnamese column names, times in Vietnam and amounts in dong. It opens in Excel and Google Sheets. Text that a spreadsheet would run as a formula gets a `'` in front. More than 5,000 matching orders → 409 `EXPORT_TOO_LARGE`; choose fewer days with `from` and `to`. The file holds names, phone numbers and addresses, so keep it as safe as the database.

`POST /admin/orders/:id/advance` takes `{ "from": "pending" }`, the status shown on the screen, and moves the order one step. If the order is no longer in that status, because someone else moved it or the button was pressed twice → 409 `INVALID_STATUS_CHANGE`, and nothing changes. An admin may also advance `delivered` to `completed` when a customer never confirms.

`POST /admin/orders/:id/cancel` takes `{ "reason" }`, 10 to 500 characters. Allowed in every status except `completed` and `cancelled`.

`POST /admin/orders/:id/return/accept` has no body. `POST /admin/orders/:id/return/reject` takes `{ "reason" }`, 10 to 500 characters, which the customer reads. `POST /admin/orders/:id/return/refund` takes `{ "restock": true }`, or `false` for phones that cannot be sold again; it sets the payment to `refunded` and lowers `sold`. The server moves no money: the shop pays it back itself and then calls this.

## Admin discounts

| Method and path | Access | Success |
|---|---|---|
| `GET /admin/discounts` | admin | 200 page of Discount |
| `POST /admin/discounts` | admin | 201 Discount |
| `PATCH /admin/discounts/:code` | admin | 200 Discount |

**Discount**

```json
{
  "code": "TET2027",
  "kind": "percent",
  "value": 10,
  "maxAmount": 500000,
  "minSubtotal": 3000000,
  "startsOn": "2027-01-20",
  "endsOn": "2027-02-10",
  "maxUses": 100,
  "oncePerCustomer": false,
  "isActive": true,
  "timesUsed": 0,
  "createdAt": "2026-12-29T16:45:00.000Z"
}
```

`GET /admin/discounts` lists the codes, newest first. `isActive=true` or `isActive=false` keeps one half; `page` and `limit` as in Pagination.

`POST /admin/discounts` takes the same fields without `timesUsed` and `createdAt`:

- `code` 3 to 20 letters, digits or dashes, saved in capitals. Taken → 409 `DISCOUNT_EXISTS`
- `kind` and `value`: `percent` with 1 to 100, or `amount` with dong
- `maxAmount`, optional and only for `percent`: the most the code takes off
- `minSubtotal`, default 0: what the goods have to cost at least
- `startsOn`, `endsOn`, optional: days in Vietnam, `YYYY-MM-DD`, both included, from 2000 to 2100
- `maxUses`, optional: how many orders may use it, all customers together
- `oncePerCustomer`, default `false`: each account can use it for one order; a cancelled order does not count. Guests cannot use such a code, because one cannot be told apart from another. In both cases quote and order answer 409 `DISCOUNT_NOT_VALID`, so send the access token with the quote too
- `isActive`, default `true`

`PATCH /admin/discounts/:code` changes any of the limits and `isActive`; `null` takes a limit away. `code`, `kind` and `value` stay as they were announced. A code cannot be deleted, only switched off. Orders that already used it keep their price.

## Admin customers

| Method and path | Access | Success |
|---|---|---|
| `GET /admin/customers` | admin | 200 page of Customer |
| `GET /admin/customers/:id` | admin | 200 Customer |
| `POST /admin/customers/:id/block` | admin | 200 Customer |
| `POST /admin/customers/:id/unblock` | admin | 200 Customer |

**Customer**

```json
{
  "id": "6b0c...",
  "email": "customer@example.com",
  "firstName": "An",
  "lastName": "Nguyen",
  "phone": "0912345678",
  "createdAt": "2026-12-29T16:45:00.000Z",
  "orderCount": 4,
  "totalSpent": 12020000,
  "isBlocked": false
}
```

`orderCount` counts every order, cancelled ones too. `totalSpent` adds up the `total` of `completed` orders whose money was not given back. Admin accounts are not customers and never appear.

`GET /admin/customers` takes `q` (part of the name, email or phone; the name in either order, with or without accents), `sort` (`newest` by default, or `top_spending`), `isBlocked` (`true` or `false`; both without it), `page` and `limit`. The orders of one customer are `GET /admin/orders?customer=<id>`.

Blocking signs the customer out everywhere: the next request with an old token gives 401, and so does the refresh. Signing in then gives 403 `ACCOUNT_BLOCKED`. Orders already placed go on, and the shop can cancel them. Blocking closes the account only; the same person can still order as a guest. Both calls may be repeated.

## Support chat

Each customer has one conversation with the shop. All of the staff share it.

| Method and path | Access | Success |
|---|---|---|
| `GET /me/chat/messages` | user | 200 ChatMessages |
| `POST /me/chat/messages` | user | 201 ChatMessage |
| `GET /me/chat/events` | user | 200 stream of ChatMessage |
| `GET /admin/chats` | admin | 200 page of Chat |
| `GET /admin/chats/events` | admin | 200 stream of ChatMessage |
| `GET /admin/chats/:customerId/messages` | admin | 200 ChatMessages |
| `POST /admin/chats/:customerId/messages` | admin | 201 ChatMessage |
| `POST /admin/chats/:customerId/read` | admin | 204 |

**ChatMessage**

```json
{
  "id": 41,
  "customerId": "6b0c...",
  "sender": "customer",
  "text": "Is the 256 GB version in stock?",
  "createdAt": "2026-12-29T16:45:00.000Z"
}
```

`id` is a whole number here. A later message always has a higher one, across all conversations, so sort by it and not by the time. `sender` is `customer` or `staff`; which colleague answered is not told.

**ChatMessages** is `{ "items": [ChatMessage], "hasMore": false }`, oldest first.

- Without a place: the latest `limit` messages (1 to 100, default 30)
- `before=<id>`: the ones just before it, for scrolling back
- `after=<id>`: the ones just after it, for what was missed

`hasMore` says whether there are more in the direction that was asked for.

**Sending** takes `{ "text", "clientId" }`. `text` has 1 to 1000 characters after trimming. `clientId` has 8 to 100 characters, made up once per message, such as a UUID. Sent again with the same `clientId`, for example because the answer got lost, the message is not saved twice: the first one comes back. Another text under a used `clientId` gives 409 `IDEMPOTENCY_KEY_REUSED`.

The routes under `/me/chat` are for customers; an admin gets 403 `FORBIDDEN`. Under `/admin/chats` an unknown customer gives 404, and staff can write to a customer who never wrote.

**Chat**

```json
{
  "customer": { "id": "6b0c...", "firstName": "An", "lastName": "Nguyen", "email": "customer@example.com" },
  "lastMessage": { "id": 41, "customerId": "6b0c...", "sender": "customer", "text": "...", "createdAt": "..." },
  "unreadCount": 2
}
```

`GET /admin/chats` has the conversation with the latest message first and takes `unread` (`true` or `false`; both without it), `page` and `limit`. `unreadCount` counts what the customer wrote after the last message that the staff marked as read. `POST /admin/chats/:customerId/read` with `{ "upTo": 41 }` marks everything up to that message; it never goes back.

### New messages as they come

The two `events` routes answer with [server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html) and stay open:

```text
: connected

event: message
id: 41
data: {"id":41,"customerId":"6b0c...","sender":"customer","text":"...","createdAt":"..."}

: ping
```

A customer hears both sides of their own conversation, on every device, their own messages included. An admin hears all conversations. What a client has to do:

1. Open the stream, and when it is open ask for `after=<last known id>` until `hasMore` is false. The stream does not repeat what was missed, and `Last-Event-ID` is ignored.
2. Drop a message whose `id` it already has: one that arrives in between comes both ways.
3. A line comes at least every 25 seconds. After 60 seconds of silence take the connection for dead.
4. When it ends, for whatever reason, connect again, waiting longer after each failure. The server ends a stream when the access token expires, the account is blocked, the server stops, or the account opens more than 5 at once (the oldest one goes). A 401 on the way back is handled like any other.

## Admin statistics

| Method and path | Access | Success |
|---|---|---|
| `GET /admin/stats` | admin | 200 Stats |
| `GET /admin/stats/sales` | admin | 200 SalesReport |

**Stats**

```json
{
  "ordersByStatus": {
    "pending": 3, "confirmed": 1, "shipping": 0, "delivered": 0, "completed": 12, "cancelled": 2
  },
  "revenueToday": 8020000,
  "revenueMonth": 96480000,
  "salesByDay": [{ "day": "2026-12-24", "orders": 2, "revenue": 15040000 }],
  "lowStock": [],
  "lowStockTotal": 0,
  "openReturns": { "requested": 1, "accepted": 0 }
}
```

Revenue is the `total` of `completed` orders whose money was not given back, shipping fee included, counted on the day the order was completed. Days and months are those of Vietnam (UTC+7). `salesByDay` always has seven entries, oldest first, today last; days without sales are 0.

`lowStock` holds up to 10 ProductSummary with 5 or fewer in stock, the fewest first, and `lowStockTotal` how many there are in all. The full list is `GET /products?maxStock=5&sort=stock_asc`.

`openReturns` counts the returns that wait for the shop: `requested` for an answer, `accepted` for the phones and the refund. `GET /admin/orders?returnStatus=requested` lists them.

**SalesReport**, for the query `?from=2026-12-01&to=2026-12-31`. Both days are required and included, from 2000 to 2100, and a report spans at most 366 days.

```json
{
  "from": "2026-12-01",
  "to": "2026-12-31",
  "orders": 12,
  "revenue": 96480000,
  "days": [{ "day": "2026-12-01", "orders": 2, "revenue": 15040000 }],
  "topProducts": [
    { "productId": "c1d2...", "name": "Lumo A1", "quantity": 7, "amount": 55930000 }
  ]
}
```

`orders`, `revenue` and `days` count as in Stats, with one entry in `days` for every day asked for. `topProducts` holds up to 10 products of those orders, most pieces first, under their name of today, deleted ones included. `amount` is quantity × price paid, before discount codes and without shipping, so the amounts do not add up to `revenue`.
