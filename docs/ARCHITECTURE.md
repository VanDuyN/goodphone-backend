# Architecture

A **modular monolith**: one process and one database, split into modules by business subject, each
module layered the same way inside. This page holds the rules. How far the code has come with each of
them is tracked in [ROADMAP.md](ROADMAP.md).

## Các kiến trúc đã xét

Architectures considered, for an API of about 80 endpoints, one developer and one SQLite file.

| Candidate                                                                     | What it is                                                                                 | Strength                                                                                     | Cost here                                                                                                             | Decision                                                                                                                 |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| [Layers at the top level][layers] (`routes/`, `services/`, `repositories/`)   | Presentation, domain and data code in three folders                                        | Simple, and each layer can be thought about alone                                            | One feature is spread over three folders; the same article advises domain modules on top once a layer grows large     | Only **inside** a module                                                                                                 |
| [Modular monolith][monolith]                                                  | One deployable program made of modules with explicit boundaries                            | Boundaries can be learned and moved cheaply; no network between parts, one transaction works | Nothing stops a careless import, so the boundary has to be checked by a tool                                          | **Chosen**: the top level is one folder per subject, and a lint rule guards it                                           |
| [Hexagonal, ports and adapters][hexagonal]                                    | The application talks through ports; HTTP, database and tests are interchangeable adapters | Runs without its real devices                                                                | An interface per device with one implementation each. Tests already run on a real in-memory SQLite, which is faster to trust than a fake | Partly: storage, transactions and configuration are **passed in**, but as concrete types without a port interface        |
| [Clean Architecture][clean]                                                   | Entities and use cases in the middle, every dependency points inwards                      | Business rules know no framework                                                             | A class and an input/output model per use case; most of the 45 endpoints are a few lines                              | The dependency rule is kept (routes → service → repository, never back). Use-case classes and entity mapping are skipped |
| [Node.js best practices][nodebp], sections 1 and 2                            | Components by business subject, three tiers inside, web objects kept in the web tier       | Concrete advice for this runtime, on errors and configuration too                            | None that matters                                                                                                     | **Followed**: 1.1, 1.2, 1.4, 2.2, 2.4 and 2.5                                                                            |
| [Express's own documentation][express]                                        | States that Express makes no assumption about structure                                    | Freedom                                                                                      | No help with the choice; its [production guide][expressprod] does recommend Pino over `console.log`                   | Nothing to adopt for structure                                                                                           |

**Layers that are skipped on purpose:** no controller between route and service (a handler here is
"parse, call, answer"), no repository interfaces (one implementation), no use-case classes, no
dependency-injection library (constructors and one file are enough).

[layers]: https://martinfowler.com/bliki/PresentationDomainDataLayering.html
[monolith]: https://martinfowler.com/bliki/MonolithFirst.html
[hexagonal]: https://alistair.cockburn.us/hexagonal-architecture/
[clean]: https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html
[nodebp]: https://github.com/goldbergyoni/nodebestpractices
[express]: https://expressjs.com/en/starter/faq.html
[expressprod]: https://expressjs.com/en/advanced/best-practice-performance.html

## Stack

One choice per concern, and the reason. Versions were checked against Node 24 before choosing. What is
not in the code yet is marked in [ROADMAP.md](ROADMAP.md).

| Concern            | Choice                                        | Why, and what was turned down                                                                                                                                                                       |
| ------------------ | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP               | Express 5                                     | Passes rejected promises to the error handler, small, known to every reader                                                                                                                         |
| Database           | SQLite through better-sqlite3                 | One file to run and back up, and synchronous calls, so a transaction cannot be interrupted by another request                                                                                        |
| Queries            | Drizzle ORM                                   | Typed rows and columns while staying close to SQL, and it keeps the synchronous transactions. Kysely is asynchronous only, Prisma brings a schema language and a generated client                     |
| Migrations         | Numbered SQL in `db/migrations.ts`            | A reviewer reads exactly what runs; applied numbers are kept in `schema_migrations`. A test compares the result with the Drizzle schema, so drizzle-kit is not needed                                |
| Validation         | Zod 4                                         | One schema gives the check, the TypeScript type and the OpenAPI description                                                                                                                         |
| API description    | zod-to-openapi, Swagger UI at `/docs`         | Generated from the schemas that validate. Scalar loads its page from a CDN, Swagger UI is served locally                                                                                            |
| Logging            | pino and pino-http                            | JSON lines with a request id, recommended by the Express production guide. A list says what is written, so private data does not have to be hidden afterwards                                                                                                       |
| Mail | nodemailer, over SMTP | Any mail service speaks SMTP, so choosing or changing one is a line in `.env`. The rest of the source only knows a function `sendMail`. Mails about orders go through a table first (`mail-queue`, the transactional outbox pattern): they are saved with the change they tell about and sent afterwards |
| Live chat | Server-sent events, written by `middleware/event-stream.ts` | Only the way to the phone has to be live: a message is sent with a normal `POST`, so the guards, schemas, rate limits and errors of every other route apply. WebSocket would need another library here, a second way to sign in and a protocol of our own on top. OkHttp reads both. Asking every few seconds is simpler still, but late, and costs a request each time |
| Compression | compression | The middleware of the Express team. A server in front could do it too, but the project has none |
| Photos | sharp | One size for lists and pages keeps the API simple. It is compiled code, like better-sqlite3, and comes ready for macOS, Linux and Windows. Several sizes would only pay off with much larger pages |
| HTTP protection    | helmet, cors, express-rate-limit              | The usual answer to each; CORS stays closed until an origin is named                                                                                                                                |
| Configuration      | Zod over `process.env`                        | A missing or weak value stops the start with a readable list                                                                                                                                        |
| Tests              | Vitest and supertest, on in-memory SQLite     | Tests go through HTTP and real SQL, so no mocks have to be believed                                                                                                                                 |
| Style and rules    | TypeScript strict, ESLint, Prettier           | The import rules on this page are checked by ESLint, not by memory                                                                                                                                  |
| Shipping           | Dockerfile, compose, GitHub Actions           | The same steps everywhere; nothing here depends on one hosting company                                                                                                                              |

## Folders

```text
src/
  server.ts       starts the process: configuration, container, listening, shutdown
  app.ts          the HTTP pipeline: middleware, then the routers of the modules
  container.ts    the composition root: the only place that builds repositories and services
  config.ts       the only file that reads environment variables
  cli/            commands run by hand, on the same container; `src/<command>.ts` starts each one
  db/             connection, transactions, schema and migrations
  middleware/     Express middleware shared by modules
  lib/            helpers that know nothing about phones, orders or any other module
  modules/<name>/ one business subject each
```

## Inside a module

| File                          | Job                                                                | May import                                                                      |
| ----------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| `routes.ts`                   | Guard, parse the input with a schema, call one service method, set the status | Express, `middleware`, own `schemas`, `presenter` and `service`                 |
| `schemas.ts`                  | Zod schemas of what comes in and goes out, and the types made from them | zod, `lib`, another module's `index`                                            |
| `service.ts`                  | Rules, ownership checks, transactions, errors                      | own files except `routes`, `lib`, another module's `index`; types only from `db` |
| `repository.ts`               | Queries, nothing else                                              | `db`, `lib`, own `schemas`, another module's `index` for types                  |
| `presenter.ts`                | Turns a row into the JSON of the API                               | own row types, `lib`, another module's `index`                                  |
| `openapi.ts` | Says about each route who may call it, what it takes and answers, and its error codes | `schemas.ts`, `lib`, another module's `index` |
| `index.ts`                    | What other modules may use. Everything else is private             | own files                                                                       |
| `orders/checkout.ts` | `CheckoutService`: from chosen phones to a saved order. `OrderService` has the rest of its life | as `service.ts` |
| `orders/returns.ts` | `ReturnService`: sending a delivered order back, from the request to the refund | as `service.ts` |
| `chat/hub.ts` | `ChatHub`: the open connections, and who may hear which message. In memory, which is enough for one process; with several, they would have to tell each other | own `schemas` |
| others, such as `status.ts`   | Pure rules of the subject, without input or output                 | `lib`                                                                           |

A file that would be empty is left out. `lib` imports only packages and `lib`. No module imports
`app`, `container` or `config` as a value.

**Module boundary.** A module reaches another one through its `index.ts` and there through the
service, never the repository. A repository writes only to the tables of its own module; it may join
other tables to read. Modules must not depend on each other in a circle.

An arrow means "uses". The modules `addresses`, `auth`, `discounts`, `mail-queue` and `one-time-codes` use no
other one.

```mermaid
flowchart LR
  account --> auth
  account --> mail-queue
  account --> one-time-codes
  account --> orders
  account --> reviews
  cart --> products
  chat --> auth
  chat --> customers
  customers --> auth
  favourites --> products
  orders --> addresses
  orders --> auth
  orders --> cart
  orders --> discounts
  orders --> mail-queue
  orders --> products
  password-reset --> auth
  password-reset --> one-time-codes
  products --> auth
  reviews --> products
  stats --> orders
  stats --> products
  stock-alerts --> mail-queue
  stock-alerts --> products
```

ESLint checks the imports, file by file (`eslint.config.js`). Circles, table owners, the shape of a module
and this drawing need several files at once and are checked by `tests/architecture.test.ts`.

## Where things live

| Concern          | Place                                                                                                                             |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Validation       | `routes.ts`, with the schemas of the module, before the service is called. A service trusts the shape of its input               |
| Authentication   | `middleware/auth.ts` (`optionalUser`, `requireUser`, `requireAdmin`), named on the route                                          |
| Authorization    | By role on the route. By ownership in the service, which answers 404 for somebody else's data                                    |
| Transactions     | The service, through the injected `transact` function. Repositories never open one                                            |
| Errors           | Services throw `ApiError` with a code from the table in `lib/errors.ts`; `middleware/errors.ts` alone turns errors into responses |
| Configuration    | `config.ts` checks everything at startup; services receive the values they need                                                   |
| Passwords, dates, search text | `lib`                                                                                                                |

Every error has one shape: `{ "error": { "code", "message", "details"? } }`.

## Wiring

`createContainer({ config, db })` builds the repositories, then the services, passing each what it
needs through its constructor. A class never builds its own dependencies. The server, the tests, the
seed and the commands all use this container, so they run the same code.

## Naming

- Folders are plural nouns, `kebab-case`: `orders`. Classes are `OrderService`, `OrderRepository`.
- Schemas end in `Schema`, their types in `Input` (body) or `Query` (query string).
- Presenters are `toOrder`, `toOrderSummary`. Private checks that throw are `requireOwn`.
- Routers are functions: `orderRoutes(orders, guards)`, and `adminOrderRoutes` for `/admin`.
- An identifier says what a thing is, a comment says why.

## Adding a module

1. Add a migration with the next number in `src/db/migrations.ts`. Never edit one that is merged.
   Describe the table in `src/db/schema.ts`; a test compares the two.
2. Create `src/modules/<name>/` with `schemas.ts`, `repository.ts`, `service.ts`, `routes.ts` and `openapi.ts`, and
   `index.ts` only when another module needs something from it.
3. Build the repository and the service in `src/container.ts` and mount the router in `src/app.ts`.
   Add its `openapi.ts` to `src/openapi.ts`.
4. Describe every endpoint in `docs/API.md`. Tests fail when the routes, that file and the OpenAPI
   description differ, or when an answer does not match its description.
5. Add tests under `tests/modules/<name>/`, calling the API the way the app does.
6. Run `npm run typecheck`, `npm run lint` and `npm test`.

## A chat message from tap to screen

The database is the truth, the stream only saves waiting. A message that finds nobody connected is
not lost: a client that connects asks for everything after the last message it has.

```mermaid
sequenceDiagram
  participant Customer
  participant Chat
  participant Staff
  Staff->>Chat: GET /admin/chats/events (stays open)
  Customer->>Chat: POST /me/chat/messages with a clientId
  Chat->>Chat: clientId seen before? Then answer with that message
  Chat->>Chat: Save it, and note it as the last of the conversation
  Chat--)Staff: event with the message
  Chat-->>Customer: 201 with the message
  Note over Chat,Staff: Before each event the token is checked again
```

## An order from tap to mail

What happens when the app sends `POST /orders`. Everything between the two notes is one
transaction: it happens completely or not at all.

```mermaid
sequenceDiagram
  participant App
  participant Orders
  participant Others as Cart, products, discounts
  participant Mails as Mail queue
  App->>Orders: POST /orders with an Idempotency-Key
  Note over Orders,Mails: Transaction begins
  Orders->>Orders: Key seen before? Then answer with that order
  Orders->>Others: Read lines and prices from the database
  Orders->>Others: Take the stock, count the discount
  Orders->>Orders: Save order, lines and first step of the history
  Orders->>Mails: Save the mail
  Orders->>Others: Take the ordered lines out of the cart
  Note over Orders,Mails: Transaction ends
  Orders-->>App: 201 with the order
  Mails--)Mails: Send, and try again for a day if that fails
```
