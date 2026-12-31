/**
 * Splits one CSV line into its cells. Never fails: with a broken quote, the
 * cells come out wrong and the caller's own checks reject them.
 */
export function csvCells(line: string): string[] {
  const cells: string[] = [];
  let position = 0;
  while (position <= line.length) {
    const isQuoted = line[position] === '"';
    const end = isQuoted ? closingQuoteIn(line, position + 1) : commaOrEndIn(line, position);
    const text = isQuoted ? line.slice(position + 1, end).replaceAll('""', '"') : line.slice(position, end);
    cells.push(text.trim());
    position = isQuoted ? end + 2 : end + 1;
  }
  return cells;
}

function commaOrEndIn(line: string, from: number): number {
  const comma = line.indexOf(",", from);
  return comma === -1 ? line.length : comma;
}

/** The quote that ends a cell: one with a comma or nothing after it, that isn't half of a `""`. */
function closingQuoteIn(line: string, from: number): number {
  let position = from;
  while (position < line.length) {
    if (line[position] !== '"') {
      position += 1;
      continue;
    }
    const next = line[position + 1];
    if (next === undefined || next === ",") {
      return position;
    }
    position += next === '"' ? 2 : 1;
  }
  return line.length;
}
