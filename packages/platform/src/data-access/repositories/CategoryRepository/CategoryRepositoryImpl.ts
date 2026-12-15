import { injectable } from "tsyringe";
import type { Types } from "mongoose";
import { CategoryModel } from "../../models/Category.ts";
import { toId } from "../../utils/ids.ts";
import type {
  Category,
  CategoryGroup,
  CategoryInput,
  CategoryRepository,
} from "./CategoryRepository.ts";

type CategoryDoc = {
  _id: Types.ObjectId;
  name: string;
  group: CategoryGroup;
  createdAt: Date;
  updatedAt: Date;
};

const DUPLICATE_KEY = 11000;

@injectable()
export class CategoryRepositoryImpl implements CategoryRepository {
  async findByOrg(orgId: string): Promise<Category[]> {
    const docs = await CategoryModel.find({ orgId })
      .sort({ nameKey: 1 })
      .lean<CategoryDoc[]>();
    return docs.map(toCategory);
  }

  async findOrCreate(orgId: string, input: CategoryInput): Promise<Category> {
    try {
      return await this.upsert(orgId, input);
    } catch (error) {
      // Two saves creating the same new name at once: both upsert, the unique
      // index rejects the loser, and its retry finds the winner's row.
      if ((error as { code?: number }).code !== DUPLICATE_KEY) {
        throw error;
      }
      return this.upsert(orgId, input);
    }
  }

  private async upsert(orgId: string, input: CategoryInput): Promise<Category> {
    const name = input.name.trim();
    const now = new Date();
    // Timestamps set by hand: Mongoose's would bump updatedAt on every match.
    const doc = await CategoryModel.findOneAndUpdate(
      { orgId, nameKey: categoryKeyFor(name) },
      { $setOnInsert: { name, group: input.group, createdAt: now, updatedAt: now } },
      { upsert: true, returnDocument: "after", timestamps: false },
    ).lean<CategoryDoc>();
    return toCategory(doc);
  }
}

function categoryKeyFor(name: string): string {
  return name.trim().toLowerCase();
}

function toCategory(doc: CategoryDoc): Category {
  return {
    id: toId(doc._id),
    name: doc.name,
    group: doc.group,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}
