import { injectable } from "tsyringe";
import type { Types } from "mongoose";
import type { RemovalReason } from "@zenvend/domain";
import { VisitModel } from "../../models/Visit.ts";
import { toId } from "../../utils/ids.ts";
import { instantBounds } from "../../utils/ranges.ts";
import type {
  LastVisitWithUncountedLines,
  VisitLine,
  Visit,
  VisitInput,
  VisitListFilter,
  VisitRange,
  VisitRepository,
} from "./VisitRepository.ts";

type VisitDoc = {
  _id: Types.ObjectId;
  machineId: Types.ObjectId;
  locationId: Types.ObjectId;
  planogramId?: Types.ObjectId | null;
  countedAt: Date;
  recordedByUserId: string;
  lines: {
    slotCode: string;
    productId: Types.ObjectId;
    remaining: number;
    added: number;
    removed?: number | null;
    removedReason?: RemovalReason | null;
    priceCents: number;
    par?: number | null;
    /** Optional for the same reason as the fields above: lines written before
     *  the field existed have no such key. */
    bestBy?: string | null;
  }[];
  notes?: string | null;
  clientRequestId: string;
  createdAt: Date;
  updatedAt: Date;
};

/**
 * The total order the calculation engine requires. countedAt alone is not a
 * total order — two machines on one route get stamped the same minute, and an
 * outbox submitting a backlog can replay several visits at the same instant —
 * so createdAt and _id break the tie deterministically. Without a stable
 * tiebreaker two reads of the same data can pair visits differently and
 * produce two different sold figures for the same interval.
 */
const ASCENDING = { countedAt: 1, createdAt: 1, _id: 1 } as const;

/** Same order reversed, for the "newest" and "predecessor" single-doc reads. */
const DESCENDING = { countedAt: -1, createdAt: -1, _id: -1 } as const;

/**
 * Filter for the org-wide visit list. Exported for unit testing: there is no
 * Mongo harness at this layer, and an accidentally-bounded range or a dropped
 * `deletedAt` is invisible until someone's history goes missing.
 */
export function visitListFilter(
  orgId: string,
  filter: VisitListFilter = {},
): Record<string, unknown> {
  const query: Record<string, unknown> = { orgId, deletedAt: null };
  if (filter.machineId) {
    query.machineId = filter.machineId;
  }
  const range = instantBounds(filter);
  if (range) {
    query.countedAt = range;
  }
  return query;
}

/**
 * Filter for one machine's window. Note what is NOT here: the predecessor.
 * `from` bounds the window inclusively, and the visit before it is fetched by
 * a separate read — see `findByMachineAscending`.
 */
export function visitWindowFilter(
  orgId: string,
  machineId: string,
  range: VisitRange = {},
): Record<string, unknown> {
  const query: Record<string, unknown> = {
    orgId,
    machineId,
    deletedAt: null,
  };
  const bounds = instantBounds(range);
  if (bounds) {
    query.countedAt = bounds;
  }
  return query;
}

/**
 * Filter for the one visit STRICTLY before a window opens — the baseline the
 * window's first interval is measured against. Strictly before, because a
 * visit stamped exactly at `from` is already inside the window.
 */
export function visitPredecessorFilter(
  orgId: string,
  machineId: string,
  from: string,
): Record<string, unknown> {
  return {
    orgId,
    machineId,
    deletedAt: null,
    countedAt: { $lt: new Date(from) },
  };
}

@injectable()
export class VisitRepositoryImpl implements VisitRepository {
  async findByOrg(orgId: string, filter: VisitListFilter = {}): Promise<Visit[]> {
    const query = VisitModel.find(visitListFilter(orgId, filter)).sort(DESCENDING);
    if (filter.limit) {
      query.limit(filter.limit);
    }
    const docs = await query.lean<VisitDoc[]>();
    return docs.map(toVisit);
  }

  async findByMachineAscending(
    orgId: string,
    machineId: string,
    range: VisitRange = {},
  ): Promise<Visit[]> {
    const docs = await VisitModel.find(visitWindowFilter(orgId, machineId, range))
      .sort(ASCENDING)
      .lean<VisitDoc[]>();

    // The window's first visit has no in-window predecessor, so on its own it
    // would report `first-visit` and book zero revenue for a real interval.
    // One extra read supplies the baseline; it is NOT part of the window, but
    // the engine needs it present to pair against.
    if (range.from) {
      const previous = await VisitModel.findOne(
        visitPredecessorFilter(orgId, machineId, range.from),
      )
        .sort(DESCENDING)
        .lean<VisitDoc | null>();
      if (previous) {
        return [toVisit(previous), ...docs.map(toVisit)];
      }
    }

    return docs.map(toVisit);
  }

  async findLatestByOrg(orgId: string): Promise<Visit[]> {
    // Newest visit per machine in one pass — the mobile mirror's prior-counts
    // source. Same shape as PlanogramRepository.findCurrentByOrg.
    const docs = await VisitModel.aggregate<VisitDoc>([
      { $match: { orgId, deletedAt: null } },
      { $sort: DESCENDING },
      { $group: { _id: "$machineId", doc: { $first: "$$ROOT" } } },
      { $replaceRoot: { newRoot: "$doc" } },
    ]);
    return docs.map(toVisit);
  }

  async findLastVisitWithUncountedLines(
    orgId: string,
    countedAtOrBefore: string,
  ): Promise<LastVisitWithUncountedLines[]> {
    const counted = {
      $match: { orgId, deletedAt: null, countedAt: { $lte: new Date(countedAtOrBefore) } },
    };
    const [latestDocs, newestLines] = await Promise.all([
      VisitModel.aggregate<{ doc: VisitDoc }>([
        counted,
        { $group: { _id: "$machineId", doc: { $top: { sortBy: DESCENDING, output: "$$ROOT" } } } },
      ]),
      VisitModel.aggregate<{ newest: NewestLineDoc }>([
        counted,
        { $unwind: "$lines" },
        {
          $group: {
            _id: { machineId: "$machineId", slotCode: "$lines.slotCode", productId: "$lines.productId" },
            newest: {
              $top: {
                sortBy: DESCENDING,
                output: { visitId: "$_id", machineId: "$machineId", countedAt: "$countedAt", line: "$lines" },
              },
            },
          },
        },
      ]),
    ]);

    const latestIdByMachine = new Map(latestDocs.map(({ doc }) => [toId(doc.machineId), toId(doc._id)]));
    // The last visit is the newest visit, so a slot it has a line for always comes back from it.
    const uncounted = newestLines
      .map(({ newest }) => newest)
      .filter((newest) => latestIdByMachine.get(toId(newest.machineId)) !== toId(newest.visitId));

    return latestDocs.map(({ doc }) => {
      const latest = toVisit(doc);
      return {
        latest,
        uncountedLines: uncounted
          .filter((newest) => toId(newest.machineId) === latest.machineId)
          .map((newest) => ({
            visitId: toId(newest.visitId),
            countedAt: newest.countedAt.toISOString(),
            line: toVisitLine(newest.line),
          })),
      };
    });
  }

  async findLatestByMachine(
    orgId: string,
    machineId: string,
  ): Promise<Visit | null> {
    const doc = await VisitModel.findOne({ orgId, machineId, deletedAt: null })
      .sort(DESCENDING)
      .lean<VisitDoc | null>();
    return doc ? toVisit(doc) : null;
  }

  async findById(orgId: string, id: string): Promise<Visit | null> {
    const doc = await VisitModel.findOne({
      _id: id,
      orgId,
      deletedAt: null,
    }).lean<VisitDoc | null>();
    return doc ? toVisit(doc) : null;
  }

  async findByClientRequestId(
    orgId: string,
    clientRequestId: string,
  ): Promise<Visit | null> {
    const doc = await VisitModel.findOne({
      orgId,
      clientRequestId,
    }).lean<VisitDoc | null>();
    return doc ? toVisit(doc) : null;
  }

  async create(orgId: string, data: VisitInput): Promise<Visit> {
    const doc = await VisitModel.create({ orgId, ...data });
    return toVisit(doc.toObject() as unknown as VisitDoc);
  }

  async softDelete(orgId: string, id: string): Promise<void> {
    await VisitModel.updateOne(
      { _id: id, orgId, deletedAt: null },
      { deletedAt: new Date() },
    );
  }
}

/**
 * Document → entity. Exported and tested directly because the defaults it
 * applies are load-bearing: a line written before `removed` existed has
 * no such field, and `undefined` reaching the engine makes every arithmetic
 * result NaN rather than raising anything.
 */
export function toVisit(doc: VisitDoc): Visit {
  return {
    id: toId(doc._id),
    machineId: toId(doc.machineId),
    locationId: toId(doc.locationId),
    planogramId: toId(doc.planogramId),
    countedAt: doc.countedAt.toISOString(),
    recordedByUserId: doc.recordedByUserId,
    lines: doc.lines.map(toVisitLine),
    notes: doc.notes ?? null,
    clientRequestId: doc.clientRequestId,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

type VisitLineDoc = VisitDoc["lines"][number];

/** One newest line per (machine, slot, product), as the aggregation shapes it. */
interface NewestLineDoc {
  visitId: VisitDoc["_id"];
  machineId: VisitDoc["machineId"];
  countedAt: Date;
  line: VisitLineDoc;
}

function toVisitLine(line: VisitLineDoc): VisitLine {
  return {
    slotCode: line.slotCode,
    productId: toId(line.productId),
    remaining: line.remaining,
    added: line.added,
    removed: line.removed ?? 0,
    removedReason: line.removedReason ?? null,
    priceCents: line.priceCents,
    par: line.par ?? null,
    bestBy: line.bestBy ?? null,
  };
}
