import type { Category, CategoryInput } from "./types.ts";

export * from "./types.ts";

/**
 * Persistence boundary for categories. Org-scoped. Names match ignoring case
 * and surrounding whitespace.
 */
export interface CategoryRepository {
  findByOrg(orgId: string): Promise<Category[]>;
  /**
   * The category matching `input.name`, created with `input.group` when there
   * is none. An existing category keeps its own name and group.
   */
  findOrCreate(orgId: string, input: CategoryInput): Promise<Category>;
}
