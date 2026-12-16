import { beforeEach, describe, expect, it } from "bun:test";
import { ProductServiceImpl } from "./ProductServiceImpl.ts";
import { CategoryServiceImpl } from "../CategoryService/CategoryServiceImpl.ts";
import {
  FakePackRepository,
  FakePlanogramRepository,
  FakeProductRepository,
  productInput,
} from "../test-support/fakes.ts";

const ORG = "org_1";

describe("ProductService", () => {
  let products: FakeProductRepository;
  let planograms: FakePlanogramRepository;
  let packs: FakePackRepository;
  let service: ProductServiceImpl;

  beforeEach(() => {
    products = new FakeProductRepository();
    planograms = new FakePlanogramRepository();
    packs = new FakePackRepository();
    service = new ProductServiceImpl(
      products,
      planograms,
      packs,
      new CategoryServiceImpl(products.categories),
    );
  });

  it("normalizes name and category", async () => {
    const created = await service.create(
      ORG,
      productInput({ name: "  Doritos ", category: " chips " }),
    );
    expect(created.name).toBe("Doritos");
    expect(created.category).toBe("chips");
    expect(created.barcodes).toEqual([]);
  });

  it("files products under one category whatever the case or spacing of its name", async () => {
    await service.create(ORG, productInput({ name: "Oreos", category: "Cookies" }));
    const second = await service.create(
      ORG,
      productInput({ name: "Nutter Butter", category: " cookies " }),
    );
    expect(second.category).toBe("Cookies");
    expect(await products.categories.findByOrg(ORG)).toHaveLength(1);
  });

  it("creates a new category in the group sent with it", async () => {
    await service.create(
      ORG,
      productInput({ category: "Energy drinks", categoryGroup: "drinks" }),
    );
    const [category] = await products.categories.findByOrg(ORG);
    expect(category).toMatchObject({ name: "Energy drinks", group: "drinks" });
  });

  it("creates a new category in other when no group is sent", async () => {
    await service.create(ORG, productInput({ category: "Gum" }));
    const [category] = await products.categories.findByOrg(ORG);
    expect(category?.group).toBe("other");
  });

  it("leaves an existing category's group alone", async () => {
    await service.create(ORG, productInput({ category: "Soda", categoryGroup: "drinks" }));
    await service.create(ORG, productInput({ category: "soda", categoryGroup: "snacks" }));
    const [category] = await products.categories.findByOrg(ORG);
    expect(category?.group).toBe("drinks");
  });

  it("moves a product to another category on update", async () => {
    const created = await service.create(ORG, productInput({ category: "chips" }));
    const updated = await service.update(
      ORG,
      created.id,
      productInput({ category: "Cookies & crackers" }),
    );
    expect(updated.category).toBe("Cookies & crackers");
  });

  it("never files a product under another org's category", async () => {
    await service.create("org_2", productInput({ category: "Soda", categoryGroup: "other" }));
    await service.create(ORG, productInput({ category: "Soda", categoryGroup: "drinks" }));
    const [mine] = await products.categories.findByOrg(ORG);
    expect(mine?.group).toBe("drinks");
  });

  it("creates no category when the product to update doesn't exist", async () => {
    await expect(
      service.update(ORG, "0".repeat(24), productInput({ category: "Typo" })),
    ).rejects.toThrow("Product not found");
    expect(await products.categories.findByOrg(ORG)).toEqual([]);
  });

  it("creates no category when a barcode is taken", async () => {
    await service.create(ORG, productInput({ barcodes: ["049000006346"] }));
    const before = await products.categories.findByOrg(ORG);
    await expect(
      service.create(ORG, productInput({ category: "Typo", barcodes: ["049000006346"] })),
    ).rejects.toThrow("already on");
    expect(await products.categories.findByOrg(ORG)).toEqual(before);
  });

  it("rejects a blank category", async () => {
    await expect(service.create(ORG, productInput({ category: "  " }))).rejects.toThrow(
      /category/i,
    );
  });

  it("blocks removing a product in a machine's CURRENT planogram", async () => {
    const product = products.seed(ORG, productInput());
    planograms.seed(ORG, {
      machineId: "m1",
      effectiveFrom: "2026-01-01T00:00:00.000Z",
      slots: [{ slotCode: "A1", productId: product.id, par: 10, priceCents: 175 }],
    });
    await expect(service.remove(ORG, product.id)).rejects.toThrow(/planogram/i);
  });

  it("allows removing a product only present in an OLD planogram version", async () => {
    const product = products.seed(ORG, productInput());
    planograms.seed(ORG, {
      machineId: "m1",
      effectiveFrom: "2026-01-01T00:00:00.000Z",
      slots: [{ slotCode: "A1", productId: product.id, par: 10, priceCents: 175 }],
    });
    planograms.seed(ORG, {
      machineId: "m1",
      effectiveFrom: "2026-02-01T00:00:00.000Z",
      slots: [{ slotCode: "A1", productId: "other", par: 10, priceCents: 175 }],
    });
    await service.remove(ORG, product.id);
    expect(await service.list(ORG)).toHaveLength(0);
  });

  it("normalizes every unit barcode to GTIN-14", async () => {
    const created = await service.create(
      ORG,
      productInput({ barcodes: ["049000006346", " 0049000042559 "] }),
    );
    expect(created.barcodes).toEqual(["00049000006346", "00049000042559"]);
  });

  it("keeps one copy of a code listed twice in different forms", async () => {
    const created = await service.create(
      ORG,
      productInput({ barcodes: ["049000006346", "0049000006346"] }),
    );
    expect(created.barcodes).toEqual(["00049000006346"]);
  });

  it("rejects an invalid barcode, naming it", async () => {
    await expect(
      service.create(ORG, productInput({ barcodes: ["049000006346", "12345"] })),
    ).rejects.toThrow("Invalid barcode: 12345");
  });

  it("rejects a barcode already used by another product", async () => {
    await service.create(ORG, productInput({ barcodes: ["049000006346"] }));
    await expect(
      service.create(ORG, productInput({ name: "Copy", barcodes: ["0049000006346"] })),
    ).rejects.toThrow('already on "Doritos Nacho"');
  });

  it("frees a deleted product's barcodes for reuse", async () => {
    const retired = await service.create(ORG, productInput({ barcodes: ["049000006346"] }));
    await service.remove(ORG, retired.id);
    const created = await service.create(ORG, productInput({ barcodes: ["049000006346"] }));
    expect(created.barcodes).toEqual(["00049000006346"]);
  });

  it("lets an update keep the product's own barcodes", async () => {
    const created = await service.create(ORG, productInput({ barcodes: ["049000006346"] }));
    const updated = await service.update(
      ORG,
      created.id,
      productInput({ name: "Renamed", barcodes: ["049000006346", "049000042559"] }),
    );
    expect(updated.barcodes).toEqual(["00049000006346", "00049000042559"]);
  });

  it("lets an update remove a barcode", async () => {
    const created = await service.create(
      ORG,
      productInput({ barcodes: ["049000006346", "049000042559"] }),
    );
    const updated = await service.update(
      ORG,
      created.id,
      productInput({ barcodes: ["049000042559"] }),
    );
    expect(updated.barcodes).toEqual(["00049000042559"]);
  });

  it("rejects a barcode that is a pack barcode", async () => {
    packs.seed(ORG, {
      name: "Coke case",
      barcodes: ["00049000058499"],
      contents: [{ productId: "p", units: 35 }],
      active: true,
    });
    await expect(
      service.create(ORG, productInput({ barcodes: ["049000058499"] })),
    ).rejects.toThrow('case code of pack "Coke case"');
  });

  it("blocks removing a product that is inside an active pack", async () => {
    const product = products.seed(ORG, productInput());
    packs.seed(ORG, {
      name: "Variety",
      barcodes: [],
      contents: [{ productId: product.id, units: 10 }],
      active: true,
    });
    await expect(service.remove(ORG, product.id)).rejects.toThrow(/pack/i);
  });

  describe("attachBarcode", () => {
    it("appends the normalized code, keeping the existing ones and every other field", async () => {
      const created = products.seed(
        ORG,
        productInput({ name: "Coke Zero", barcodes: ["00049000006346"] }),
      );
      const updated = await service.attachBarcode(ORG, created.id, "049000042559");
      expect(updated.barcodes).toEqual(["00049000006346", "00049000042559"]);
      expect(updated.name).toBe("Coke Zero");
    });

    it("is a no-op for a code the product already has", async () => {
      const created = products.seed(ORG, productInput({ barcodes: ["00049000042559"] }));
      const updated = await service.attachBarcode(ORG, created.id, "0049000042559");
      expect(updated.barcodes).toEqual(["00049000042559"]);
    });

    it("rejects a code already on another product, naming it", async () => {
      products.seed(ORG, productInput({ name: "Sprite", barcodes: ["00049000042559"] }));
      const target = products.seed(ORG, productInput({ name: "Coke Zero" }));
      await expect(service.attachBarcode(ORG, target.id, "049000042559"))
        .rejects.toThrow('already on "Sprite"');
    });

    it("rejects a pack's case code, naming the pack", async () => {
      packs.seed(ORG, {
        name: "Coke case",
        barcodes: ["00049000058499"],
        contents: [{ productId: "p", units: 35 }],
        active: true,
      });
      const target = products.seed(ORG, productInput({ name: "Coke Zero" }));
      await expect(service.attachBarcode(ORG, target.id, "049000058499"))
        .rejects.toThrow('case code of pack "Coke case"');
    });

    it("rejects an invalid code", async () => {
      const created = products.seed(ORG, productInput());
      await expect(service.attachBarcode(ORG, created.id, "12345"))
        .rejects.toThrow("Invalid barcode");
    });

    it("404s on an unknown product", async () => {
      await expect(service.attachBarcode(ORG, "0".repeat(24), "049000042559"))
        .rejects.toThrow("Product not found");
    });
  });
});
