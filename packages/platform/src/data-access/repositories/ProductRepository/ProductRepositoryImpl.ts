import { injectable } from "tsyringe";
import type { Types } from "mongoose";
import { CategoryModel } from "../../models/Category.ts";
import { ProductModel } from "../../models/Product.ts";
import { toId } from "../../utils/ids.ts";
import type {
  Product,
  ProductInput,
  ProductRepository,
} from "./ProductRepository.ts";

type ProductDoc = {
  _id: Types.ObjectId;
  name: string;
  barcodes?: string[];
  /** Optional: rows the category migration has not reached yet have none. */
  categoryId?: Types.ObjectId;
  /** The free-text category those rows still carry. */
  category?: string;
  taxClass?: string | null;
  imageUrl?: string | null;
  defaultPriceCents: number;
  active: boolean;
  /** Optional: rows written before the field became required have no key. */
  tracksExpiration?: boolean;
  createdAt: Date;
  updatedAt: Date;
};

@injectable()
export class ProductRepositoryImpl implements ProductRepository {
  async findByOrg(orgId: string): Promise<Product[]> {
    const docs = await ProductModel.find({ orgId, deletedAt: null })
      .sort({ name: 1 })
      .lean<ProductDoc[]>();
    return this.productsFrom(orgId, docs);
  }

  async findById(orgId: string, id: string): Promise<Product | null> {
    const doc = await ProductModel.findOne({
      _id: id,
      orgId,
      deletedAt: null,
    }).lean<ProductDoc | null>();
    return doc ? this.productFrom(orgId, doc) : null;
  }

  async findByBarcode(orgId: string, gtin14: string): Promise<Product | null> {
    const doc = await ProductModel.findOne({
      orgId,
      barcodes: gtin14,
      deletedAt: null,
    }).lean<ProductDoc | null>();
    return doc ? this.productFrom(orgId, doc) : null;
  }

  async findExistingIds(orgId: string, ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) {
      return new Set();
    }
    const docs = await ProductModel.find(
      { _id: { $in: ids }, orgId, deletedAt: null },
      { _id: 1 },
    ).lean<{ _id: Types.ObjectId }[]>();
    return new Set(docs.map((doc) => toId(doc._id)));
  }

  async findExistingIdsIncludingDeleted(
    orgId: string,
    ids: string[],
  ): Promise<Set<string>> {
    if (ids.length === 0) {
      return new Set();
    }
    const docs = await ProductModel.find(
      { _id: { $in: ids }, orgId },
      { _id: 1 },
    ).lean<{ _id: Types.ObjectId }[]>();
    return new Set(docs.map((doc) => toId(doc._id)));
  }

  async findByIdsIncludingDeleted(
    orgId: string,
    ids: string[],
  ): Promise<Product[]> {
    // Guarded because `$in: []` matches nothing but still costs a round trip,
    // and every caller here can legitimately have no ids.
    if (ids.length === 0) {
      return [];
    }
    // Note the deliberate absence of `deletedAt: null` — that omission is the
    // whole point of the method.
    const docs = await ProductModel.find({
      _id: { $in: ids },
      orgId,
    }).lean<ProductDoc[]>();
    return this.productsFrom(orgId, docs);
  }

  async create(orgId: string, data: ProductInput): Promise<Product> {
    const doc = await ProductModel.create({ orgId, ...data });
    return this.productFrom(orgId, doc.toObject() as ProductDoc);
  }

  async update(
    orgId: string,
    id: string,
    data: ProductInput,
  ): Promise<Product | null> {
    const doc = await ProductModel.findOneAndUpdate(
      { _id: id, orgId, deletedAt: null },
      data,
      { returnDocument: "after" },
    ).lean<ProductDoc | null>();
    return doc ? this.productFrom(orgId, doc) : null;
  }

  async attachBarcode(
    orgId: string,
    id: string,
    gtin14: string,
  ): Promise<Product | null> {
    const doc = await ProductModel.findOneAndUpdate(
      { _id: id, orgId, deletedAt: null },
      { $addToSet: { barcodes: gtin14 } },
      { returnDocument: "after" },
    ).lean<ProductDoc | null>();
    return doc ? this.productFrom(orgId, doc) : null;
  }

  async softDelete(orgId: string, id: string): Promise<void> {
    await ProductModel.updateOne(
      { _id: id, orgId, deletedAt: null },
      { deletedAt: new Date() },
    );
  }

  private async productFrom(orgId: string, doc: ProductDoc): Promise<Product> {
    const [product] = await this.productsFrom(orgId, [doc]);
    return product!;
  }

  private async productsFrom(orgId: string, docs: ProductDoc[]): Promise<Product[]> {
    const categoryIds = docs.flatMap((doc) => (doc.categoryId ? [doc.categoryId] : []));
    if (categoryIds.length === 0) {
      return docs.map((doc) => toProduct(doc, new Map()));
    }
    const categories = await CategoryModel.find(
      { _id: { $in: categoryIds }, orgId },
      { name: 1 },
    ).lean<{ _id: Types.ObjectId; name: string }[]>();
    const categoryNames = new Map(
      categories.map((category) => [toId(category._id), category.name]),
    );
    return docs.map((doc) => toProduct(doc, categoryNames));
  }
}

function toProduct(
  doc: ProductDoc,
  categoryNames: Map<string, string>,
): Product {
  const categoryId = toId(doc.categoryId);
  // Falls back to the free-text name until the migration reaches the row.
  const category = (categoryId && categoryNames.get(categoryId)) ?? doc.category ?? "";
  return {
    id: toId(doc._id),
    name: doc.name,
    barcodes: doc.barcodes ?? [],
    category,
    taxClass: doc.taxClass ?? null,
    imageUrl: doc.imageUrl ?? null,
    defaultPriceCents: doc.defaultPriceCents,
    active: doc.active,
    // Covers rows read between deploy and backfill. Matches the schema
    // default so the two cannot disagree.
    tracksExpiration: doc.tracksExpiration ?? true,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}
