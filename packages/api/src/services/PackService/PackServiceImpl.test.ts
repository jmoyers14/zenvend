import { beforeEach, describe, expect, it } from "bun:test";
import { ServiceError } from "../errors.ts";
import { PackServiceImpl } from "./PackServiceImpl.ts";
import {
  FakePackRepository,
  FakeProductRepository,
  productInput,
} from "../test-support/fakes.ts";

const ORG = "org_1";

describe("PackService", () => {
  let packs: FakePackRepository;
  let products: FakeProductRepository;
  let service: PackServiceImpl;
  let cokeId: string;
  let fritosId: string;

  beforeEach(() => {
    packs = new FakePackRepository();
    products = new FakeProductRepository();
    service = new PackServiceImpl(packs, products);
    cokeId = products.seed(ORG, productInput({ name: "Coke 12oz" })).id;
    fritosId = products.seed(ORG, productInput({ name: "Fritos 1oz" })).id;
  });

  const input = (over: Record<string, unknown> = {}) => ({
    name: "Coke 35pk",
    barcodes: ["049000058499"],
    contents: [{ productId: cokeId, units: 35 }],
    active: true,
    ...over,
  });

  it("normalizes barcodes to GTIN-14 on create", async () => {
    const pack = await service.create(ORG, input());
    expect(pack.barcodes).toEqual(["00049000058499"]);
  });

  it("rejects invalid barcodes", async () => {
    await expect(
      service.create(ORG, input({ barcodes: ["12345"] })),
    ).rejects.toThrow(/barcode/i);
  });

  it("supports variety packs with multiple contents", async () => {
    const pack = await service.create(
      ORG,
      input({
        name: "Variety 30ct",
        barcodes: [],
        contents: [
          { productId: cokeId, units: 10 },
          { productId: fritosId, units: 20 },
        ],
      }),
    );
    expect(pack.contents).toHaveLength(2);
  });

  it("rejects contents referencing unknown products", async () => {
    await expect(
      service.create(ORG, input({ contents: [{ productId: "ghost", units: 5 }] })),
    ).rejects.toThrow(/product/i);
  });

  it("rejects duplicate products within one pack", async () => {
    await expect(
      service.create(
        ORG,
        input({
          contents: [
            { productId: cokeId, units: 10 },
            { productId: cokeId, units: 5 },
          ],
        }),
      ),
    ).rejects.toThrow(/duplicate/i);
  });

  it("rejects a barcode already on another pack", async () => {
    await service.create(ORG, input());
    await expect(
      service.create(ORG, input({ name: "Other pack" })),
    ).rejects.toThrow(ServiceError);
  });

  it("lets an update keep its own barcode", async () => {
    const pack = await service.create(ORG, input());
    const updated = await service.update(ORG, pack.id, input({ name: "Renamed" }));
    expect(updated.name).toBe("Renamed");
  });

  it("rejects a barcode that is already one of a product's unit codes", async () => {
    products.seed(
      ORG,
      productInput({ name: "Solo can", barcodes: ["00049000042559", "00049000006346"] }),
    );
    await expect(
      service.create(ORG, input({ barcodes: ["049000006346"] })),
    ).rejects.toThrow(/unit/i);
  });

  describe("attachBarcode", () => {
    it("appends the normalized code to barcodes", async () => {
      const productId = products.seed(ORG, productInput({})).id;
      const pack = await service.create(ORG, input({ contents: [{ productId, units: 30 }] }));
      const countBefore = pack.barcodes.length;
      const updated = await service.attachBarcode(ORG, pack.id, "10049000042556");
      expect(updated.barcodes).toContain("10049000042556");
      expect(updated.barcodes.length).toBe(countBefore + 1);
    });

    it("is a no-op for a code the pack already has", async () => {
      const productId = products.seed(ORG, productInput({})).id;
      const pack = await service.create(
        ORG,
        input({ barcodes: ["10049000042556"], contents: [{ productId, units: 30 }] }),
      );
      const updated = await service.attachBarcode(ORG, pack.id, "10049000042556");
      expect(updated.barcodes).toEqual(["10049000042556"]);
    });

    it("rejects a code that is a product's unit code", async () => {
      products.seed(ORG, productInput({ name: "Coke Zero", barcodes: ["00049000042559"] }));
      const productId = products.seed(ORG, productInput()).id;
      const pack = await service.create(ORG, input({ contents: [{ productId, units: 30 }] }));
      await expect(service.attachBarcode(ORG, pack.id, "049000042559"))
        .rejects.toThrow('unit code of "Coke Zero"');
    });

    it("404s on an unknown pack", async () => {
      await expect(service.attachBarcode(ORG, "0".repeat(24), "10049000042556"))
        .rejects.toThrow("Pack not found");
    });
  });
});
