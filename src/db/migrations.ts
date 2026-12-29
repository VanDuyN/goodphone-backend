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
];
