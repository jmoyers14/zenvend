import type { Category, CategoryGroup, CategoryInput } from "@zenvend/platform";

export type { Category, CategoryGroup, CategoryInput };

export interface CategoryService {
  list(orgId: string): Promise<Category[]>;
  /**
   * The org's category named `input.name`, ignoring case and surrounding
   * whitespace; created in `input.group` when there is none.
   */
  findOrCreate(orgId: string, input: CategoryInput): Promise<Category>;
}
