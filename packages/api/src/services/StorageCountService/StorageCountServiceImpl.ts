import { inject, injectable } from "tsyringe";
import { businessDayToday } from "@zenvend/domain";
import {
  PRODUCT_REPOSITORY_TOKEN,
  STORAGE_COUNT_REPOSITORY_TOKEN,
} from "@zenvend/platform";
import type {
  ProductRepository,
  StorageCount,
  StorageCountRepository,
  StorageCountUpdate,
} from "@zenvend/platform";
import { isDuplicateKey, ServiceError } from "../errors.ts";
import type {
  StorageCountDraft,
  StorageCountEdit,
  StorageCountService,
} from "./StorageCountService.ts";

@injectable()
export class StorageCountServiceImpl implements StorageCountService {
  constructor(
    @inject(STORAGE_COUNT_REPOSITORY_TOKEN)
    private readonly counts: StorageCountRepository,
    @inject(PRODUCT_REPOSITORY_TOKEN)
    private readonly products: ProductRepository,
  ) {}

  list(orgId: string): Promise<StorageCount[]> {
    return this.counts.findByOrg(orgId);
  }

  async get(orgId: string, id: string): Promise<StorageCount> {
    const count = await this.counts.findById(orgId, id);
    if (!count) {
      throw new ServiceError("NOT_FOUND", "Storage count not found");
    }
    return count;
  }

  async create(orgId: string, draft: StorageCountDraft): Promise<StorageCount> {
    // A retry gets its original back verbatim, without re-validating it.
    const replay = await this.counts.findByClientRequestId(orgId, draft.clientRequestId);
    if (replay) {
      return replay;
    }
    const sameDay = await this.counts.findByDay(orgId, draft.countedOn);
    if (sameDay) {
      return sameDay;
    }

    const stored = await this.buildStored(orgId, draft);
    try {
      return await this.counts.create(orgId, {
        ...stored,
        status: "draft",
        clientRequestId: draft.clientRequestId,
      });
    } catch (error) {
      if (!isDuplicateKey(error)) {
        throw error;
      }
      // Two creates raced past the reads above; the unique indexes picked a winner.
      const winner =
        (await this.counts.findByClientRequestId(orgId, draft.clientRequestId)) ??
        (await this.counts.findByDay(orgId, draft.countedOn));
      if (!winner) {
        throw error;
      }
      return winner;
    }
  }

  async update(orgId: string, id: string, edit: StorageCountEdit): Promise<StorageCount> {
    const existing = await this.get(orgId, id);
    const stored = await this.buildStored(orgId, edit);
    return this.write(orgId, id, { ...stored, status: existing.status });
  }

  async complete(orgId: string, id: string): Promise<StorageCount> {
    const existing = await this.get(orgId, id);
    const { countedOn, lines, notes } = existing;
    return this.write(orgId, id, { countedOn, lines, notes, status: "complete" });
  }

  async remove(orgId: string, id: string): Promise<void> {
    await this.counts.softDelete(orgId, id);
  }

  private async write(orgId: string, id: string, data: StorageCountUpdate): Promise<StorageCount> {
    try {
      const updated = await this.counts.update(orgId, id, data);
      if (!updated) {
        throw new ServiceError("NOT_FOUND", "Storage count not found");
      }
      return updated;
    } catch (error) {
      if (isDuplicateKey(error)) {
        throw new ServiceError("CONFLICT", `There's already a storage count for ${data.countedOn}`);
      }
      throw error;
    }
  }

  /** Validates an edit into the stored fields an edit may write. */
  private async buildStored(
    orgId: string,
    edit: StorageCountEdit,
  ): Promise<Omit<StorageCountUpdate, "status">> {
    if (edit.countedOn > businessDayToday()) {
      throw new ServiceError("BAD_REQUEST", `${edit.countedOn} hasn't happened yet`);
    }
    const badUnits = edit.lines.find((line) => !Number.isInteger(line.units) || line.units < 0);
    if (badUnits) {
      throw new ServiceError("BAD_REQUEST", `Units must be a whole number, 0 or more (got ${badUnits.units})`);
    }

    const productIds = edit.lines.map((line) => line.productId);
    const repeated = productIds.find((productId, index) => productIds.indexOf(productId) !== index);
    if (repeated) {
      throw new ServiceError("BAD_REQUEST", `Product ${repeated} is listed twice`);
    }
    // Deleted products included: a count made before the delete must stay editable.
    const known = await this.products.findExistingIdsIncludingDeleted(orgId, productIds);
    const unknown = productIds.filter((productId) => !known.has(productId));
    if (unknown.length > 0) {
      throw new ServiceError("BAD_REQUEST", `Unknown product(s): ${unknown.join(", ")}`);
    }

    const notes = edit.notes?.trim();
    return { countedOn: edit.countedOn, lines: edit.lines, notes: notes ? notes : null };
  }
}
