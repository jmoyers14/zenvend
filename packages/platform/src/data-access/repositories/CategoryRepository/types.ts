export type CategoryGroup = "drinks" | "snacks" | "other";

/** A product category. Its group is what the Sales tab totals drinks and snacks by. */
export interface Category {
  id: string;
  name: string;
  group: CategoryGroup;
  createdAt: string;
  updatedAt: string;
}

export type CategoryInput = Omit<Category, "id" | "createdAt" | "updatedAt">;
