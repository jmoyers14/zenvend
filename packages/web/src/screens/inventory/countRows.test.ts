import { describe, expect, it } from "bun:test";
import { blankCountOf, buildCountRows, digitsOf, linesFrom, unitsTotalOf } from "./countRows.ts";

const products = [
  { id: "p_sprite", name: "Sprite" },
  { id: "p_cheetos", name: "Cheetos" },
  { id: "p_ahoy", name: "Chips Ahoy" },
];

describe("buildCountRows", () => {
  it("lists every product A to Z, blank until counted", () => {
    const rows = buildCountRows(products, []);

    expect(rows).toEqual([
      { productId: "p_cheetos", name: "Cheetos", units: "" },
      { productId: "p_ahoy", name: "Chips Ahoy", units: "" },
      { productId: "p_sprite", name: "Sprite", units: "" },
    ]);
  });

  it("fills in what the count already has, 0 included", () => {
    const rows = buildCountRows(products, [
      { productId: "p_sprite", units: 24 },
      { productId: "p_cheetos", units: 0 },
    ]);

    expect(rows.map((row) => row.units)).toEqual(["0", "", "24"]);
  });

  it("keeps a counted product that's no longer in the catalog, so its units aren't lost on save", () => {
    const rows = buildCountRows(products, [{ productId: "p_gone", units: 5 }]);

    expect(rows.at(-1)).toEqual({ productId: "p_gone", name: "Product no longer in the catalog", units: "5" });
  });
});

describe("linesFrom", () => {
  it("sends only the products filled in, 0 included", () => {
    const rows = buildCountRows(products, []).map((row) =>
      row.productId === "p_sprite" ? { ...row, units: "24" } : row.productId === "p_ahoy" ? { ...row, units: "0" } : row,
    );

    expect(linesFrom(rows)).toEqual([
      { productId: "p_ahoy", units: 0 },
      { productId: "p_sprite", units: 24 },
    ]);
  });
});

describe("blankCountOf and unitsTotalOf", () => {
  it("counts the blanks that will count as 0, and the units entered", () => {
    const rows = buildCountRows(products, [
      { productId: "p_sprite", units: 24 },
      { productId: "p_cheetos", units: 6 },
    ]);

    expect(blankCountOf(rows)).toBe(1);
    expect(unitsTotalOf(rows)).toBe(30);
  });
});

describe("digitsOf", () => {
  it("keeps whole, non-negative numbers only, as typed", () => {
    expect(digitsOf("24")).toBe("24");
    expect(digitsOf("-3")).toBe("3");
    expect(digitsOf("2.5")).toBe("25");
    expect(digitsOf("12 units")).toBe("12");
    expect(digitsOf("")).toBe("");
  });
});
