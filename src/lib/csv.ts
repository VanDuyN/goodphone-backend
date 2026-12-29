type Cell = string | number | null;

/** A cell that starts with one of these is run as a formula by Excel and Google Sheets. */
const FORMULA = /^[=+\-@\t\r]/;

function toCell(value: Cell): string {
  if (value === null) return '';
  if (typeof value === 'number') return String(value);
  const text = FORMULA.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Text for a spreadsheet. The mark in front tells Excel that the letters are UTF-8. */
export const toCsv = (rows: Cell[][]) =>
  `\uFEFF${rows.map((row) => `${row.map(toCell).join(',')}\r\n`).join('')}`;
