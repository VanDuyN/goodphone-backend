import { Router } from 'express';
import { currentUser, type AuthGuards } from '../../middleware/auth.js';
import { streamEvents } from '../../middleware/event-stream.js';
import {
  limitChatMessages,
  limitEventStreams,
  limitStaffChatMessages,
} from '../../middleware/rate-limit.js';
import type { ChatMessage } from './schemas.js';
import {
  listChatsSchema,
  listMessagesSchema,
  markReadSchema,
  sendMessageSchema,
} from './schemas.js';
import type { ChatService } from './service.js';

const toEvent = (message: ChatMessage) => ({ id: message.id, name: 'message', data: message });

export function chatRoutes(chat: ChatService, guards: AuthGuards): Router {
  const router = Router();
  router.use(guards.requireUser);

  router
    .route('/messages')
    .get((req, res) => {
      res.json(chat.mine(currentUser(req), listMessagesSchema.parse(req.query)));
    })
    .post(limitChatMessages(), (req, res) => {
      res.status(201).json(chat.write(currentUser(req), sendMessageSchema.parse(req.body)));
    });

  router.get('/events', limitEventStreams(), (req, res) => {
    streamEvents(req, res, guards.requireUser, ({ send, end }) =>
      chat.listen(currentUser(req), {
        send: (message) => {
          send(toEvent(message));
        },
        end,
      }),
    );
  });

  return router;
}

export function adminChatRoutes(chat: ChatService, guards: AuthGuards): Router {
  const router = Router();
  router.use(guards.requireAdmin);

  router.get('/', (req, res) => {
    res.json(chat.list(listChatsSchema.parse(req.query)));
  });

  router.get('/events', limitEventStreams(), (req, res) => {
    streamEvents(req, res, guards.requireAdmin, ({ send, end }) =>
      chat.listenToAll(currentUser(req), {
        send: (message) => {
          send(toEvent(message));
        },
        end,
      }),
    );
  });

  router
    .route('/:customerId/messages')
    .get((req, res) => {
      res.json(chat.messagesOf(req.params.customerId, listMessagesSchema.parse(req.query)));
    })
    .post(limitStaffChatMessages(), (req, res) => {
      const input = sendMessageSchema.parse(req.body);
      res.status(201).json(chat.reply(currentUser(req), req.params.customerId, input));
    });

  router.post('/:customerId/read', (req, res) => {
    chat.markRead(req.params.customerId, markReadSchema.parse(req.body).upTo);
    res.status(204).end();
  });

  return router;
}
