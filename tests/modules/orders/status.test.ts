import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { canCancel, nextStatus, ORDER_STATUSES } from '../../../src/modules/orders/status.js';

it('the drawing in docs/API.md shows every step an order can take', () => {
  const page = readFileSync(new URL('../../../docs/API.md', import.meta.url), 'utf8');
  const drawn = [...page.matchAll(/^ {2}(\w+ --> \w+(: .+)?)$/gm)].map(([, step]) => step);

  const real = ORDER_STATUSES.flatMap((status) => {
    const [account, guest] = [nextStatus(status, false), nextStatus(status, true)];
    const steps =
      account === guest
        ? [account && `${status} --> ${account}`]
        : [`${status} --> ${account}: account`, `${status} --> ${guest}: guest`];
    if (canCancel(status, 'customer')) steps.push(`${status} --> cancelled`);
    else if (canCancel(status, 'admin')) steps.push(`${status} --> cancelled: admin only`);
    return steps.filter(Boolean);
  });
  expect(drawn.sort()).toEqual(real.sort());
});
