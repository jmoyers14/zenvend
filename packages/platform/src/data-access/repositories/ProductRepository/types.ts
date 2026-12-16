/**
 * Product entity — plain data, free of Mongoose types. Unit cost is NOT a
 * field: it's derived from purchases as a weighted average.
 */
export interface Product {
  id: string;
  name: string;
  /** UNIT barcodes (on the single item), normalized to GTIN-14. */
  barcodes: string[];
  /** The category's name. */
  category: string;
  /** Feeds California's vending tax rules (CDTFA pub. 118) in reporting. */
  taxClass: string | null;
  imageUrl: string | null;
  defaultPriceCents: number;
  active: boolean;
  /** Whether slot lines for this product are expected to carry a best-by. */
  tracksExpiration: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ProductInput = Omit<
  Product,
  "id" | "category" | "createdAt" | "updatedAt"
> & { categoryId: string };
