import { inject, injectable } from "tsyringe";
import {
  FAILED_SALE_REPOSITORY_TOKEN,
  type FailedSaleRepository,
  type Sale,
  SALE_REPOSITORY_TOKEN,
  type SaleRepository,
} from "@zenvend/platform";
import { type SaleAttachment, SaleRecorder } from "../SaleRecorder.ts";
import type { ReportedSale } from "../cantaloupeTranslator.ts";
import type { ExportedTransaction } from "./lineItemExport.ts";

export interface NewSale {
  sale: ReportedSale;
  attachment: SaleAttachment;
}

export interface UnreadableTransaction {
  lineNumbers: number[];
  reason: string;
  /** `"none"` means it is only listed: no failed sale is kept for it. */
  failedSale: "to-keep" | "already-kept" | "none";
}

/** What importing a file would do with one reader's transactions. */
export interface ReaderPreview {
  /** Null for rows that don't reliably say. */
  deviceId: string | null;
  newSales: NewSale[];
  /** Includes saved sales whose rows in this file can't be read. */
  alreadySavedCount: number;
  /** How many of those have no machine but would get one. */
  savedToAttachCount: number;
  unreadable: UnreadableTransaction[];
}

export interface ImportResult {
  addedCount: number;
  /** Unreadable transactions newly kept as failed sales. */
  keptCount: number;
  /** Sales saved before that had no machine and now have one. */
  attachedCount: number;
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
    const keptTransactionIds = await this.keptTransactionIds(orgId);
    const readers = new Map<string | null, ReaderPreview>();
    for (const transaction of transactions) {
      const deviceId = transaction.isReadable ? transaction.sale.deviceId : transaction.deviceId;
      const reader = readers.get(deviceId) ?? { deviceId, newSales: [], alreadySavedCount: 0, savedToAttachCount: 0, unreadable: [] };
      readers.set(deviceId, reader);

      const transactionId = transactionIdOf(transaction);
      const saved = transactionId && (await this.savedCopyOf(orgId, transactionId));
      if (saved) {
        reader.alreadySavedCount += 1;
        reader.savedToAttachCount += (await this.canAttach(orgId, saved)) ? 1 : 0;
        continue;
      }
      if (!transaction.isReadable) {
        const { lineNumbers, reason } = transaction;
        reader.unreadable.push({ lineNumbers, reason, failedSale: failedSaleStateOf(transaction, keptTransactionIds) });
        continue;
      }
      const { sale } = transaction;
      reader.newSales.push({ sale, attachment: await this.recorder.attachmentFor(orgId, sale) });
    }
    return [...readers.values()];
  }

  /**
   * Never changes a saved sale, except to give one a machine when it has none,
   * as an import that stopped partway leaves it. That goes by the saved time: the
   * file's is a few seconds off.
   */
  async save(orgId: string, transactions: ExportedTransaction[]): Promise<ImportResult> {
    const keptTransactionIds = await this.keptTransactionIds(orgId);
    let addedCount = 0;
    let keptCount = 0;
    let attachedCount = 0;
    for (const transaction of transactions) {
      const transactionId = transactionIdOf(transaction);
      const saved = transactionId && (await this.savedCopyOf(orgId, transactionId));
      if (saved) {
        if (await this.canAttach(orgId, saved)) {
          await this.recorder.attach(orgId, saved);
          attachedCount += 1;
        }
        continue;
      }
      if (!transaction.isReadable) {
        if (transaction.failedSale && failedSaleStateOf(transaction, keptTransactionIds) === "to-keep") {
          await this.failedSales.record(orgId, transaction.failedSale);
          keptCount += 1;
        }
        continue;
      }
      const { alreadySaved } = await this.recorder.record(orgId, transaction.sale);
      if (!alreadySaved) {
        await this.recorder.attach(orgId, transaction.sale);
        addedCount += 1;
      }
    }
    return { addedCount, keptCount, attachedCount };
  }

  /**
   * Transactions already waiting as failed sales. Compared by number, because the
   * live copy's other cells differ slightly from the file's.
   */
  private async keptTransactionIds(orgId: string): Promise<Set<string>> {
    const failedSales = await this.failedSales.findUnresolved(orgId, "cantaloupe");
    return new Set(failedSales.flatMap(({ cells }) => cells[1] ?? []));
  }

  private savedCopyOf(orgId: string, transactionId: string): Promise<Sale | null> {
    return this.sales.findByTransaction(orgId, { source: "cantaloupe", transactionId });
  }

  private async canAttach(orgId: string, saved: Sale): Promise<boolean> {
    if (saved.machineId) {
      return false;
    }
    const { machineId } = await this.recorder.attachmentFor(orgId, saved);
    return machineId !== null;
  }
}

function transactionIdOf(transaction: ExportedTransaction): string | null {
  return transaction.isReadable ? transaction.sale.transactionId : transaction.transactionId;
}

function failedSaleStateOf(
  { failedSale, transactionId }: Extract<ExportedTransaction, { isReadable: false }>,
  keptTransactionIds: Set<string>,
): UnreadableTransaction["failedSale"] {
  if (!failedSale) {
    return "none";
  }
  return transactionId && keptTransactionIds.has(transactionId) ? "already-kept" : "to-keep";
}
