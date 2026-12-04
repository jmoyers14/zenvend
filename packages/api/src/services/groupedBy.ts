/** A group always holds at least the row that opened it. */
type NonEmpty<Row> = [Row, ...Row[]];

/** Rows grouped by a key, as `[key, rows]` pairs in first-seen order. */
export const groupedBy = <Row>(
  rows: readonly Row[],
  keyOf: (row: Row) => string,
): [string, NonEmpty<Row>][] => {
  const groups = new Map<string, NonEmpty<Row>>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, [row]);
      continue;
    }
    group.push(row);
  }
  return [...groups];
};
