export const CATEGORY_GROUPS = ["drinks", "snacks", "other"] as const;

export type CategoryGroup = (typeof CATEGORY_GROUPS)[number];

/** A product category. Its group is what the Sales tab totals drinks and snacks by. */
export interface Category {
  id: string;
  name: string;
  group: CategoryGroup;
  createdAt: string;
  updatedAt: string;
}

export type CategoryInput = Omit<Category, "id" | "createdAt" | "updatedAt">;
