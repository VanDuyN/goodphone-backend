export const ORDER_STATUSES = [
  'pending',
  'confirmed',
  'shipping',
  'delivered',
  'completed',
  'cancelled',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** The tabs of the order screens. */
export const STATUS_GROUPS = {
  active: ['pending', 'confirmed', 'shipping', 'delivered'],
  completed: ['completed'],
  cancelled: ['cancelled'],
} as const satisfies Record<string, readonly OrderStatus[]>;

export type StatusGroup = keyof typeof STATUS_GROUPS;

/** The next step in the life of an order, or null when it is finished. */
export function nextStatus(status: OrderStatus, isGuest: boolean): OrderStatus | null {
  switch (status) {
    case 'pending':
      return 'confirmed';
    case 'confirmed':
      return 'shipping';
    case 'shipping':
      // A guest has no account to confirm the delivery with, so it ends here.
      return isGuest ? 'completed' : 'delivered';
    case 'delivered':
      return 'completed';
    case 'completed':
    case 'cancelled':
      return null;
  }
}

export type Actor = 'customer' | 'admin';

export function canCancel(status: OrderStatus, actor: Actor): boolean {
  if (status === 'completed' || status === 'cancelled') return false;
  return actor === 'admin' || status !== 'delivered';
}

/** The shop packs what it has confirmed, so from then on a change of address goes through the shop. */
export const canChangeDelivery = (status: OrderStatus, actor: Actor) =>
  status === 'pending' || (actor === 'admin' && status === 'confirmed');

export const canConfirmReceived = (status: OrderStatus) => status === 'delivered';

export const ORDER_ACTIONS = [
  'cancel',
  'cancel_by_lookup',
  'change_delivery',
  'confirm_received',
  'advance',
  'request_return',
  'accept_return',
  'reject_return',
  'refund_return',
] as const;
export type OrderAction = (typeof ORDER_ACTIONS)[number];

/** What the customer's app should offer now. */
export function customerActions(status: OrderStatus): OrderAction[] {
  const actions: OrderAction[] = [];
  if (canCancel(status, 'customer')) actions.push('cancel');
  if (canChangeDelivery(status, 'customer')) actions.push('change_delivery');
  if (canConfirmReceived(status)) actions.push('confirm_received');
  return actions;
}

/** What the app should offer a guest, who has the code and the phone number instead of an account. */
export const guestActions = (status: OrderStatus): OrderAction[] =>
  canCancel(status, 'customer') ? ['cancel_by_lookup'] : [];

/** What the admin screens should offer now. */
export function adminActions(status: OrderStatus): OrderAction[] {
  const actions: OrderAction[] = [];
  if (canCancel(status, 'admin')) actions.push('cancel');
  if (canChangeDelivery(status, 'admin')) actions.push('change_delivery');
  if (nextStatus(status, false)) actions.push('advance');
  return actions;
}
