import { describe, expect, it } from "bun:test";
import { salesByProductInput } from "./sales.ts";

describe("salesByProductInput", () => {
  it("accepts all time: no from", () => {
    const query = { to: "2026-12-14T23:59:59.999-06:00" };
    expect(salesByProductInput.parse(query)).toEqual(query);
  });

  it("accepts a machine filter", () => {
    const query = {
      from: "2026-11-01T00:00:00.000-06:00",
      to: "2026-11-30T23:59:59.999-06:00",
      machineIds: ["64b7f0c2a1b2c3d4e5f60718"],
    };
    expect(salesByProductInput.parse(query)).toEqual(query);
  });

  it("takes no org id from the client", () => {
    const parsed = salesByProductInput.parse({
      to: "2026-12-14T23:59:59.999Z",
      orgId: "org_someone_else",
    });
    expect(parsed).not.toHaveProperty("orgId");
  });

  it("rejects a range that ends before it starts", () => {
    expect(() =>
      salesByProductInput.parse({
        from: "2026-12-01T00:00:00.000Z",
        to: "2026-11-01T00:00:00.000Z",
      }),
    ).toThrow();
  });

  it("rejects a machine id that isn't an ObjectId", () => {
    expect(() =>
      salesByProductInput.parse({ to: "2026-12-14T23:59:59.999Z", machineIds: ["nope"] }),
    ).toThrow();
  });
});
