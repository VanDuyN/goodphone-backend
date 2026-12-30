# Good Phone backend

[![CI](https://github.com/VanDuyN/goodphone-backend/actions/workflows/ci.yml/badge.svg)](https://github.com/VanDuyN/goodphone-backend/actions/workflows/ci.yml)

REST API for [Good Phone](https://github.com/VanDuyN/Good_Phone), an Android phone-shop app written in Java. The app used to read and write Firebase straight from its screens, so prices, stock and the admin role were all decided on the phone. This server takes over those decisions.

Node.js 22 or newer, TypeScript, Express 5, Drizzle and SQLite. No other service is needed to run it.

## What it does

**Customers**

- Register, sign in, edit the profile, change the email address with a mailed code, change or reset the password, sign out, delete the account
- Browse and search products by name (with or without Vietnamese accents), brand, price and stock, and switch between the storage and colour versions of a phone
- Keep a cart, favourites and up to 20 delivery addresses
- Order from the cart or with "buy now", with an account or as a guest, and lower the price with a discount code
- Follow an order, correct its address or cancel it while it is still pending, confirm that it arrived, ask to send it back within seven days; guests look up and cancel theirs with the order code and phone number
- Rate and review a phone they received
- Get a mail when a sold-out phone is back
- Write to the shop in a support chat, where answers appear at once

**Admins**

- Add, edit, hide and delete products, with several photos and a price before a sale; see who changed what
- Make discount codes with a period, a lowest order value and a number of uses, if wanted for one order per customer
- Move orders through their steps or cancel them with a reason, and see who did each step; cancelled stock goes back on the shelf
- Answer requests to send an order back and note the refund, which leaves the sales figures
- Download the orders as a CSV file for a spreadsheet
- Look up customers, with their number of orders and what they spent, and block an account
- Get a mail about new orders, orders cancelled by the customer and returns, once `SHOP_EMAIL` is set in `.env`
- See orders per status, revenue, the best sellers of any period, and products that are running out
- See the reviews that wait for an answer, answer or remove them
- Answer customers in the support chat, with the unread conversations marked

**Not included:** there is no payment gateway (`mock_card` only simulates one), and nothing sends push notifications. Mail for a forgotten password and about orders goes through any SMTP server you name in `.env`; until then the development server writes it to its log.

## Run it

```bash
npm ci
npm run setup   # writes .env with a new JWT_SECRET
npm run seed    # demo products, orders and two accounts
npm run dev     # http://localhost:4000
```

Check it with `curl http://localhost:4000/health`. When something does not work, see [`docs/TROUBLESHOOTING.md`](docs/TROUBLESHOOTING.md), which also explains backups.

The two demo accounts, one admin and one customer, are the `SEED_*` values in [`.env.example`](.env.example). They are meant for a local database only, and `npm run seed` refuses to run in production. The product pictures are drawn by the seed script.

| Command | Does |
|---|---|
| `npm run setup` | Creates `.env` from `.env.example` with a new secret; keeps what is already there |
| `npm run dev` | Starts the server and restarts it on changes |
| `npm run build`, `npm start` | Compiles to `dist/` and runs that |
| `npm test` | Runs the tests, each file on its own in-memory database |
| `npm run test:coverage` | The same, and fails when too little of `src` is reached; the details go to `coverage/` |
| `npm run lint`, `npm run typecheck` | ESLint, Prettier and the TypeScript compiler |
| `npm run smoke` | Calls the endpoints of a running, seeded server with curl |
| `npm run bench` | Times the read routes in memory with 5,000 products and 100,000 orders |
| `npm run create-admin` | Creates the first admin of a real installation |
| `npm run backup` | Copies the database and the photos to a new folder in `backups/`, also while the server runs |
| `npm run clean-uploads` | Lists the photos that no product or order shows; `npm run clean-uploads -- --delete` removes them. It refuses when the database never had a product |

## Run it in Docker

```bash
npm run setup                  # or write a JWT_SECRET into .env yourself
docker compose up --build -d   # http://localhost:4000
docker compose exec -e ADMIN_EMAIL=... -e ADMIN_PASSWORD=... -e ADMIN_PHONE=... api node dist/create-admin.js
```

This runs in production mode, so the shop starts empty and `npm run seed` is not in the image. The database and the photos are in the `data` volume and survive an update. The port is open to this computer only: put a reverse proxy with HTTPS in front of it and set `TRUST_PROXY=1`.

## Connect the Android app

The `dev` builds of the app already point at `http://10.0.2.2:4000/`, which is how the Android emulator reaches the computer it runs on. Start the server, then run the app.

A real phone connected by USB can use the same server through adb, without changing any setting of the app:

```bash
adb reverse tcp:4000 tcp:4000
./gradlew installDevDebug -Pgoodphone.apiBaseUrl=http://localhost:4000/
```

Image URLs in the answers are paths such as `/uploads/abc.webp`, so they work with either address.

## How it is built

```
src/
  server.ts        starts and stops the process
  app.ts           the HTTP pipeline
  container.ts     builds the services and hands them to each other
  config.ts        reads and checks the environment
  cli/             commands run by hand
  db/              connection, table definitions and migrations
  middleware/      sign-in checks, uploads, error answers
  lib/             small helpers without business rules
  modules/<name>/  routes → service → repository, one folder per subject
```

- **Routes** check the input with zod and pick the guard. **Services** hold the rules. **Repositories** hold the queries, written with Drizzle.
- The role is read from the database on every request, never from what the app claims.
- Checkout runs in one transaction: prices come from the database, stock is checked and taken, the cart is emptied. Two buyers cannot both get the last phone.
- Sending the same order twice with one `Idempotency-Key`, as a phone does after losing its connection, places it once.
- Order lines keep the name and price of the moment of purchase, so later edits do not change old orders.
- Password guessing, order lookups and guest orders are rate limited per client.
- Passwords are hashed with scrypt. Refresh tokens are stored as hashes, change at every use, and reusing an old one after more than 30 seconds signs that device out.

While the server runs, <http://localhost:4000/docs> shows every route, lets you try it, and links the OpenAPI file at `/docs/openapi.json`. It is made from the schemas that check the requests, and in the tests every answer is compared with it.

The full contract, with the rules behind the fields and error codes, is in [`docs/API.md`](docs/API.md). The rules behind the structure are in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), the tables are in [`docs/DATA-MODEL.md`](docs/DATA-MODEL.md), and what is still missing is in [`docs/ROADMAP.md`](docs/ROADMAP.md). [`CHANGELOG.md`](CHANGELOG.md) lists what changed.

## Put it on a server

Set `NODE_ENV=production` and a random `JWT_SECRET` of at least 32 characters; the server does not start without one. Then:

```bash
npm ci && npm run build
ADMIN_EMAIL=... ADMIN_PASSWORD=... ADMIN_PHONE=... npm run create-admin
npm start
```

The server writes one JSON line per request to its standard output, with the id that the client got in `X-Request-Id`. A web page that should call the API from a browser has to be named in `CORS_ORIGINS`.

The data lives in `DATABASE_PATH` and `UPLOAD_DIR`. Put a reverse proxy with HTTPS in front, because release builds of the app only accept `https`, and set `TRUST_PROXY=1` so that the rate limits see the address of the client instead of the proxy's. SQLite means one server process on one machine, which suits a single shop.
