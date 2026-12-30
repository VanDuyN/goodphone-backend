import type { ChatMessage } from './schemas.js';

/** One open connection. */
export interface ChatListener {
  send: (message: ChatMessage) => void;
  /** Asks the connection to close. */
  end: () => void;
}

interface Subscription extends ChatListener {
  userId: string;
  /** Undefined hears every conversation: that is for the staff. */
  customerId: string | undefined;
}

/** A phone and a tablet, with room for connections that died without a word. */
const MAX_PER_USER = 5;

/**
 * Hands each new message to the connections that may see it. It is kept in memory, which is enough
 * for the single process this server runs as. Nothing is stored here: who was away asks for the
 * messages after the last one it knows.
 */
export class ChatHub {
  private readonly subscriptions = new Set<Subscription>();
  private closed = false;

  /** Returns the function that ends the subscription. */
  subscribe(subscription: Subscription): () => void {
    if (this.closed) {
      subscription.end();
      return () => undefined;
    }
    const mine = [...this.subscriptions].filter(({ userId }) => userId === subscription.userId);
    // A set keeps the order of arrival, so the first ones are the oldest.
    for (const old of mine.slice(0, Math.max(0, mine.length - MAX_PER_USER + 1))) this.drop(old);
    this.subscriptions.add(subscription);
    return () => {
      this.subscriptions.delete(subscription);
    };
  }

  publish(message: ChatMessage): void {
    for (const subscription of [...this.subscriptions]) {
      const { customerId } = subscription;
      if (customerId === undefined || customerId === message.customerId) subscription.send(message);
    }
  }

  /** Before the server stops: an open stream would keep it waiting. */
  close(): void {
    this.closed = true;
    for (const subscription of [...this.subscriptions]) this.drop(subscription);
  }

  private drop(subscription: Subscription) {
    this.subscriptions.delete(subscription);
    subscription.end();
  }
}
