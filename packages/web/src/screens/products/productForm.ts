import { normalizeGtin } from "@zenvend/domain";
import type { ApiBarcodeResolution, ApiProduct } from "../../apiTypes.ts";
import { parseDollarsToCents } from "../../utils/money.ts";

/**
 * The product form's draft and how it becomes what the API takes. Pure, so
 * the rules are tested without a browser.
 */

/** Strings because they back inputs; parsed only on save. */
export interface ProductDraft {
  name: string;
  category: string;
  /** Normalized GTIN-14s, in the order they were added. */
  barcodes: string[];
  taxClass: string;
  price: string;
  imageUrl: string | null;
  isActive: boolean;
  tracksExpiration: boolean;
}

export const EMPTY_PRODUCT_DRAFT: ProductDraft = {
  name: "",
  category: "",
  barcodes: [],
  taxClass: "",
  price: "",
  imageUrl: null,
  isActive: true,
  tracksExpiration: true,
};

/** Two decimals, so a loaded $2 reads "2.00" like the mockup, not "2". */
export const priceInputFor = (cents: number) => (cents / 100).toFixed(2);

/** A saved product, reopened for editing. */
export const draftFor = (product: ApiProduct): ProductDraft => ({
  name: product.name,
  category: product.category,
  barcodes: [...product.barcodes],
  taxClass: product.taxClass ?? "",
  price: priceInputFor(product.defaultPriceCents),
  imageUrl: product.imageUrl,
  isActive: product.active,
  tracksExpiration: product.tracksExpiration,
});

export interface ProductInput {
  name: string;
  category: string;
  barcodes: string[];
  taxClass: string | null;
  imageUrl: string | null;
  defaultPriceCents: number;
  active: boolean;
  tracksExpiration: boolean;
}

export type ProductFieldErrors = Partial<
  Record<"name" | "category" | "price" | "barcodes", string>
>;

/**
 * The draft as the API takes it, or an error under each field that's wrong.
 * `newBarcode` is the Add input's text: saving would otherwise silently drop
 * or silently add a code the operator never confirmed.
 */
export const buildProductInput = (
  draft: ProductDraft,
  { newBarcode = "" }: { newBarcode?: string } = {},
): { input: ProductInput } | { errors: ProductFieldErrors } => {
  const errors: ProductFieldErrors = {};
  if (newBarcode.trim() !== "") {
    errors.barcodes = "Add or clear this barcode";
  }
  if (draft.name.trim() === "") {
    errors.name = "Enter a name";
  }
  if (draft.category.trim() === "") {
    errors.category = "Enter a category";
  }
  const defaultPriceCents = parseDollarsToCents(draft.price);
  if (defaultPriceCents === null) {
    errors.price = "Price must be a dollar amount, e.g. 1.75";
  }
  if (defaultPriceCents === null || Object.keys(errors).length > 0) {
    return { errors };
  }
  return {
    input: {
      name: draft.name.trim(),
      category: draft.category.trim(),
      barcodes: draft.barcodes,
      taxClass: draft.taxClass.trim() || null,
      imageUrl: draft.imageUrl,
      defaultPriceCents,
      active: draft.isActive,
      tracksExpiration: draft.tracksExpiration,
    },
  };
};

/**
 * The list with a typed or scanned code added, normalized so a UPC-A and its
 * GTIN-14 can't both get in; or why it can't be added.
 */
export const barcodesAfterAdding = (
  barcodes: readonly string[],
  raw: string,
): { barcodes: string[] } | { error: string } => {
  const typed = raw.trim();
  if (typed === "") {
    return { error: "Enter a barcode" };
  }
  const gtin14 = normalizeGtin(typed)?.gtin14;
  if (!gtin14) {
    return { error: `"${typed}" isn't a valid barcode` };
  }
  if (barcodes.includes(gtin14)) {
    return { error: "This product already has that barcode" };
  }
  return { barcodes: [...barcodes, gtin14] };
};

export type BarcodeCheckTone = "success" | "danger" | "neutral";

/** What Check found for one code, worded from this product's point of view. */
export interface BarcodeCheck {
  tone: BarcodeCheckTone;
  message: string;
  /** Present when only an outside catalog knows the code. */
  catalogMatch: { name: string | null; imageUrl: string | null } | null;
}

export const barcodeCheckFor = (
  resolution: ApiBarcodeResolution,
  productId: string | undefined,
): BarcodeCheck => {
  switch (resolution.status) {
    case "product":
      return resolution.product.id === productId
        ? { tone: "success", message: "On this product", catalogMatch: null }
        : {
            tone: "danger",
            message: `Already on "${resolution.product.name}"`,
            catalogMatch: null,
          };
    case "pack":
      return {
        tone: "danger",
        message: `Case code of pack "${resolution.pack.name}"`,
        catalogMatch: null,
      };
    case "candidate": {
      const name = catalogNameFor(resolution.item);
      return {
        tone: "neutral",
        message: name ? `Catalog match: ${name}` : "Catalog match with no name",
        catalogMatch: { name, imageUrl: resolution.item.imageUrl },
      };
    }
    case "unknown":
      return { tone: "neutral", message: "Not in any catalog", catalogMatch: null };
    case "invalid":
      return { tone: "danger", message: "Not a valid barcode", catalogMatch: null };
  }
};

/** Categories already in use, A–Z without repeats, to suggest as you type. */
export const categorySuggestionsFor = (products: readonly { category: string }[]): string[] =>
  [...new Set(products.map((product) => product.category.trim()).filter(Boolean))].sort(
    (a, b) => a.localeCompare(b),
  );

/**
 * A catalog item's name with its brand in front, unless the name already
 * says it ("Doritos Nacho" stays; "Nacho" from Doritos becomes "Doritos Nacho").
 * Null when the catalog has no name.
 */
export const catalogNameFor = ({
  name,
  brand,
}: {
  name: string | null;
  brand: string | null;
}): string | null => {
  if (!name) {
    return null;
  }
  if (!brand || name.toLowerCase().includes(brand.toLowerCase())) {
    return name;
  }
  return `${brand} ${name}`;
};
