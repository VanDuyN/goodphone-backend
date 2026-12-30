import type { Transact } from '../../db/index.js';
import { conflict, forbidden } from '../../lib/errors.js';
import { toPage } from '../../lib/pagination.js';
import type { UserRow } from '../auth/index.js';
import type { CustomerService } from '../customers/index.js';
import type { ChatHub, ChatListener } from './hub.js';
import { toChat, toChatMessage } from './presenter.js';
import type { ChatRepository, NewChatMessage } from './repository.js';
import type { ListChatsQuery, ListMessagesQuery, SendMessageInput } from './schemas.js';

/** One conversation per customer, shared by all of the staff. */
export class ChatService {
  constructor(
    private readonly chats: ChatRepository,
    private readonly customers: CustomerService,
    private readonly hub: ChatHub,
    private readonly transact: Transact,
  ) {}

  mine(user: UserRow, query: ListMessagesQuery) {
    return this.messages(this.requireCustomer(user), query);
  }

  write(user: UserRow, input: SendMessageInput) {
    return this.save({ ...toRow(input), customer_id: this.requireCustomer(user), staff_id: null });
  }

  listen(user: UserRow, listener: ChatListener) {
    const customerId = this.requireCustomer(user);
    return this.hub.subscribe({ ...listener, userId: user.id, customerId });
  }

  list(query: ListChatsQuery) {
    const { rows, total } = this.chats.list(query);
    return toPage(rows.map(toChat), total, query);
  }

  /** Looks the customer up first, so that an unknown one is not an empty conversation. */
  messagesOf(customerId: string, query: ListMessagesQuery) {
    return this.messages(this.customers.get(customerId).id, query);
  }

  reply(staff: UserRow, customerId: string, input: SendMessageInput) {
    const { id } = this.customers.get(customerId);
    return this.save({ ...toRow(input), sender: 'staff', customer_id: id, staff_id: staff.id });
  }

  markRead(customerId: string, upTo: number) {
    this.chats.markRead(this.customers.get(customerId).id, upTo);
  }

  listenToAll(staff: UserRow, listener: ChatListener) {
    return this.hub.subscribe({ ...listener, userId: staff.id, customerId: undefined });
  }

  /** Ends every open stream, and refuses new ones. */
  close() {
    this.hub.close();
  }

  private messages(customerId: string, query: ListMessagesQuery) {
    const rows = this.chats.messages(customerId, query);
    const hasMore = rows.length > query.limit;
    // The extra row is the one farthest away: the last when reading on, the first when reading back.
    if (hasMore) rows.splice(query.after === undefined ? 0 : -1, 1);
    return { items: rows.map(toChatMessage), hasMore };
  }

  /** A phone that lost the answer sends the same message again, and gets the first one back. */
  private save(message: NewChatMessage) {
    const { row, isNew } = this.transact(() => {
      const earlier = this.chats.findByClientId(message);
      if (!earlier) return { row: this.chats.insert(message), isNew: true };
      if (earlier.text !== message.text) {
        throw conflict(
          'IDEMPOTENCY_KEY_REUSED',
          'This clientId already belongs to another message',
        );
      }
      return { row: earlier, isNew: false };
    });
    const saved = toChatMessage(row);
    if (isNew) this.hub.publish(saved);
    return saved;
  }

  private requireCustomer(user: UserRow): string {
    if (user.role !== 'customer') throw forbidden('Staff answer under /admin/chats');
    return user.id;
  }
}

const toRow = ({ text, clientId }: SendMessageInput) => ({
  sender: 'customer' as const,
  text,
  client_id: clientId,
  created_at: new Date().toISOString(),
});
