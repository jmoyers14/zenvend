import type { CategoryGroup, Product } from "@zenvend/platform";

export type { Product };

/**
 * A product as a client writes it: the category by name. `categoryGroup` is
 * used only when that name creates a new category; it defaults to "other".
 */
export type ProductDraft = Omit<Product, "id" | "createdAt" | "updatedAt"> & {
  categoryGroup?: CategoryGroup;
};

export interface ProductService {
  list(orgId: string): Promise<Product[]>;
  get(orgId: string, id: string): Promise<Product | null>;
  create(orgId: string, draft: ProductDraft): Promise<Product>;
  update(orgId: string, id: string, draft: ProductDraft): Promise<Product>;
  remove(orgId: string, id: string): Promise<void>;
  attachBarcode(orgId: string, id: string, code: string): Promise<Product>;
}
