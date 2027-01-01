import { describe, expect, it } from "bun:test";
import type { Planogram, Sale } from "@zenvend/platform";
import { buildMachine } from "../../../test-support/fakes.ts";
import { buildSaleEmail } from "./buildSaleEmail.ts";

const SOLD_AT = "2026-12-30T19:33:49.000Z";

const PRODUCT_NAMES = new Map([
  ["alani", "Alani Nu Pink Slush"],
  ["amos", "Famous Amos"],
  ["oreo", "OREO minis"],
  ["chips-ahoy", "Chips Ahoy minis"],
]);

const machine = buildMachine({ id: "break-room", name: "Break Room", slots: [["5", "12", "14"]] });

const slot = (slotCode: string, productId: string, priceCents: number) => ({ slotCode, productId, priceCents, par: 10 });
const mixedSlot = ["amos", "oreo", "chips-ahoy"].map((productId) => slot("14", productId, 150));
const planogram: Planogram = {
  id: "planogram_1",
  machineId: machine.id,
  effectiveFrom: "2026-12-01T00:00:00.000Z",
  slots: [slot("12", "alani", 350), ...mixedSlot],
  createdAt: SOLD_AT,
  updatedAt: SOLD_AT,
};

const sale = (over: Partial<Sale> = {}): Sale => ({
  source: "cantaloupe",
  transactionId: "23466047620",
  deviceId: "VJ000000001",
  machineId: machine.id,
  soldAt: SOLD_AT,
  kind: "sale",
  sourceTypeCode: "C",
  paymentMethod: "cash",
  items: [{ reportedSlotCode: "0012", priceCents: 350 }],
  surchargeCents: 0,
  totalCents: 350,
  issues: [],
  ...over,
});

const build = (over: Partial<Sale> = {}, { planograms = [planogram] }: { planograms?: Planogram[] } = {}) =>
  buildSaleEmail({
    sale: sale(over),
    machine: over.machineId === null ? null : machine,
    planograms,
    productNameById: PRODUCT_NAMES,
  });

describe("buildSaleEmail", () => {
  it("names the product, machine, slot, payment and Pacific time, and links to Settings", () => {
    expect(build()).toEqual({
      subject: "$3.50 · Alani Nu Pink Slush",
      text: [
        "Alani Nu Pink Slush, slot 12: $3.50",
        "",
        "Machine: Break Room",
        "Payment: Cash",
        "Sold: Wed, Dec 30, 2026 at 11:33 AM PST",
        "",
        "You got this because you turned on sale emails in Zenvend.",
        "Turn them off in Settings: https://zenvend.app/settings",
      ].join("\n"),
    });
  });

  it("lists every product in a mixed slot rather than picking one", () => {
    const { subject, text } = build({ items: [{ reportedSlotCode: "0014", priceCents: 150 }] });

    expect(subject).toBe("$1.50 · Famous Amos, OREO minis or Chips Ahoy minis");
    expect(text).toContain("Famous Amos, OREO minis or Chips Ahoy minis, slot 14: $1.50\n");
  });

  it("counts several items in the subject, and lists each with its price", () => {
    const { subject, text } = build({
      items: [
        { reportedSlotCode: "0012", priceCents: 350 },
        { reportedSlotCode: "0014", priceCents: 75 },
        { reportedSlotCode: "0099", priceCents: 75 },
      ],
      totalCents: 500,
    });

    expect(subject).toBe("$5.00 · 3 items");
    expect(text).toStartWith(
      [
        "Alani Nu Pink Slush, slot 12: $3.50",
        "Famous Amos, OREO minis or Chips Ahoy minis, slot 14: $0.75",
        "Zenvend has $1.50 for this slot.",
        "Unknown slot (the card reader sent 0099): $0.75",
        "",
      ].join("\n"),
    );
  });

  it("says what Zenvend charges when the price differs", () => {
    const cheaper = { ...planogram, slots: [slot("12", "alani", 300)] };

    const { subject, text } = build({}, { planograms: [cheaper] });

    expect(subject).toBe("$3.50 · Alani Nu Pink Slush");
    expect(text).toContain("slot 12: $3.50\nZenvend has $3.00 for this slot.\n");
    expect(build().text).not.toContain("Zenvend has");
  });

  it("names the machine and the code sent when the slot is unknown", () => {
    const { subject, text } = build({ items: [{ reportedSlotCode: "0099", priceCents: 350 }] });

    expect(subject).toBe("$3.50 · Break Room");
    expect(text).toContain("Unknown slot (the card reader sent 0099): $3.50\n\nMachine: Break Room\n");
  });

  it("names the machine when its planogram had nothing in the slot, and compares no price", () => {
    const { subject, text } = build({ items: [{ reportedSlotCode: "0005", priceCents: 350 }] });

    expect(subject).toBe("$3.50 · Break Room");
    expect(text).toContain("Unknown product, slot 5: $3.50\n\n");
  });

  it("names the reader and the code sent when it isn't linked to a machine", () => {
    const { subject, text } = build({ machineId: null });

    expect(subject).toBe("$3.50 · Unlinked reader VJ000000001");
    expect(text).toContain(
      "Unknown slot (the card reader sent 0012): $3.50\n\nCard reader: VJ000000001, not linked to a machine\n",
    );
  });

  it("uses the planogram in effect when the item sold", () => {
    const later = { ...planogram, effectiveFrom: "2026-12-31T00:00:00.000Z", slots: [slot("12", "oreo", 400)] };

    const { subject, text } = build({}, { planograms: [later, planogram] });

    expect(subject).toBe("$3.50 · Alani Nu Pink Slush");
    expect(text).not.toContain("Zenvend has");
  });

  it("leaves a card surcharge out of the amounts, on its own line", () => {
    const { subject, text } = build({ paymentMethod: "card", surchargeCents: 10, totalCents: 360 });

    expect(subject).toBe("$3.50 · Alani Nu Pink Slush");
    expect(text).toContain("slot 12: $3.50\n");
    expect(text).toContain("Payment: Card\nCard surcharge: $0.10\n");
  });

  it("falls back to the total, less any surcharge, when the reader sent no items", () => {
    const { subject, text } = build({ items: [], surchargeCents: 10, totalCents: 360 });

    expect(subject).toBe("$3.50 · Break Room");
    expect(text).toStartWith("The card reader didn't say what sold: $3.50\n");
  });
});
