import type { ChatMessageRow, ChatRow } from './repository.js';
import type { Chat, ChatMessage } from './schemas.js';

export function toChatMessage(row: ChatMessageRow): ChatMessage {
  return {
    id: row.id,
    customerId: row.customer_id,
    sender: row.sender,
    text: row.text,
    createdAt: row.created_at,
  };
}

export function toChat({ customer, lastMessage, unreadCount }: ChatRow): Chat {
  return {
    customer: {
      id: customer.id,
      firstName: customer.first_name,
      lastName: customer.last_name,
      email: customer.email,
    },
    lastMessage: toChatMessage(lastMessage),
    unreadCount,
  };
}
