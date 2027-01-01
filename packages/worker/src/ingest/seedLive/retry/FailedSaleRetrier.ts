import { inject, injectable } from "tsyringe";
import { FAILED_SALE_REPOSITORY_TOKEN, type FailedSaleRepository } from "@zenvend/platform";
import { SaleRecorder } from "../SaleRecorder.ts";
import { type ReportedSale, translateCells } from "../cantaloupeTranslator.ts";

export interface RetryableSales {
  /** Failed rows the translator can read now. */
  readable: { failedSaleId: string; sale: ReportedSale }[];
  /** Why each of the others still can't be read. */
  unreadableReasons: string[];
}

/** Saves rows that once failed and that the translator can now read. */
@injectable()
export class FailedSaleRetrier {
  constructor(
    private readonly recorder: SaleRecorder,
    @inject(FAILED_SALE_REPOSITORY_TOKEN)
    private readonly failedSales: Pick<FailedSaleRepository, "findUnresolved" | "markResolved">,
  ) {}

  /** Writes nothing. */
  async preview(orgId: string): Promise<RetryableSales> {
    const failedSales = await this.failedSales.findUnresolved(orgId, "cantaloupe");
    const result: RetryableSales = { readable: [], unreadableReasons: [] };
    for (const { id, cells } of failedSales) {
      const translated = translateCells(cells);
      if (translated.isReadable) {
        result.readable.push({ failedSaleId: id, sale: translated.sale });
      } else {
        result.unreadableReasons.push(translated.failedSale.reason);
      }
    }
    return result;
  }

  async save(orgId: string, { readable }: Pick<RetryableSales, "readable">): Promise<{ addedCount: number }> {
    let addedCount = 0;
    for (const { failedSaleId, sale } of readable) {
      const { alreadySaved } = await this.recorder.record(orgId, sale);
      await this.recorder.attach(orgId, sale);
      // Last, so a retry that stops partway is picked up by the next one.
      await this.failedSales.markResolved(orgId, failedSaleId);
      addedCount += alreadySaved ? 0 : 1;
    }
    return { addedCount };
  }
}
