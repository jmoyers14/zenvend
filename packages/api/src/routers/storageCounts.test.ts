import { describe, expect, it } from "bun:test";
import { storageCountEditInput, storageCountInput } from "./storageCounts.ts";

const PRODUCT = "507f1f77bcf86cd799439011";

const input = (over: Record<string, unknown> = {}) => ({
  countedOn: "2026-11-30",
  lines: [{ productId: PRODUCT, units: 24 }],
  clientRequestId: "req_12345678",
  ...over,
});

describe("storageCountInput", () => {
  it("defaults notes to null and lines to none", () => {
    const parsed = storageCountInput.parse({ countedOn: "2026-11-30", clientRequestId: "req_12345678" });

    expect(parsed).toEqual({ countedOn: "2026-11-30", lines: [], notes: null, clientRequestId: "req_12345678" });
  });

  it("accepts 0 units: counted, and none on the shelf", () => {
    expect(storageCountInput.parse(input({ lines: [{ productId: PRODUCT, units: 0 }] })).lines[0]?.units).toBe(0);
  });

  for (const [why, over] of [
    ["negative units", { lines: [{ productId: PRODUCT, units: -1 }] }],
    ["fractional units", { lines: [{ productId: PRODUCT, units: 2.5 }] }],
    ["a product id that isn't an ObjectId", { lines: [{ productId: "coke", units: 1 }] }],
    ["an instant for the day", { countedOn: "2026-11-30T00:00:00Z" }],
    ["a day that doesn't exist", { countedOn: "2026-02-30" }],
    ["a short idempotency key", { clientRequestId: "abc" }],
  ] as const) {
    it(`rejects ${why}`, () => {
      expect(() => storageCountInput.parse(input(over))).toThrow();
    });
  }
});

describe("storageCountEditInput", () => {
  it("takes the count's id instead of an idempotency key", () => {
    const parsed = storageCountEditInput.parse({ id: PRODUCT, countedOn: "2026-11-30", lines: [] });

    expect(parsed).toEqual({ id: PRODUCT, countedOn: "2026-11-30", lines: [], notes: null });
  });
});
