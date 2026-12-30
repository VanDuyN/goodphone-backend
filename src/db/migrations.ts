export interface Migration {
  id: number;
  name: string;
  sql: string;
}

/**
 * Applied in order, each exactly once. Never edit a migration that has been
 * merged: add a new one, so existing databases can move forward.
 */
export const migrations: Migration[] = [
  {
    id: 1,
    name: 'users_and_sessions',
    sql: `
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        first_name TEXT NOT NULL,
        last_name TEXT NOT NULL,
        phone TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('customer', 'admin')),
        token_version INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT;

      CREATE TABLE refresh_tokens (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        family_id TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        used_at TEXT
      ) STRICT;
      CREATE INDEX refresh_tokens_user ON refresh_tokens(user_id);
      CREATE INDEX refresh_tokens_family ON refresh_tokens(family_id);
    `,
  },
  {
    id: 2,
    name: 'products',
    sql: `
      CREATE TABLE products (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        name_search TEXT NOT NULL,
        brand TEXT NOT NULL COLLATE NOCASE,
        price INTEGER NOT NULL CHECK (price > 0),
        stock INTEGER NOT NULL CHECK (stock >= 0),
        sold INTEGER NOT NULL DEFAULT 0 CHECK (sold >= 0),
        rating REAL NOT NULL DEFAULT 0,
        image_url TEXT,
        specs TEXT NOT NULL CHECK (json_valid(specs)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      ) STRICT;
      CREATE INDEX products_newest ON products(created_at DESC, id) WHERE deleted_at IS NULL;
      CREATE INDEX products_brand ON products(brand, created_at DESC) WHERE deleted_at IS NULL;
    `,
  },
  {
    id: 3,
    name: 'cart',
    sql: `
      CREATE TABLE cart_items (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 10),
        added_at TEXT NOT NULL,
        PRIMARY KEY (user_id, product_id)
      ) STRICT, WITHOUT ROWID;
      CREATE INDEX cart_items_product ON cart_items(product_id);
    `,
  },
  {
    id: 4,
    name: 'addresses',
    sql: `
      CREATE TABLE addresses (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        label TEXT NOT NULL,
        street TEXT NOT NULL,
        ward TEXT NOT NULL,
        district TEXT NOT NULL,
        city TEXT NOT NULL,
        is_default INTEGER NOT NULL CHECK (is_default IN (0, 1)),
        created_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX addresses_user ON addresses(user_id);
      CREATE UNIQUE INDEX addresses_one_default ON addresses(user_id) WHERE is_default = 1;
    `,
  },
  {
    id: 5,
    name: 'orders',
    sql: `
      CREATE TABLE orders (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        user_id TEXT REFERENCES users(id),
        status TEXT NOT NULL CHECK (status IN
          ('pending', 'confirmed', 'shipping', 'delivered', 'completed', 'cancelled')),
        cancelled_by TEXT CHECK (cancelled_by IN ('customer', 'admin')),
        cancel_reason TEXT,
        recipient_name TEXT NOT NULL,
        recipient_search TEXT NOT NULL,
        phone TEXT NOT NULL,
        street TEXT NOT NULL,
        ward TEXT NOT NULL,
        district TEXT NOT NULL,
        city TEXT NOT NULL,
        note TEXT NOT NULL,
        subtotal INTEGER NOT NULL,
        shipping_fee INTEGER NOT NULL,
        total INTEGER NOT NULL CHECK (total = subtotal + shipping_fee),
        payment_method TEXT NOT NULL CHECK (payment_method IN ('cod', 'mock_card')),
        payment_status TEXT NOT NULL CHECK (payment_status IN ('unpaid', 'paid', 'refunded')),
        payment_reference TEXT,
        created_at TEXT NOT NULL,
        confirmed_at TEXT,
        shipped_at TEXT,
        delivered_at TEXT,
        completed_at TEXT,
        cancelled_at TEXT,
        CHECK ((status = 'cancelled') = (cancelled_by IS NOT NULL))
      ) STRICT;
      CREATE INDEX orders_user ON orders(user_id, created_at DESC);
      CREATE INDEX orders_newest ON orders(created_at DESC, id);
      CREATE INDEX orders_status ON orders(status, created_at DESC);

      CREATE TABLE order_items (
        order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        product_id TEXT NOT NULL REFERENCES products(id),
        position INTEGER NOT NULL,
        name TEXT NOT NULL,
        image_url TEXT,
        unit_price INTEGER NOT NULL,
        quantity INTEGER NOT NULL CHECK (quantity > 0),
        PRIMARY KEY (order_id, product_id)
      ) STRICT, WITHOUT ROWID;
      CREATE INDEX order_items_product ON order_items(product_id);
    `,
  },
  {
    id: 6,
    name: 'reviews',
    sql: `
      CREATE TABLE reviews (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL REFERENCES products(id),
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
        comment TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (product_id, user_id)
      ) STRICT;
      CREATE INDEX reviews_newest ON reviews(product_id, created_at DESC, id);
      ALTER TABLE products ADD COLUMN rating_count INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    id: 7,
    name: 'favourites',
    sql: `
      CREATE TABLE favourites (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        product_id TEXT NOT NULL REFERENCES products(id),
        added_at TEXT NOT NULL,
        PRIMARY KEY (user_id, product_id)
      ) STRICT, WITHOUT ROWID;
    `,
  },
  {
    id: 8,
    name: 'completed_orders_index',
    sql: `
      CREATE INDEX orders_completed ON orders(completed_at) WHERE status = 'completed';
    `,
  },
  {
    id: 9,
    name: 'order_request_keys',
    sql: `
      ALTER TABLE orders ADD COLUMN request_key TEXT;
      ALTER TABLE orders ADD COLUMN request_hash TEXT;
      CREATE UNIQUE INDEX orders_request_key ON orders(COALESCE(user_id, ''), request_key)
        WHERE request_key IS NOT NULL;
    `,
  },
  {
    id: 10,
    name: 'order_events',
    sql: `
      CREATE TABLE order_events (
        order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        status TEXT NOT NULL,
        actor TEXT CHECK (actor IN ('customer', 'guest', 'admin')),
        user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (order_id, position)
      ) STRICT, WITHOUT ROWID;
      CREATE INDEX order_events_user ON order_events(user_id);

      -- For orders from before this table: what their dates tell. NULL is an unknown actor.
      INSERT INTO order_events (order_id, position, status, actor, user_id, created_at)
      SELECT id, ROW_NUMBER() OVER (PARTITION BY id ORDER BY step), status, actor,
             CASE actor WHEN 'customer' THEN user_id END, at
      FROM (
        SELECT id, user_id, 1 AS step, 'pending' AS status, created_at AS at,
               IIF(user_id IS NULL, 'guest', 'customer') AS actor FROM orders
        UNION ALL
        SELECT id, user_id, 2, 'confirmed', confirmed_at, 'admin' FROM orders
        UNION ALL
        SELECT id, user_id, 3, 'shipping', shipped_at, 'admin' FROM orders
        UNION ALL
        SELECT id, user_id, 4, 'delivered', delivered_at, 'admin' FROM orders
        WHERE user_id IS NOT NULL
        UNION ALL
        SELECT id, user_id, 5, 'completed', completed_at, IIF(user_id IS NULL, 'admin', NULL)
        FROM orders
        UNION ALL
        SELECT id, user_id, 6, 'cancelled', cancelled_at, cancelled_by FROM orders
      )
      WHERE at IS NOT NULL;
    `,
  },
  {
    id: 11,
    name: 'password resets',
    sql: `
      CREATE TABLE password_resets (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        code_hash TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      ) STRICT;
    `,
  },
  {
    id: 12,
    name: 'spending per customer',
    // Holds all that the customer list adds up, so that it does not have to read the orders.
    sql: 'CREATE INDEX orders_spending ON orders(user_id, status, total);',
  },
  {
    id: 13,
    name: 'more photos per product',
    // The main photo stays in products.image_url, so lists need no join.
    sql: `
      CREATE TABLE product_photos (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        url TEXT NOT NULL UNIQUE,
        added_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX product_photos_product ON product_photos(product_id);
    `,
  },
  {
    id: 14,
    name: 'price before a sale',
    sql: 'ALTER TABLE products ADD COLUMN original_price INTEGER CHECK (original_price > price);',
  },
  {
    id: 15,
    name: 'discount codes',
    // The total was checked to be the goods plus the fee. Now it is worked out by SQLite, so that it
    // cannot disagree with its parts; a stored column cannot get another check without a new table.
    sql: `
      CREATE TABLE discounts (
        code TEXT PRIMARY KEY CHECK (code = UPPER(code)),
        kind TEXT NOT NULL CHECK (kind IN ('percent', 'amount')),
        value INTEGER NOT NULL CHECK (value > 0 AND (kind = 'amount' OR value <= 100)),
        max_amount INTEGER CHECK (max_amount IS NULL OR (max_amount > 0 AND kind = 'percent')),
        min_subtotal INTEGER NOT NULL CHECK (min_subtotal >= 0),
        starts_on TEXT,
        ends_on TEXT CHECK (ends_on >= starts_on),
        max_uses INTEGER CHECK (max_uses > 0),
        times_used INTEGER NOT NULL DEFAULT 0 CHECK (times_used >= 0),
        is_active INTEGER NOT NULL CHECK (is_active IN (0, 1)),
        created_at TEXT NOT NULL
      ) STRICT;

      ALTER TABLE orders ADD COLUMN discount INTEGER NOT NULL DEFAULT 0
        CHECK (discount BETWEEN 0 AND subtotal);
      ALTER TABLE orders ADD COLUMN discount_code TEXT REFERENCES discounts(code);
      DROP INDEX orders_spending;
      ALTER TABLE orders DROP COLUMN total;
      ALTER TABLE orders ADD COLUMN total INTEGER NOT NULL
        GENERATED ALWAYS AS (subtotal - discount + shipping_fee) VIRTUAL;
      CREATE INDEX orders_spending ON orders(user_id, status, total);
    `,
  },
  {
    id: 16,
    name: 'mail queue',
    sql: `
      CREATE TABLE mails (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        recipient TEXT NOT NULL,
        subject TEXT NOT NULL,
        body TEXT NOT NULL,
        tries INTEGER NOT NULL DEFAULT 0,
        try_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX mails_due ON mails(try_at, created_at);
      CREATE INDEX mails_user ON mails(user_id);
    `,
  },
  {
    id: 17,
    name: 'product history',
    sql: `
      CREATE TABLE product_events (
        id INTEGER PRIMARY KEY,
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        action TEXT NOT NULL CHECK (action IN ('created', 'changed', 'deleted')),
        changes TEXT NOT NULL CHECK (json_valid(changes)),
        created_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX product_events_product ON product_events(product_id, id);
      CREATE INDEX product_events_user ON product_events(user_id);
    `,
  },
  {
    id: 18,
    name: 'one-time codes for more than passwords',
    sql: `
      CREATE TABLE one_time_codes (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        purpose TEXT NOT NULL,
        sent_to TEXT NOT NULL,
        code_hash TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        PRIMARY KEY (user_id, purpose)
      ) STRICT, WITHOUT ROWID;
      INSERT INTO one_time_codes
        SELECT r.user_id, 'password-reset', u.email, r.code_hash, r.attempts, r.created_at, r.expires_at
        FROM password_resets r JOIN users u ON u.id = r.user_id;
      DROP TABLE password_resets;
    `,
  },
  {
    id: 19,
    name: 'hidden products',
    sql: `
      ALTER TABLE products ADD COLUMN is_hidden INTEGER NOT NULL DEFAULT 0 CHECK (is_hidden IN (0, 1));
      DROP INDEX products_newest;
      DROP INDEX products_brand;
      CREATE INDEX products_newest ON products(created_at DESC, id)
        WHERE deleted_at IS NULL AND is_hidden = 0;
      CREATE INDEX products_brand ON products(brand, created_at DESC)
        WHERE deleted_at IS NULL AND is_hidden = 0;
    `,
  },
  {
    id: 20,
    name: 'replies to reviews',
    sql: `
      ALTER TABLE reviews ADD COLUMN reply TEXT;
      ALTER TABLE reviews ADD COLUMN replied_at TEXT;
      CREATE INDEX reviews_of_the_shop ON reviews(created_at DESC, id);
    `,
  },
  {
    id: 21,
    name: 'blocked customers',
    sql: 'ALTER TABLE users ADD COLUMN blocked_at TEXT;',
  },
  {
    id: 22,
    name: 'stock alerts',
    sql: `
      CREATE TABLE stock_alerts (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        product_id TEXT NOT NULL REFERENCES products(id),
        added_at TEXT NOT NULL,
        PRIMARY KEY (user_id, product_id)
      ) STRICT, WITHOUT ROWID;
    `,
  },
  {
    id: 23,
    name: 'versions of a phone',
    sql: `
      ALTER TABLE products ADD COLUMN model TEXT COLLATE NOCASE;
      ALTER TABLE products ADD COLUMN version_name TEXT;
      CREATE INDEX products_by_model ON products(model) WHERE model IS NOT NULL;
    `,
  },
  {
    id: 24,
    name: 'trace of a corrected delivery',
    sql: `
      ALTER TABLE orders ADD COLUMN delivery_changed_at TEXT;
      ALTER TABLE orders ADD COLUMN delivery_changed_by TEXT
        CHECK (delivery_changed_by IN ('customer', 'admin'));
    `,
  },
  {
    id: 25,
    name: 'returned orders',
    sql: `
      ALTER TABLE orders ADD COLUMN return_status TEXT
        CHECK (return_status IN ('requested', 'accepted', 'rejected', 'refunded'));
      ALTER TABLE orders ADD COLUMN return_reason TEXT;
      ALTER TABLE orders ADD COLUMN return_answer TEXT;
      ALTER TABLE orders ADD COLUMN return_requested_at TEXT;
      ALTER TABLE orders ADD COLUMN return_decided_at TEXT;
      ALTER TABLE orders ADD COLUMN refunded_at TEXT;
      CREATE INDEX orders_by_return ON orders(return_status) WHERE return_status IS NOT NULL;
    `,
  },
  {
    id: 26,
    name: 'mails to the shop',
    // SQLite cannot drop NOT NULL from a column, so the table is built again.
    sql: `
      CREATE TABLE mails_new (
        id TEXT PRIMARY KEY,
        user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
        recipient TEXT NOT NULL,
        subject TEXT NOT NULL,
        body TEXT NOT NULL,
        tries INTEGER NOT NULL DEFAULT 0,
        try_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT;
      INSERT INTO mails_new SELECT * FROM mails;
      DROP TABLE mails;
      ALTER TABLE mails_new RENAME TO mails;
      CREATE INDEX mails_due ON mails(try_at, created_at);
      CREATE INDEX mails_user ON mails(user_id);
    `,
  },
  {
    id: 27,
    name: 'discount codes for one order per customer',
    sql: `
      ALTER TABLE discounts ADD COLUMN once_per_customer INTEGER NOT NULL DEFAULT 0
        CHECK (once_per_customer IN (0, 1));
    `,
  },
  {
    id: 28,
    name: 'support chat',
    // AUTOINCREMENT never uses a number twice, so "everything after 41" stays a safe question.
    sql: `
      CREATE TABLE chat_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        customer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        sender TEXT NOT NULL CHECK (sender IN ('customer', 'staff')),
        staff_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        text TEXT NOT NULL,
        client_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (customer_id, sender, client_id)
      ) STRICT;
      CREATE INDEX chat_messages_customer ON chat_messages(customer_id, id);
      CREATE INDEX chat_messages_staff ON chat_messages(staff_id);

      CREATE TABLE chats (
        customer_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        last_message_id INTEGER NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
        staff_read_id INTEGER NOT NULL DEFAULT 0
      ) STRICT;
      CREATE INDEX chats_last_message ON chats(last_message_id);
    `,
  },
];
