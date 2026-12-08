import { describe, expect, it } from "bun:test";
import { inventoryReportStartInput, inventoryReportStorageCountInput } from "./inventoryReports.ts";

const ID = "507f1f77bcf86cd799439011";

describe("inventoryReportStartInput", () => {
  it("takes a day and an idempotency key", () => {
    expect(inventoryReportStartInput.parse({ asOf: "2026-11-30", clientRequestId: "req_12345678" })).toEqual({
      asOf: "2026-11-30",
      clientRequestId: "req_12345678",
    });
  });

  const invalid: Array<[string, Record<string, unknown>]> = [
    ["an instant for the day", { asOf: "2026-11-30T00:00:00Z" }],
    ["a day that doesn't exist", { asOf: "2026-02-30" }],
    ["a short idempotency key", { clientRequestId: "abc" }],
  ];
  for (const [why, over] of invalid) {
    it(`rejects ${why}`, () => {
      expect(() =>
        inventoryReportStartInput.parse({ asOf: "2026-11-30", clientRequestId: "req_12345678", ...over }),
      ).toThrow();
    });
  }
});

describe("inventoryReportStorageCountInput", () => {
  it("takes the report's id and the count's id", () => {
    expect(inventoryReportStorageCountInput.parse({ id: ID, storageCountId: ID })).toEqual({ id: ID, storageCountId: ID });
  });

  it("rejects a count id that isn't an ObjectId", () => {
    expect(() => inventoryReportStorageCountInput.parse({ id: ID, storageCountId: "count" })).toThrow();
  });
});
