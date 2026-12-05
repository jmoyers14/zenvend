import { describe, expect, it } from "bun:test";
import type { ApiProductMachine, ApiProductSlot } from "../../apiTypes.ts";
import { buildDetailSummary, buildMachineDisplay } from "./productDetail.ts";

const slot = (over: Partial<ApiProductSlot>): ApiProductSlot => ({
  slotCode: "146",
  priceCents: 375,
  marginFraction: 0.4,
  isUnderTargetMarkup: false,
  isShared: false,
  unitsLeft: null,
  ...over,
});

const machine = (over: Partial<ApiProductMachine>): ApiProductMachine => ({
  machineId: "m1",
  machineName: "Kisco Residents",
  locationId: "l1",
  locationName: "Kisco Senior Living",
  lastVisitAt: null,
  unitsLeft: null,
  slots: [slot({})],
  ...over,
});

describe("buildDetailSummary", () => {
  it("spans every slot's price and adds up the units left where a visit counted them", () => {
    const summary = buildDetailSummary([
      machine({
        lastVisitAt: "2026-12-03T15:00:00.000Z",
        unitsLeft: 10,
        slots: [slot({ priceCents: 375 }), slot({ slotCode: "147", priceCents: 400 })],
      }),
      machine({ machineId: "m2", slots: [slot({ priceCents: 350 })] }),
    ]);

    expect(summary).toEqual({
      priceRange: { minPriceCents: 350, maxPriceCents: 400 },
      unitsLeft: 10,
      unvisitedMachineCount: 1,
    });
  });

  it("knows no units left when no machine's last visit counted the product", () => {
    const summary = buildDetailSummary([
      machine({ lastVisitAt: "2026-12-03T15:00:00.000Z", unitsLeft: null }),
    ]);

    expect(summary.unitsLeft).toBeNull();
    expect(summary.unvisitedMachineCount).toBe(0);
  });

  it("has no price range for a product in no machine", () => {
    expect(buildDetailSummary([])).toEqual({
      priceRange: null,
      unitsLeft: null,
      unvisitedMachineCount: 0,
    });
  });
});

describe("buildMachineDisplay", () => {
  it("reports the margin at the machine's cheapest slot, the worst case", () => {
    const display = buildMachineDisplay(
      machine({
        slots: [
          slot({ priceCents: 400, marginFraction: 0.5 }),
          slot({ slotCode: "147", priceCents: 350, marginFraction: 0.39, isUnderTargetMarkup: true }),
        ],
      }),
    );

    expect(display).toEqual({
      minPriceCents: 350,
      maxPriceCents: 400,
      marginFraction: 0.39,
      isUnderTargetMarkup: true,
    });
  });
});
