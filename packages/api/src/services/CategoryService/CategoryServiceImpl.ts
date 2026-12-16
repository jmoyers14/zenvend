import { inject, injectable } from "tsyringe";
import { CATEGORY_REPOSITORY_TOKEN } from "@zenvend/platform";
import type {
  Category,
  CategoryInput,
  CategoryRepository,
} from "@zenvend/platform";
import { ServiceError } from "../errors.ts";
import type { CategoryService } from "./CategoryService.ts";

@injectable()
export class CategoryServiceImpl implements CategoryService {
  constructor(
    @inject(CATEGORY_REPOSITORY_TOKEN)
    private readonly categories: CategoryRepository,
  ) {}

  list(orgId: string): Promise<Category[]> {
    return this.categories.findByOrg(orgId);
  }

  async findOrCreate(orgId: string, input: CategoryInput): Promise<Category> {
    const name = input.name.trim();
    if (name === "") {
      throw new ServiceError("BAD_REQUEST", "Enter a category");
    }
    return this.categories.findOrCreate(orgId, { name, group: input.group });
  }
}
