import { inject, injectable } from "tsyringe";
import { normalizeGtin } from "@zenvend/domain";
import {
  PACK_REPOSITORY_TOKEN,
  PLANOGRAM_REPOSITORY_TOKEN,
  PRODUCT_REPOSITORY_TOKEN,
} from "@zenvend/platform";
import type {
  PackRepository,
  PlanogramRepository,
  Product,
  ProductInput,
  ProductRepository,
} from "@zenvend/platform";
import { ServiceError } from "../errors.ts";
import type { ProductService } from "./ProductService.ts";

/**
 * Product business rules:
 *  - normalize text fields;
 *  - unit barcodes are validated and normalized to GTIN-14, and each must be
 *    unique across products AND against pack case codes — one barcode can
 *    never mean both a can and a case;
 *  - a product can't be removed while it sits inside an active pack, or while
 *    a machine is CURRENTLY selling it (present in any machine's latest
 *    planogram version). Products only in historical versions can go — soft
 *    delete keeps them resolvable for past-data reads.
 */
@injectable()
export class ProductServiceImpl implements ProductService {
  constructor(
    @inject(PRODUCT_REPOSITORY_TOKEN)
    private readonly products: ProductRepository,
    @inject(PLANOGRAM_REPOSITORY_TOKEN)
    private readonly planograms: PlanogramRepository,
    @inject(PACK_REPOSITORY_TOKEN)
    private readonly packs: PackRepository,
  ) {}

  list(orgId: string): Promise<Product[]> {
    return this.products.findByOrg(orgId);
  }

  get(orgId: string, id: string): Promise<Product | null> {
    return this.products.findById(orgId, id);
  }

  async create(orgId: string, input: ProductInput): Promise<Product> {
    return this.products.create(orgId, await this.validate(orgId, input, null));
  }

  async update(
    orgId: string,
    id: string,
    input: ProductInput,
  ): Promise<Product> {
    const updated = await this.products.update(
      orgId,
      id,
      await this.validate(orgId, input, id),
    );
    if (!updated) {
      throw new ServiceError("NOT_FOUND", "Product not found");
    }
    return updated;
  }

  async remove(orgId: string, id: string): Promise<void> {
    const packCount = await this.packs.countByProduct(orgId, id);
    if (packCount > 0) {
      throw new ServiceError(
        "CONFLICT",
        `Product is inside ${packCount} pack(s); remove it from them first`,
      );
    }
    const current = await this.planograms.findCurrentByOrg(orgId);
    const inUse = current.some((planogram) =>
      planogram.slots.some((slot) => slot.productId === id),
    );
    if (inUse) {
      throw new ServiceError(
        "CONFLICT",
        "Product is in a machine's current planogram; swap it out first",
      );
    }
    await this.products.softDelete(orgId, id);
  }

  /**
   * Add a scanned unit code to an existing product, touching nothing else.
   * Server-side and in place, so neither a stale client copy nor a second
   * attach at the same moment can drop a code.
   */
  async attachBarcode(orgId: string, id: string, code: string): Promise<Product> {
    const gtin14 = normalizeBarcode(code);
    await this.ensureBarcodeIsFree(orgId, gtin14, id);
    const updated = await this.products.addBarcode(orgId, id, gtin14);
    if (!updated) {
      throw new ServiceError("NOT_FOUND", "Product not found");
    }
    return updated;
  }

  private async validate(
    orgId: string,
    input: ProductInput,
    excludeId: string | null,
  ): Promise<ProductInput> {
    const data = normalize(input);
    const barcodes: string[] = [];
    for (const raw of data.barcodes) {
      const gtin14 = normalizeBarcode(raw);
      if (barcodes.includes(gtin14)) {
        continue;
      }
      await this.ensureBarcodeIsFree(orgId, gtin14, excludeId);
      barcodes.push(gtin14);
    }
    return { ...data, barcodes };
  }

  /** No other product, and no pack at all, may carry the code. */
  private async ensureBarcodeIsFree(
    orgId: string,
    gtin14: string,
    productId: string | null,
  ): Promise<void> {
    const [productWithCode, packWithCode] = await Promise.all([
      this.products.findByBarcode(orgId, gtin14),
      this.packs.findByBarcode(orgId, gtin14),
    ]);
    if (productWithCode && productWithCode.id !== productId) {
      throw new ServiceError(
        "CONFLICT",
        `Barcode ${gtin14} is already on "${productWithCode.name}"`,
      );
    }
    if (packWithCode) {
      throw new ServiceError(
        "CONFLICT",
        `Barcode ${gtin14} is the case code of pack "${packWithCode.name}"`,
      );
    }
  }
}

function normalizeBarcode(raw: string): string {
  const normalized = normalizeGtin(raw);
  if (!normalized) {
    throw new ServiceError("BAD_REQUEST", `Invalid barcode: ${raw.trim()}`);
  }
  return normalized.gtin14;
}

function normalize(input: ProductInput): ProductInput {
  const clean = (value: string | null): string | null => {
    const trimmed = value?.trim();
    return trimmed ? trimmed : null;
  };
  return {
    name: input.name.trim(),
    barcodes: input.barcodes,
    category: input.category.trim(),
    taxClass: clean(input.taxClass),
    imageUrl: clean(input.imageUrl),
    defaultPriceCents: input.defaultPriceCents,
    active: input.active,
    tracksExpiration: input.tracksExpiration,
  };
}
