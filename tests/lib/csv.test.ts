import { expect, it } from 'vitest';
import { toCsv } from '../../src/lib/csv.js';

const line = (...cells: (string | number | null)[]) => toCsv([cells]).slice(1);

it('starts with the mark that tells Excel about UTF-8', () => {
  expect(toCsv([['Mã đơn'], ['A']])).toBe('\uFEFFMã đơn\r\nA\r\n');
});

it('quotes commas, quotes and line breaks', () => {
  expect(line('a,b', 'say "hi"', 'two\nlines', 'plain', null)).toBe(
    '"a,b","say ""hi""","two\nlines",plain,\r\n',
  );
});

it('keeps numbers as they are and stops text from running as a formula', () => {
  expect(line(-5, '=1+1', '+84', '-2', '@SUM(A1)', '=A,"B"')).toBe(
    `-5,'=1+1,'+84,'-2,'@SUM(A1),"'=A,""B"""\r\n`,
  );
});
