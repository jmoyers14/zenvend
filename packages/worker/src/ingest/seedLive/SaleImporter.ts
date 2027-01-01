import { inject, injectable } from "tsyringe";
import {
  FAILED_SALE_REPOSITORY_TOKEN,
  type FailedSaleRepository,
  SALE_REPOSITORY_TOKEN,
  type SaleRepository,
} from "@zenvend/platform";
import { type SaleAttachment, SaleRecorder } from "./SaleRecorder.ts";
import type { ReportedSale } from "./cantaloupeTranslator.ts";
import type { ExportedTransaction } from "./lineItemExport.ts";

export interface NewSale {
  sale: ReportedSale;
  attachment: SaleAttachment;
}

/** What importing a file would do with one reader's transactions. */
export interface ReaderPreview {
  /** Null for rows that don't reliably say. */
  deviceId: string | null;
  newSales: NewSale[];
  alreadySavedCount: number;
  unreadable: { lineNumbers: number[]; reason: string }[];
}

/** Saves the transactions of an exported file that aren't saved yet. */
@injectable()
export class SaleImporter {
  constructor(
    private readonly recorder: SaleRecorder,
    @inject(SALE_REPOSITORY_TOKEN)
    private readonly sales: Pick<SaleRepository, "findByTransaction">,
    @inject(FAILED_SALE_REPOSITORY_TOKEN)
    private readonly failedSales: Pick<FailedSaleRepository, "record" | "findUnresolved">,
  ) {}

  /** Writes nothing. */
  async preview(orgId: string, transactions: ExportedTransaction[]): Promise<ReaderPreview[]> {
    const readers = new Map<string | null, ReaderPreview>();
    for (const transaction of transactions) {
      const deviceId = transaction.isReadable ? transaction.sale.deviceId : transaction.deviceId;
      const reader = readers.get(deviceId) ?? { deviceId, newSales: [], alreadySavedCount: 0, unreadable: [] };
      readers.set(deviceId, reader);

      if (!transaction.isReadable) {
        const { lineNumbers, reason } = transaction;
        reader.unreadable.push({ lineNumbers, reason });
        continue;
      }
      const { sale } = transaction;
      if (await this.isSaved(orgId, sale.transactionId)) {
        reader.alreadySavedCount += 1;
        continue;
      }
      reader.newSales.push({ sale, attachment: await this.recorder.attachmentFor(orgId, sale) });
    }
    return [...readers.values()];
  }

  /**
   * Leaves saved sales exactly as they are, without looking for their machine
   * again: the file's times are a few seconds off the live ones.
   */
  async save(orgId: string, transactions: ExportedTransaction[]): Promise<{ addedCount: number }> {
    const keptTransactionIds = await this.keptTransactionIds(orgId);
    let addedCount = 0;
    for (const transaction of transactions) {
      const transactionId = transaction.isReadable ? transaction.sale.transactionId : transaction.transactionId;
      if (transactionId && (await this.isSaved(orgId, transactionId))) {
        continue;
      }
      if (!transaction.isReadable) {
        if (transaction.failedSale && transactionId && !keptTransactionIds.has(transactionId)) {
          await this.failedSales.record(orgId, transaction.failedSale);
        }
        continue;
      }
      const { alreadySaved } = await this.recorder.record(orgId, transaction.sale);
      if (!alreadySaved) {
        await this.recorder.attach(orgId, transaction.sale);
        addedCount += 1;
      }
    }
    return { addedCount };
  }

  /**
   * Transactions already waiting as failed sales. Compared by number, because the
   * live copy's other cells differ slightly from the file's.
   */
  private async keptTransactionIds(orgId: string): Promise<Set<string>> {
    const failedSales = await this.failedSales.findUnresolved(orgId, "cantaloupe");
    return new Set(failedSales.flatMap(({ cells }) => cells[1] ?? []));
  }

  private async isSaved(orgId: string, transactionId: string): Promise<boolean> {
    const saved = await this.sales.findByTransaction(orgId, { source: "cantaloupe", transactionId });
    return saved !== null;
  }
}
