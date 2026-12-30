import { z } from 'zod';
import { pageQuery } from '../../lib/pagination.js';

/** Messages are numbered in the order they were saved, so a number also marks a place in the chat. */
const messageId = z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

export const listMessagesSchema = z.object({
  /** Only older ones: for scrolling back. */
  before: messageId.optional(),
  /** Only newer ones, oldest first: for what was missed while the connection was gone. */
  after: messageId.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export const sendMessageSchema = z.object({
  text: z.string().trim().min(1).max(1000),
  /** Any text the app makes up once per message, such as a UUID. */
  clientId: z.string().trim().min(8).max(100),
});

export const listChatsSchema = z.object({
  unread: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  ...pageQuery,
});

export const markReadSchema = z.object({
  upTo: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
});

export type ListMessagesQuery = z.infer<typeof listMessagesSchema>;
export type SendMessageInput = z.infer<typeof sendMessageSchema>;
export type ListChatsQuery = z.infer<typeof listChatsSchema>;

// What the module answers with.

export const chatMessageSchema = z
  .object({
    id: z.number().int(),
    customerId: z.string(),
    sender: z.enum(['customer', 'staff']),
    text: z.string(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'ChatMessage' });

export const chatMessagesSchema = z
  .object({ items: z.array(chatMessageSchema), hasMore: z.boolean() })
  .meta({ id: 'ChatMessages' });

export const chatSchema = z
  .object({
    customer: z.object({
      id: z.string(),
      firstName: z.string(),
      lastName: z.string(),
      email: z.string(),
    }),
    lastMessage: chatMessageSchema,
    unreadCount: z.number().int(),
  })
  .meta({ id: 'Chat' });

export type ChatMessage = z.infer<typeof chatMessageSchema>;
export type Chat = z.infer<typeof chatSchema>;
