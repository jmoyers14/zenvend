import { describe, expect, it } from "bun:test";
import type { Pack } from "@zenvend/platform";
import { buildPackRates } from "./packRates.ts";
import type { ProductSales } from "./PnlService.ts";

const sales = (productId: string, per30Days: number | null, units = 10): ProductSales => ({
  productId,
  productName: productId,
  category: null,
  units,
  revenueCents: 0,
  cogsCents: 0,
  grossProfitCents: 0,
  perDay: per30Days === null ? null : per30Days / 30,
  machineCount: 1,
});

const pack = (id: string, contents: [string, number][], over: Partial<Pack> = {}): Pack => ({
  id,
  name: id,
  barcodes: [],
  contents: contents.map(([productId, units]) => ({ productId, units })),
  active: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...over,
});

const FLAMIN_HOT = pack("Flamin Hot variety", [
  ["Cheetos FH", 12],
  ["Fritos FH", 4],
  ["Doritos FH", 4],
  ["Limon", 6],
  ["Funyuns FH", 4],
]);

describe("buildPackRates", () => {
  it("sets a variety box's count by its fastest flavor, and names the slowest", () => {
    const [rate] = buildPackRates({
      packs: [FLAMIN_HOT],
      products: [
        sales("Cheetos FH", 10),
        sales("Fritos FH", 3),
        sales("Doritos FH", 2),
        sales("Limon", 4),
        sales("Funyuns FH", 1),
      ],
      recentlyBoughtPackIds: new Set(),
    });

    expect(rate?.boxesPer30Days).toBeCloseTo(10 / 12);
    expect(rate?.fastest?.productId).toBe("Cheetos FH");
    expect(rate?.slowest?.productId).toBe("Funyuns FH");
  });

  it("is decided by whichever flavor empties the box first, not the one that sells most units", () => {
    const [rate] = buildPackRates({
      packs: [FLAMIN_HOT],
      products: [sales("Cheetos FH", 12), sales("Fritos FH", 8)],
      recentlyBoughtPackIds: new Set(),
    });

    // Cheetos: 12 ÷ 12 = 1 box. Fritos: 8 ÷ 4 = 2 boxes.
    expect(rate?.boxesPer30Days).toBe(2);
    expect(rate?.fastest?.productId).toBe("Fritos FH");
  });

  it("lists a product under every pack that holds it", () => {
    const rates = buildPackRates({
      packs: [pack("Coke 35", [["Coke", 35]]), pack("Coke 24", [["Coke", 24]])],
      products: [sales("Coke", 70)],
      recentlyBoughtPackIds: new Set(),
    });

    expect(rates.map((rate) => [rate.packName, rate.boxesPer30Days])).toEqual([
      ["Coke 24", 70 / 24],
      ["Coke 35", 2],
    ]);
  });

  it("puts packs bought recently first", () => {
    const rates = buildPackRates({
      packs: [pack("Coke 35", [["Coke", 35]]), pack("Coke 24", [["Coke", 24]])],
      products: [sales("Coke", 70)],
      recentlyBoughtPackIds: new Set(["Coke 35"]),
    });

    expect(rates.map((rate) => rate.packName)).toEqual(["Coke 35", "Coke 24"]);
  });

  it("skips inactive packs and packs with nothing sold in the window", () => {
    const rates = buildPackRates({
      packs: [
        pack("Retired", [["Coke", 24]], { active: false }),
        pack("Unsold", [["Pepsi", 24]]),
      ],
      products: [sales("Coke", 70), sales("Pepsi", null, 0)],
      recentlyBoughtPackIds: new Set(),
    });

    expect(rates).toEqual([]);
  });

  it("shows a pack whose flavors are all too new without a box count", () => {
    const [rate] = buildPackRates({
      packs: [pack("Ramen 24", [["Buldak", 24]])],
      products: [sales("Buldak", null, 7)],
      recentlyBoughtPackIds: new Set(),
    });

    expect(rate?.boxesPer30Days).toBeNull();
    expect(rate?.fastest).toBeNull();
  });
});
