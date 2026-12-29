import { expect, it } from 'vitest';
import { containsPattern, toSearchText } from '../../src/lib/search.js';

it.each([
  ['Điện thoại', 'dien thoai'],
  ['  ĐẠT  ', 'dat'],
  ['Nguyễn Văn Ước', 'nguyen van uoc'],
  // The same letters, typed as base letter plus combining marks.
  ['Nguye\u0302\u0303n', 'nguyen'],
])('finds %s as %s', (text, expected) => {
  expect(toSearchText(text)).toBe(expected);
});

it('takes LIKE wildcards literally', () => {
  expect(containsPattern('50%_\\')).toBe('%50\\%\\_\\\\%');
});
