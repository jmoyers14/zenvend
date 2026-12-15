import { describe, expect, test } from "bun:test";
import type { ApiBarcodeResolution, ApiPack, ApiProduct } from "../../apiTypes.ts";
import {
  catalogFillFor,
  catalogFillLabelFor,
  barcodeCheckFor,
  barcodesAfterAdding,
  buildProductInput,
  catalogNameFor,
  draftFor,
  EMPTY_PRODUCT_DRAFT,
  matchingCategoryFor,
  type ProductDraft,
} from "./productForm.ts";

const draftOf = (patch: Partial<ProductDraft>): ProductDraft => ({
  ...EMPTY_PRODUCT_DRAFT,
  name: "7up - 12 oz",
  category: "Soda",
  price: "2.00",
  ...patch,
});

const categories = [{ name: "Soda" }];

describe("buildProductInput", () => {
  test("an existing category is sent by name, without a group", () => {
    const result = buildProductInput(draftOf({ category: " soda ", categoryGroup: "snacks" }), {
      categories,
    });

    expect(result).toHaveProperty("input.category", "soda");
    expect(result).not.toHaveProperty("input.categoryGroup");
  });

  test("a new category needs a group", () => {
    expect(buildProductInput(draftOf({ category: "Energy drinks" }), { categories })).toEqual({
      errors: { categoryGroup: "Pick a group for the new category" },
    });
  });

  test("a new category is sent with its group", () => {
    const result = buildProductInput(
      draftOf({ category: "Energy drinks", categoryGroup: "drinks" }),
      { categories },
    );

    expect(result).toHaveProperty("input.categoryGroup", "drinks");
  });

  test("a complete draft becomes the API input, trimmed", () => {
    const result = buildProductInput(
      draftOf({ name: "  7up - 12 oz ", barcodes: ["00078000113464"], taxClass: "" }),
      { categories },
    );

    expect(result).toEqual({
      input: {
        name: "7up - 12 oz",
        category: "Soda",
        barcodes: ["00078000113464"],
        taxClass: null,
        imageUrl: null,
        defaultPriceCents: 200,
        active: true,
        tracksExpiration: true,
      },
    });
  });

  test("each missing or bad field gets its own error", () => {
    const result = buildProductInput(draftOf({ name: " ", category: "", price: "abc" }), { categories });

    expect(result).toEqual({
      errors: {
        name: "Enter a name",
        category: "Enter a category",
        price: "Price must be a dollar amount, e.g. 1.75",
      },
    });
  });

  test("a good price with a missing name still fails", () => {
    expect(buildProductInput(draftOf({ name: "" }), { categories })).toEqual({
      errors: { name: "Enter a name" },
    });
  });

  test("a code still sitting in the Add input blocks the save", () => {
    expect(buildProductInput(draftOf({}), { newBarcode: " 078000113464 ", categories })).toEqual({
      errors: { barcodes: "Add or clear this barcode" },
    });
  });

  test("a blank Add input doesn't", () => {
    expect(buildProductInput(draftOf({}), { newBarcode: "  ", categories })).toHaveProperty("input");
  });
});

describe("barcodesAfterAdding", () => {
  test("appends the code as GTIN-14, keeping the existing ones in order", () => {
    expect(barcodesAfterAdding(["00049000042559"], " 078000113464 ")).toEqual({
      barcodes: ["00049000042559", "00078000113464"],
    });
  });

  test("refuses the same code in another spelling", () => {
    expect(barcodesAfterAdding(["00078000113464"], "0078000113464")).toEqual({
      error: "This product already has that barcode",
    });
  });

  test("refuses an invalid code, quoting it", () => {
    expect(barcodesAfterAdding([], "12345")).toEqual({ error: '"12345" isn\'t a valid barcode' });
  });

  test("refuses a blank one", () => {
    expect(barcodesAfterAdding([], "  ")).toEqual({ error: "Enter a barcode" });
  });
});

describe("barcodeCheckFor", () => {
  const product = (id: string, name: string) => ({ id, name }) as ApiProduct;
  const resolved = (resolution: unknown) => resolution as ApiBarcodeResolution;

  test("the product being edited: on this product", () => {
    const check = barcodeCheckFor(
      resolved({ status: "product", gtin14: "x", product: product("p1", "7up") }),
      "p1",
    );
    expect(check).toEqual({ tone: "success", message: "On this product" });
  });

  test("another product, or any product while creating: names it", () => {
    const resolution = resolved({ status: "product", gtin14: "x", product: product("p2", "Sprite") });
    expect(barcodeCheckFor(resolution, "p1").message).toBe('Already on "Sprite"');
    expect(barcodeCheckFor(resolution, undefined).tone).toBe("danger");
  });

  test("a pack's case code names the pack", () => {
    const pack = { id: "k1", name: "7up 24pk" } as ApiPack;
    expect(barcodeCheckFor(resolved({ status: "pack", gtin14: "x", pack }), "p1")).toEqual({
      tone: "danger",
      message: 'Case code of pack "7up 24pk"',
    });
  });

  test("a catalog match carries its name and photo to fill the form", () => {
    const check = barcodeCheckFor(
      resolved({
        status: "candidate",
        gtin14: "x",
        likelyCase: false,
        item: { name: "Lemon Lime", brand: "7UP", imageUrl: "https://img" },
      }),
      "p1",
    );
    expect(check).toEqual({
      tone: "neutral",
      message: "Catalog match: 7UP Lemon Lime",
      catalogMatch: { name: "7UP Lemon Lime", imageUrl: "https://img" },
    });
  });

  test("unknown and invalid codes", () => {
    expect(barcodeCheckFor(resolved({ status: "unknown", gtin14: "x", likelyCase: false }), "p1").message).toBe(
      "Not in any catalog",
    );
    expect(barcodeCheckFor(resolved({ status: "invalid", raw: "1" }), "p1").tone).toBe("danger");
  });
});

describe("matchingCategoryFor", () => {
  const categories = [{ name: "Soda" }, { name: "Cookies & crackers" }];

  test("matches ignoring case and surrounding whitespace", () => {
    expect(matchingCategoryFor("  soda ", categories)).toEqual({ name: "Soda" });
  });

  test("a new or blank name matches nothing", () => {
    expect(matchingCategoryFor("Sodas", categories)).toBeNull();
    expect(matchingCategoryFor("  ", categories)).toBeNull();
  });
});

describe("catalogNameFor", () => {
  test("puts the brand in front of a name that doesn't include it", () => {
    expect(catalogNameFor({ name: "Nacho Cheese 1.75 oz", brand: "Doritos" })).toBe(
      "Doritos Nacho Cheese 1.75 oz",
    );
  });

  test("leaves a name that already says the brand, whatever its case", () => {
    expect(catalogNameFor({ name: "DORITOS Nacho", brand: "Doritos" })).toBe("DORITOS Nacho");
  });

  test("no brand: just the name; no name: null", () => {
    expect(catalogNameFor({ name: "Pretzels", brand: null })).toBe("Pretzels");
    expect(catalogNameFor({ name: null, brand: "Doritos" })).toBeNull();
  });
});

describe("draftFor", () => {
  test("a saved product reopens with blanks for missing fields and a two-decimal price", () => {
    const product = {
      name: "7up - 12 oz",
      category: "Soda",
      barcodes: ["00078000113464"],
      taxClass: null,
      defaultPriceCents: 200,
      imageUrl: null,
      active: false,
      tracksExpiration: true,
    } as ApiProduct;

    expect(draftFor(product)).toEqual({
      name: "7up - 12 oz",
      category: "Soda",
      categoryGroup: null,
      barcodes: ["00078000113464"],
      taxClass: "",
      price: "2.00",
      imageUrl: null,
      isActive: false,
      tracksExpiration: true,
    });
  });
});

describe("catalogFillFor", () => {
  const match = { name: "7UP Lemon Lime", imageUrl: "https://img" };

  test("fills an empty name and photo", () => {
    expect(catalogFillFor(match, { name: "  ", imageUrl: null })).toEqual(match);
  });

  test("never replaces a name already typed or a photo already set", () => {
    expect(catalogFillFor(match, { name: "7up - 12 oz", imageUrl: null })).toEqual({
      imageUrl: "https://img",
    });
    expect(catalogFillFor(match, { name: "", imageUrl: "https://mine" })).toEqual({
      name: "7UP Lemon Lime",
    });
    expect(catalogFillFor(match, { name: "7up - 12 oz", imageUrl: "https://mine" })).toEqual({});
  });

  test("skips what the catalog doesn't have", () => {
    expect(catalogFillFor({ name: null, imageUrl: null }, { name: "", imageUrl: null })).toEqual({});
  });
});

describe("catalogFillLabelFor", () => {
  test("says what the click will fill", () => {
    expect(catalogFillLabelFor({ name: "a", imageUrl: "b" })).toBe("Use name and photo");
    expect(catalogFillLabelFor({ name: "a" })).toBe("Use name");
    expect(catalogFillLabelFor({ imageUrl: "b" })).toBe("Use photo");
    expect(catalogFillLabelFor({})).toBeNull();
  });
});
