import { beforeEach, describe, expect, it } from "bun:test";
import { calendarDateAfter, businessDayToday } from "@zenvend/domain";
import { ServiceError } from "../errors.ts";
import { FakeProductRepository, FakeStorageCountRepository, productInput } from "../test-support/fakes.ts";
import { StorageCountServiceImpl } from "./StorageCountServiceImpl.ts";

const ORG = "org_1";

describe("StorageCountService", () => {
  let counts: FakeStorageCountRepository;
  let products: FakeProductRepository;
  let service: StorageCountServiceImpl;
  let cokeId: string;
  let fritosId: string;

  beforeEach(() => {
    counts = new FakeStorageCountRepository();
    products = new FakeProductRepository();
    service = new StorageCountServiceImpl(counts, products);
    cokeId = products.seed(ORG, productInput({ name: "Coke 12oz" })).id;
    fritosId = products.seed(ORG, productInput({ name: "Fritos 1oz" })).id;
  });

  let keySeq = 0;
  const draft = (over: Record<string, unknown> = {}) => ({
    countedOn: "2026-11-30",
    lines: [{ productId: cokeId, units: 24 }],
    notes: null,
    clientRequestId: `req_${(keySeq += 1)}`,
    ...over,
  });

  const errorFrom = (promise: Promise<unknown>) => promise.catch((caught: unknown) => caught);

  it("starts a count as a draft", async () => {
    const created = await service.create(ORG, draft({ notes: "  back shelf  " }));

    expect(created).toMatchObject({
      countedOn: "2026-11-30",
      status: "draft",
      lines: [{ productId: cokeId, units: 24 }],
      notes: "back shelf",
    });
  });

  it("returns the original count when a create is retried", async () => {
    const first = await service.create(ORG, draft({ clientRequestId: "same" }));

    const retried = await service.create(ORG, draft({ clientRequestId: "same", lines: [] }));

    expect(retried.id).toBe(first.id);
    expect(retried.lines).toEqual(first.lines);
  });

  it("opens the day's count instead of starting a second one", async () => {
    const first = await service.create(ORG, draft());

    const again = await service.create(ORG, draft({ lines: [] }));

    expect(again.id).toBe(first.id);
    expect(await service.list(ORG)).toHaveLength(1);
  });

  it("starts a count with no lines, for a count filled in as it goes", async () => {
    const created = await service.create(ORG, draft({ lines: [] }));

    expect(created.lines).toEqual([]);
  });

  for (const [why, lines] of [
    ["negative units", [{ productId: "PLACEHOLDER", units: -1 }]],
    ["fractional units", [{ productId: "PLACEHOLDER", units: 1.5 }]],
  ] as const) {
    it(`rejects ${why}`, async () => {
      const error = await errorFrom(
        service.create(ORG, draft({ lines: lines.map((line) => ({ ...line, productId: cokeId })) })),
      );

      expect(error).toBeInstanceOf(ServiceError);
      expect((error as ServiceError).code).toBe("BAD_REQUEST");
    });
  }

  it("rejects a product listed twice", async () => {
    const error = await errorFrom(
      service.create(ORG, draft({ lines: [{ productId: cokeId, units: 1 }, { productId: cokeId, units: 2 }] })),
    );

    expect((error as ServiceError).code).toBe("BAD_REQUEST");
    expect((error as ServiceError).message).toMatch(/twice/);
  });

  it("rejects a product that isn't the org's", async () => {
    const theirs = products.seed("org_2", productInput({ name: "Theirs" })).id;

    const error = await errorFrom(service.create(ORG, draft({ lines: [{ productId: theirs, units: 1 }] })));

    expect((error as ServiceError).code).toBe("BAD_REQUEST");
  });

  it("keeps a line for a product deleted since, so autosave can't get stuck on it", async () => {
    const created = await service.create(ORG, draft({ lines: [{ productId: fritosId, units: 3 }] }));
    await products.softDelete(ORG, fritosId);

    const updated = await service.update(ORG, created.id, {
      countedOn: "2026-11-30",
      lines: [{ productId: fritosId, units: 4 }],
      notes: null,
    });

    expect(updated.lines).toEqual([{ productId: fritosId, units: 4 }]);
  });

  it("rejects a day that hasn't happened yet", async () => {
    const tomorrow = calendarDateAfter(businessDayToday(), 1);

    const error = await errorFrom(service.create(ORG, draft({ countedOn: tomorrow })));

    expect((error as ServiceError).code).toBe("BAD_REQUEST");
  });

  it("replaces lines and notes on update, keeping the status", async () => {
    const created = await service.create(ORG, draft());
    await service.complete(ORG, created.id);

    const updated = await service.update(ORG, created.id, {
      countedOn: "2026-11-30",
      lines: [{ productId: fritosId, units: 6 }, { productId: cokeId, units: 0 }],
      notes: "recounted",
    });

    expect(updated).toMatchObject({
      status: "complete",
      lines: [{ productId: fritosId, units: 6 }, { productId: cokeId, units: 0 }],
      notes: "recounted",
    });
  });

  it("never writes the status on update, so a save racing Mark complete can't undo it", async () => {
    const created = await service.create(ORG, draft());
    const written: object[] = [];
    const update = counts.update.bind(counts);
    counts.update = (orgId, id, data) => {
      written.push(data);
      return update(orgId, id, data);
    };

    await service.update(ORG, created.id, { countedOn: "2026-11-30", lines: [], notes: null });

    expect(written).toHaveLength(1);
    expect(written[0]).not.toHaveProperty("status");
  });

  it("says a retried create's count was deleted rather than returning it", async () => {
    const created = await service.create(ORG, draft({ clientRequestId: "gone" }));
    await service.remove(ORG, created.id);

    const error = await errorFrom(service.create(ORG, draft({ clientRequestId: "gone" })));

    expect((error as ServiceError).code).toBe("NOT_FOUND");
  });

  it("refuses to move a count onto a day that already has one", async () => {
    await service.create(ORG, draft({ countedOn: "2026-11-29" }));
    const created = await service.create(ORG, draft({ countedOn: "2026-11-30" }));

    const error = await errorFrom(
      service.update(ORG, created.id, { countedOn: "2026-11-29", lines: [], notes: null }),
    );

    expect((error as ServiceError).code).toBe("CONFLICT");
  });

  it("says so when the count to update or complete isn't there", async () => {
    const updateError = await errorFrom(service.update(ORG, "missing", { countedOn: "2026-11-30", lines: [], notes: null }));
    const completeError = await errorFrom(service.complete(ORG, "missing"));

    expect((updateError as ServiceError).code).toBe("NOT_FOUND");
    expect((completeError as ServiceError).code).toBe("NOT_FOUND");
  });

  it("completes a count without inventing lines for products left blank", async () => {
    const created = await service.create(ORG, draft());

    const completed = await service.complete(ORG, created.id);

    expect(completed).toMatchObject({ status: "complete", lines: [{ productId: cokeId, units: 24 }] });
  });

  it("removes a count, freeing its day", async () => {
    const created = await service.create(ORG, draft());

    await service.remove(ORG, created.id);
    const recount = await service.create(ORG, draft());

    const error = await errorFrom(service.get(ORG, created.id));
    expect((error as ServiceError).code).toBe("NOT_FOUND");
    expect(recount.id).not.toBe(created.id);
  });

  it("keeps each org's counts apart", async () => {
    const mine = await service.create(ORG, draft());

    const error = await errorFrom(service.get("org_2", mine.id));
    expect((error as ServiceError).code).toBe("NOT_FOUND");
    expect(await service.list("org_2")).toEqual([]);
  });
});
