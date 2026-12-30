import { sql } from 'drizzle-orm';
import { integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/*
 * The tables as the migrations leave them, for typed queries. A change starts with a migration;
 * tests/db/schema.test.ts fails while the two differ. Checks, references and indexes are only written
 * down in the migrations. Properties are named like their columns.
 */

export const users = sqliteTable('users', {
  id: text().primaryKey(),
  email: text().notNull(),
  password_hash: text().notNull(),
  first_name: text().notNull(),
  last_name: text().notNull(),
  phone: text().notNull(),
  role: text({ enum: ['customer', 'admin'] }).notNull(),
  token_version: integer().notNull().default(0),
  created_at: text().notNull(),
  updated_at: text().notNull(),
  blocked_at: text(),
});

export const refreshTokens = sqliteTable('refresh_tokens', {
  token_hash: text().primaryKey(),
  user_id: text().notNull(),
  family_id: text().notNull(),
  expires_at: text().notNull(),
  used_at: text(),
});

export const oneTimeCodes = sqliteTable(
  'one_time_codes',
  {
    user_id: text().notNull(),
    purpose: text({ enum: ['password-reset', 'email-change'] }).notNull(),
    sent_to: text().notNull(),
    code_hash: text().notNull(),
    attempts: integer().notNull().default(0),
    created_at: text().notNull(),
    expires_at: text().notNull(),
  },
  (table) => [primaryKey({ columns: [table.user_id, table.purpose] })],
);

export const products = sqliteTable('products', {
  id: text().primaryKey(),
  name: text().notNull(),
  name_search: text().notNull(),
  brand: text().notNull(),
  price: integer().notNull(),
  stock: integer().notNull(),
  sold: integer().notNull().default(0),
  rating: real().notNull().default(0),
  image_url: text(),
  specs: text().notNull(),
  created_at: text().notNull(),
  updated_at: text().notNull(),
  deleted_at: text(),
  rating_count: integer().notNull().default(0),
  original_price: integer(),
  is_hidden: integer({ mode: 'boolean' }).notNull().default(false),
  model: text(),
  version_name: text(),
});

export const cartItems = sqliteTable(
  'cart_items',
  {
    user_id: text().notNull(),
    product_id: text().notNull(),
    quantity: integer().notNull(),
    added_at: text().notNull(),
  },
  (table) => [primaryKey({ columns: [table.user_id, table.product_id] })],
);

export const addresses = sqliteTable('addresses', {
  id: text().primaryKey(),
  user_id: text().notNull(),
  label: text().notNull(),
  street: text().notNull(),
  ward: text().notNull(),
  district: text().notNull(),
  city: text().notNull(),
  is_default: integer().$type<0 | 1>().notNull(),
  created_at: text().notNull(),
});

const orderStatus = {
  enum: ['pending', 'confirmed', 'shipping', 'delivered', 'completed', 'cancelled'],
} as const;

export const orders = sqliteTable('orders', {
  id: text().primaryKey(),
  code: text().notNull(),
  user_id: text(),
  status: text(orderStatus).notNull(),
  cancelled_by: text({ enum: ['customer', 'admin'] }),
  cancel_reason: text(),
  recipient_name: text().notNull(),
  recipient_search: text().notNull(),
  phone: text().notNull(),
  street: text().notNull(),
  ward: text().notNull(),
  district: text().notNull(),
  city: text().notNull(),
  note: text().notNull(),
  subtotal: integer().notNull(),
  shipping_fee: integer().notNull(),
  payment_method: text({ enum: ['cod', 'mock_card'] }).notNull(),
  payment_status: text({ enum: ['unpaid', 'paid', 'refunded'] }).notNull(),
  payment_reference: text(),
  created_at: text().notNull(),
  confirmed_at: text(),
  shipped_at: text(),
  delivered_at: text(),
  completed_at: text(),
  cancelled_at: text(),
  /** What the app sent to recognise a repeated request, and a hash of that request. */
  request_key: text(),
  request_hash: text(),
  discount: integer().notNull().default(0),
  discount_code: text(),
  total: integer()
    .notNull()
    .generatedAlwaysAs(sql`subtotal - discount + shipping_fee`),
  /** The last correction of recipient, phone, address or note. */
  delivery_changed_at: text(),
  delivery_changed_by: text({ enum: ['customer', 'admin'] }),
  return_status: text({ enum: ['requested', 'accepted', 'rejected', 'refunded'] }),
  return_reason: text(),
  /** Why the shop said no. */
  return_answer: text(),
  return_requested_at: text(),
  return_decided_at: text(),
  refunded_at: text(),
});

export const orderItems = sqliteTable(
  'order_items',
  {
    order_id: text().notNull(),
    product_id: text().notNull(),
    position: integer().notNull(),
    name: text().notNull(),
    image_url: text(),
    unit_price: integer().notNull(),
    quantity: integer().notNull(),
  },
  (table) => [primaryKey({ columns: [table.order_id, table.product_id] })],
);

export const orderEvents = sqliteTable(
  'order_events',
  {
    order_id: text().notNull(),
    position: integer().notNull(),
    status: text(orderStatus).notNull(),
    /** Null when it is not known, on orders older than the history. */
    actor: text({ enum: ['customer', 'guest', 'admin'] }),
    user_id: text(),
    created_at: text().notNull(),
  },
  (table) => [primaryKey({ columns: [table.order_id, table.position] })],
);

export const reviews = sqliteTable('reviews', {
  id: text().primaryKey(),
  product_id: text().notNull(),
  user_id: text().notNull(),
  rating: integer().notNull(),
  comment: text().notNull(),
  created_at: text().notNull(),
  updated_at: text().notNull(),
  reply: text(),
  replied_at: text(),
});

export const productPhotos = sqliteTable('product_photos', {
  id: text().primaryKey(),
  product_id: text().notNull(),
  url: text().notNull(),
  added_at: text().notNull(),
});

export const favourites = sqliteTable(
  'favourites',
  {
    user_id: text().notNull(),
    product_id: text().notNull(),
    added_at: text().notNull(),
  },
  (table) => [primaryKey({ columns: [table.user_id, table.product_id] })],
);

export const stockAlerts = sqliteTable(
  'stock_alerts',
  {
    user_id: text().notNull(),
    product_id: text().notNull(),
    added_at: text().notNull(),
  },
  (table) => [primaryKey({ columns: [table.user_id, table.product_id] })],
);

export const discounts = sqliteTable('discounts', {
  code: text().primaryKey(),
  kind: text({ enum: ['percent', 'amount'] }).notNull(),
  value: integer().notNull(),
  max_amount: integer(),
  min_subtotal: integer().notNull(),
  starts_on: text(),
  ends_on: text(),
  max_uses: integer(),
  times_used: integer().notNull().default(0),
  is_active: integer({ mode: 'boolean' }).notNull(),
  created_at: text().notNull(),
  once_per_customer: integer({ mode: 'boolean' }).notNull().default(false),
});

export const mails = sqliteTable('mails', {
  id: text().primaryKey(),
  /** Null for a mail to the shop. */
  user_id: text(),
  recipient: text().notNull(),
  subject: text().notNull(),
  body: text().notNull(),
  tries: integer().notNull().default(0),
  try_at: text().notNull(),
  created_at: text().notNull(),
});

export const productEvents = sqliteTable('product_events', {
  id: integer().primaryKey(),
  product_id: text().notNull(),
  user_id: text(),
  action: text({ enum: ['created', 'changed', 'deleted'] }).notNull(),
  /** JSON: a list of `{ field, from, to }`. */
  changes: text().notNull(),
  created_at: text().notNull(),
});

export const chatMessages = sqliteTable('chat_messages', {
  id: integer().primaryKey({ autoIncrement: true }),
  customer_id: text().notNull(),
  sender: text({ enum: ['customer', 'staff'] }).notNull(),
  staff_id: text(),
  text: text().notNull(),
  client_id: text().notNull(),
  created_at: text().notNull(),
});

export const chats = sqliteTable('chats', {
  customer_id: text().primaryKey(),
  last_message_id: integer().notNull(),
  staff_read_id: integer().notNull().default(0),
});
