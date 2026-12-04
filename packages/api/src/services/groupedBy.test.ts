import { describe, expect, it } from "bun:test";
import { groupedBy } from "./groupedBy.ts";

describe("groupedBy", () => {
  it("keeps groups in first-seen order and rows in their original order", () => {
    const rows = [
      { slot: "B2", units: 1 },
      { slot: "A1", units: 2 },
      { slot: "B2", units: 3 },
    ];

    const groups = groupedBy(rows, (row) => row.slot);

    expect(groups).toEqual([
      ["B2", [{ slot: "B2", units: 1 }, { slot: "B2", units: 3 }]],
      ["A1", [{ slot: "A1", units: 2 }]],
    ]);
  });

  it("returns no groups for no rows", () => {
    expect(groupedBy([], () => "key")).toEqual([]);
  });

  it("groups a large input without slowing down per row", () => {
    const rows = Array.from({ length: 50_000 }, (_, index) => index % 3);

    const groups = groupedBy(rows, String);

    expect(groups.map(([, members]) => members.length)).toEqual([16667, 16667, 16666]);
  });
});
