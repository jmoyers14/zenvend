import { normalizeGtin } from "@zenvend/domain";
import type { PackRepository, ProductRepository } from "@zenvend/platform";
import { ServiceError } from "./errors.ts";

/**
 * A barcode belongs to at most one product or pack per org, so one code can
 * never mean both a can and a case. Enforced here rather than by a unique
 * index, which would also count soft-deleted records and burn their codes.
 */

interface BarcodeRepositories {
  products: ProductRepository;
  packs: PackRepository;
}

/** The product or pack the codes are being saved on; its own codes don't conflict. */
interface BarcodeCarrier {
  kind: "product" | "pack";
  /** Null while creating. */
  id: string | null;
}

interface NamedRecord {
  id: string;
  name: string;
}

/** The codes as GTIN-14s, without repeats, in the order given. */
export const normalizeBarcodes = (rawCodes: readonly string[]): string[] => [
  ...new Set(rawCodes.map(normalizeBarcode)),
];

export const normalizeBarcode = (raw: string): string => {
  const normalized = normalizeGtin(raw);
  if (!normalized) {
    throw new ServiceError("BAD_REQUEST", `Invalid barcode: ${raw.trim()}`);
  }
  return normalized.gtin14;
};

/** Throws CONFLICT for the first code another product or pack already carries. */
export const ensureBarcodesAreFree = async (
  repositories: BarcodeRepositories,
  orgId: string,
  gtin14s: readonly string[],
  carrier: BarcodeCarrier,
): Promise<void> => {
  const holders = await Promise.all(
    gtin14s.map(async (gtin14) => {
      const [product, pack] = await Promise.all([
        repositories.products.findByBarcode(orgId, gtin14),
        repositories.packs.findByBarcode(orgId, gtin14),
      ]);
      return { gtin14, product, pack };
    }),
  );
  for (const { gtin14, ...holder } of holders) {
    const message = conflictMessage(gtin14, carrier, holder);
    if (message) {
      throw new ServiceError("CONFLICT", message);
    }
  }
};

// Worded from the carrier's side; a clash with its own kind is reported first.
const conflictMessage = (
  gtin14: string,
  carrier: BarcodeCarrier,
  { product, pack }: { product: NamedRecord | null; pack: NamedRecord | null },
): string | null => {
  if (carrier.kind === "product") {
    if (product && product.id !== carrier.id) {
      return `Barcode ${gtin14} is already on "${product.name}"`;
    }
    if (pack) {
      return `Barcode ${gtin14} is the case code of pack "${pack.name}"`;
    }
    return null;
  }
  if (pack && pack.id !== carrier.id) {
    return `Barcode ${gtin14} is already on pack "${pack.name}"`;
  }
  if (product) {
    return `Barcode ${gtin14} is the unit code of "${product.name}"`;
  }
  return null;
};
