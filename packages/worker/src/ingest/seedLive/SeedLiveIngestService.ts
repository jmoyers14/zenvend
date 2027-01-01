import { inject, injectable } from "tsyringe";
import {
  FAILED_SALE_REPOSITORY_TOKEN,
  LOGGER_TOKEN,
  MACHINE_REPOSITORY_TOKEN,
  SALES_CONNECTION_REPOSITORY_TOKEN,
  SALE_REPOSITORY_TOKEN,
  type FailedSaleRepository,
  type Logger,
  type MachineRepository,
  type SaleRepository,
  type SalesConnection,
  type SalesConnectionRepository,
} from "@zenvend/platform";
import { SaleEmailScheduler } from "../../saleEmails/SaleEmailScheduler.ts";
import type { IngestResult } from "../IngestResult.ts";
import { type ReportedSale, translateReport, type TranslatedRow } from "./cantaloupeTranslator.ts";
import { basicLoginFrom, hashPassword, isPasswordCorrect } from "./login.ts";

const MAX_BODY_BYTES = 1024 * 1024;
const MAX_LOGGED_REASON_LENGTH = 40;

/** Compared against when the username is unknown, so that takes as long as a wrong password. */
const NO_PASSWORD_HASH = hashPassword("");

/**
 * Receives the sales Seed Live posts to `/ingest/seed-live/<file name>`.
 *
 * Seed Live may disable a transport that keeps failing, so an unreadable row is
 * still a 200 while we can tell which sale it is. When no row says that, the
 * format has probably changed, and a 422 makes Seed Live report it.
 *
 * Seed Live won't save a transport until its test, marked `reason=TEST`, gets a
 * success reply. The test's body isn't a sale, so nothing in it is saved.
 *
 * Unlike the Clerk flow, the raw body is never stored: it has card data.
 */
@injectable()
export class SeedLiveIngestService {
  constructor(
    @inject(SALES_CONNECTION_REPOSITORY_TOKEN)
    private readonly connections: SalesConnectionRepository,
    @inject(SALE_REPOSITORY_TOKEN)
    private readonly sales: SaleRepository,
    @inject(FAILED_SALE_REPOSITORY_TOKEN)
    private readonly failedSales: FailedSaleRepository,
    @inject(MACHINE_REPOSITORY_TOKEN)
    private readonly machines: Pick<MachineRepository, "findByCardReader">,
    private readonly saleEmails: SaleEmailScheduler,
    @inject(LOGGER_TOKEN)
    private readonly logger: Logger,
  ) {}

  async receive(request: Request): Promise<IngestResult> {
    try {
      return await this.saveDelivery(request);
    } catch (err) {
      this.logger.error({ err }, "failed to save a Seed Live delivery");
      return { status: 500, body: { error: "internal error" } };
    }
  }

  private async saveDelivery(request: Request): Promise<IngestResult> {
    const connection = await this.connectionFor(request);
    if (!connection) {
      return {
        status: 401,
        body: { error: "unauthorized" },
        // Some clients send a login only after being asked for one.
        headers: { "www-authenticate": 'Basic realm="seed-live"' },
      };
    }

    const { orgId } = connection;
    const contentType = request.headers.get("content-type");
    const body = await readBody(request, { maxBytes: MAX_BODY_BYTES });
    if (!body) {
      this.logger.warn({ orgId, contentType }, "rejected a Seed Live delivery over 1 MB");
      return { status: 413, body: { error: "body too large" } };
    }

    const reason = new URL(request.url).searchParams.get("reason");
    if (reason === "TEST") {
      this.logger.info({ orgId, contentType, bodyBytes: body.byteLength }, "received a Seed Live transport test");
      return { status: 200, body: { status: "test received" } };
    }

    const rows = translateReport(new TextDecoder().decode(body));
    const columnCounts = [...new Set(rows.map((row) => row.columnCount))];
    this.logger.info(
      { orgId, contentType, reason: loggableReason(reason), bodyBytes: body.byteLength, columnCounts },
      "received a Seed Live delivery",
    );

    let alreadySavedCount = 0;
    const newSales: ReportedSale[] = [];
    try {
      for (const row of rows) {
        const { alreadySaved } = await this.saveRow(orgId, row);
        alreadySavedCount += alreadySaved ? 1 : 0;
        if (row.isReadable && !alreadySaved) {
          newSales.push(row.sale);
        }
      }
    } finally {
      // Even after a failed row: a redelivery no longer counts these as new.
      await this.saleEmails.scheduleAll(orgId, newSales);
    }
    this.logger.info({ orgId, alreadySavedCount }, "processed a Seed Live delivery");

    const hasIdentifiableSale = rows.some((row) => row.isReadable || row.isIdentifiable);
    if (rows.length > 0 && !hasIdentifiableSale) {
      return { status: 422, body: { error: "no identifiable sales" } };
    }
    return { status: 200, body: { status: "saved" } };
  }

  /** The active connection whose login sent this request. Its org is the only one the request can write to. */
  private async connectionFor(request: Request): Promise<SalesConnection | null> {
    const login = basicLoginFrom(request.headers.get("authorization"));
    if (!login) {
      this.logger.warn("rejected a Seed Live delivery with no Basic login");
      return null;
    }

    const connection = await this.connections.findByUsername(login.username);
    const isCorrect = isPasswordCorrect(login.password, connection?.passwordHash ?? NO_PASSWORD_HASH);
    if (!connection || !isCorrect || connection.disabledAt) {
      this.logger.warn("rejected a Seed Live delivery with a wrong or disabled login");
      return null;
    }
    return connection;
  }

  private async saveRow(orgId: string, row: TranslatedRow): Promise<{ alreadySaved: boolean }> {
    if (row.isReadable) {
      return this.saveSale(orgId, row.sale);
    }
    const { reason } = row.failedSale;
    this.logger.warn({ orgId, reason, columnCount: row.columnCount }, "kept an unreadable Seed Live row");
    await this.failedSales.record(orgId, row.failedSale);
    return { alreadySaved: false };
  }

  /**
   * Saves the sale, then looks up its machine. In that order, a link made at the
   * same moment either finds the sale or is found here. A repeat delivery looks
   * again, in case the first stopped in between.
   */
  private async saveSale(orgId: string, sale: ReportedSale): Promise<{ alreadySaved: boolean }> {
    const result = await this.sales.record(orgId, { ...sale, machineId: null });

    const { source, transactionId, deviceId, soldAt } = sale;
    const machine = await this.machines.findByCardReader(orgId, { provider: source, deviceId });
    if (machine?.cardReaderLinkedAt && soldAt >= machine.cardReaderLinkedAt) {
      await this.sales.attachOne(orgId, { source, transactionId, machineId: machine.id });
    }
    return result;
  }
}

/** Untrusted text made safe to log. Digits are masked too, in case one is ever a card number. */
function loggableReason(reason: string | null): string | null {
  return reason?.slice(0, MAX_LOGGED_REASON_LENGTH).replace(/[^A-Za-z _-]/g, "?") ?? null;
}

/** Null once the body passes `maxBytes`; `content-length` can be absent or wrong. */
async function readBody(request: Request, { maxBytes }: { maxBytes: number }): Promise<Uint8Array | null> {
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  for await (const chunk of request.body ?? []) {
    byteLength += chunk.byteLength;
    if (byteLength > maxBytes) {
      return null;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
