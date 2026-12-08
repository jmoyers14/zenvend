/**
 * The storage count form's rows: one per product, A to Z, so a count is filled
 * in top to bottom rather than by searching. Pure: the screen holds the state.
 */

/** `units` is the text in the box: "" is blank, which counts as 0 once the count is complete. */
export interface CountRow {
  productId: string;
  name: string;
  units: string;
}

export interface CountLine {
  productId: string;
  units: number;
}

const MISSING_PRODUCT = "Product no longer in the catalog";

export const buildCountRows = (
  products: readonly { id: string; name: string }[],
  lines: readonly CountLine[],
): CountRow[] => {
  const unitsByProduct = new Map(lines.map((line) => [line.productId, String(line.units)]));
  const listed = [...products]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((product) => ({ productId: product.id, name: product.name, units: unitsByProduct.get(product.id) ?? "" }));
  const listedIds = new Set(products.map((product) => product.id));
  const missing = lines
    .filter((line) => !listedIds.has(line.productId))
    .map((line) => ({ productId: line.productId, name: MISSING_PRODUCT, units: String(line.units) }));
  return [...listed, ...missing];
};

export const linesFrom = (rows: readonly CountRow[]): CountLine[] =>
  rows.filter((row) => row.units !== "").map((row) => ({ productId: row.productId, units: Number(row.units) }));

export const blankCountOf = (rows: readonly CountRow[]): number => rows.filter((row) => row.units === "").length;

export const unitsTotalOf = (rows: readonly CountRow[]): number =>
  rows.reduce((sum, row) => sum + (row.units === "" ? 0 : Number(row.units)), 0);

/** What a units box may hold: digits only, so a count is always a whole number of 0 or more. */
export const digitsOf = (typed: string): string => typed.replace(/\D/g, "");
