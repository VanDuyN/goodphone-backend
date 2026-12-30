import { and, asc, desc, eq, getTableColumns, gt, lt, sql } from 'drizzle-orm';
import type { Queries } from '../../db/index.js';
import { chatMessages, chats, users } from '../../db/schema.js';
import { countRows, perRow } from '../../db/sql.js';
import { offsetOf } from '../../lib/pagination.js';
import type { ListChatsQuery, ListMessagesQuery } from './schemas.js';

export type ChatMessageRow = typeof chatMessages.$inferSelect;
export type NewChatMessage = Omit<ChatMessageRow, 'id'>;

export interface ChatRow {
  customer: { id: string; first_name: string; last_name: string; email: string };
  lastMessage: ChatMessageRow;
  unreadCount: number;
}

const unreadCount = perRow<number>(
  sql`SELECT COUNT(*) FROM ${chatMessages} AS m
      WHERE m.customer_id = ${chats.customer_id} AND m.sender = 'customer'
        AND m.id > ${chats.staff_read_id}`,
);

export class ChatRepository {
  constructor(private readonly db: Queries) {}

  /** Oldest first. One more than asked for tells the caller that there is more. */
  messages(customerId: string, { before, after, limit }: ListMessagesQuery): ChatMessageRow[] {
    const rows = this.db
      .select()
      .from(chatMessages)
      .where(
        and(
          eq(chatMessages.customer_id, customerId),
          before === undefined ? undefined : lt(chatMessages.id, before),
          after === undefined ? undefined : gt(chatMessages.id, after),
        ),
      )
      .orderBy(after === undefined ? desc(chatMessages.id) : asc(chatMessages.id))
      .limit(limit + 1)
      .all();
    return after === undefined ? rows.reverse() : rows;
  }

  findByClientId({ customer_id, sender, client_id }: NewChatMessage): ChatMessageRow | undefined {
    return this.db
      .select()
      .from(chatMessages)
      .where(
        and(
          eq(chatMessages.customer_id, customer_id),
          eq(chatMessages.sender, sender),
          eq(chatMessages.client_id, client_id),
        ),
      )
      .get();
  }

  insert(message: NewChatMessage): ChatMessageRow {
    const row = this.db.insert(chatMessages).values(message).returning().get();
    this.db
      .insert(chats)
      .values({ customer_id: row.customer_id, last_message_id: row.id })
      .onConflictDoUpdate({ target: chats.customer_id, set: { last_message_id: row.id } })
      .run();
    return row;
  }

  /** Never goes back, and never past the last message, so that the next one still counts. */
  markRead(customerId: string, upTo: number): void {
    this.db
      .update(chats)
      .set({
        staff_read_id: sql`MAX(${chats.staff_read_id}, MIN(${upTo}, ${chats.last_message_id}))`,
      })
      .where(eq(chats.customer_id, customerId))
      .run();
  }

  list({ unread, ...page }: ListChatsQuery): { rows: ChatRow[]; total: number } {
    const filter =
      unread === undefined ? undefined : unread ? gt(unreadCount, 0) : eq(unreadCount, 0);
    const rows = this.db
      .select({
        customer: {
          id: users.id,
          first_name: users.first_name,
          last_name: users.last_name,
          email: users.email,
        },
        lastMessage: getTableColumns(chatMessages),
        unreadCount,
      })
      .from(chats)
      .innerJoin(users, eq(users.id, chats.customer_id))
      .innerJoin(chatMessages, eq(chatMessages.id, chats.last_message_id))
      .where(filter)
      .orderBy(desc(chats.last_message_id))
      .limit(page.limit)
      .offset(offsetOf(page))
      .all();
    return { rows, total: countRows(this.db, chats, filter) };
  }
}
