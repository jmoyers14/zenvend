import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { oidHex } from "../../../test-support/ids.ts";
import { MachineModel } from "../../models/Machine.ts";
import { MachineRepositoryImpl } from "./MachineRepositoryImpl.ts";
import type { CardReader, MachineWrite, UnfinishedCardReaderLink } from "./MachineRepository.ts";

/** Skipped by default; run it with `bun run test:integration`. */
const ENABLED = process.env.ZENVEND_INTEGRATION === "1";

const ORG = "org_1";
const READER: CardReader = { provider: "cantaloupe", deviceId: "VJ000000002" };
const LINKED_AT = "2026-12-28T18:00:00.000Z";

const linkTo = (machineId: string, over: Partial<UnfinishedCardReaderLink> = {}): UnfinishedCardReaderLink => ({
  machineId,
  cardReader: READER,
  linkedAt: LINKED_AT,
  attemptId: "attempt_1",
  previouslyLinkedAt: null,
  ...over,
});

const input = (over: Partial<MachineWrite> = {}): MachineWrite => ({
  locationId: oidHex("location_1"),
  name: "Break Room",
  kind: "combo",
  make: null,
  model: null,
  serial: null,
  tagCode: null,
  templateId: null,
  slots: [["5", "112"]],
  cardReader: null,
  active: true,
  ...over,
});

describe.skipIf(!ENABLED)("MachineRepositoryImpl against MongoDB", () => {
  let mongo: MongoMemoryServer;
  const repo = new MachineRepositoryImpl();

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await MachineModel.syncIndexes();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });

  beforeEach(async () => {
    await MachineModel.deleteMany({});
  });

  it("keeps the link date and mappings when a save doesn't mention them", async () => {
    const machine = await repo.create(ORG, input());
    await repo.linkCardReader(ORG, linkTo(machine.id));
    const mappings = [{ reportedSlotCode: "0005", slotCode: "112" }];
    await repo.setSlotCodeMappings(ORG, machine.id, mappings);

    const saved = await repo.update(ORG, machine.id, input({ name: "Renamed", cardReader: READER }), {
      currentCardReader: READER,
    });

    expect(saved).toMatchObject({ name: "Renamed", cardReaderLinkedAt: LINKED_AT, slotCodeMappings: mappings });
  });

  it("reads a machine saved before links and mappings existed", async () => {
    const { id } = await repo.create(ORG, input({ cardReader: READER }));
    await MachineModel.collection.updateOne({}, { $unset: { cardReaderLinkedAt: "", slotCodeMappings: "" } });

    expect(await repo.findById(ORG, id)).toMatchObject({
      cardReader: READER,
      cardReaderLinkedAt: null,
      slotCodeMappings: [],
    });
  });

  it("refuses a save once the card reader isn't the one it was based on", async () => {
    const machine = await repo.create(ORG, input());
    await repo.linkCardReader(ORG, linkTo(machine.id));

    expect(await repo.update(ORG, machine.id, input(), { currentCardReader: null })).toBeNull();
    expect(await repo.findById(ORG, machine.id)).toMatchObject({ cardReader: READER, cardReaderLinkedAt: LINKED_AT });
  });

  it("lets one of many simultaneous links win", async () => {
    const machines = await Promise.all(Array.from({ length: 10 }, () => repo.create(ORG, input())));

    const results = await Promise.allSettled(
      machines.map(({ id }) => repo.linkCardReader(ORG, linkTo(id))),
    );

    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(await MachineModel.countDocuments({ "cardReader.deviceId": READER.deviceId })).toBe(1);
  });

  it("allows many machines without a reader, and the same reader in another org or on a deleted machine", async () => {
    await repo.create(ORG, input());
    await repo.create(ORG, input());
    await repo.create("org_2", input({ cardReader: READER }));
    const deleted = await repo.create(ORG, input({ cardReader: READER }));
    await repo.softDelete(ORG, deleted.id);

    const machine = await repo.create(ORG, input({ cardReader: READER }));

    expect((await repo.findByCardReader(ORG, READER))?.id).toBe(machine.id);
  });

  it("treats the same device id from another provider as another reader", async () => {
    await repo.create(ORG, input({ cardReader: READER }));

    const other = await repo.create(ORG, input({ cardReader: { ...READER, provider: "nayax" } }));

    expect((await repo.findByCardReader(ORG, { ...READER, provider: "nayax" }))?.id).toBe(other.id);
  });

  it("takes a reader off every machine but the given one, in one org", async () => {
    const machine = await repo.create(ORG, input({ cardReader: READER, cardReaderLinkedAt: LINKED_AT }));
    const elsewhere = await repo.create("org_2", input({ cardReader: READER, cardReaderLinkedAt: LINKED_AT }));

    await repo.removeCardReader(ORG, READER, { exceptMachineId: machine.id });
    expect((await repo.findById(ORG, machine.id))?.cardReader).toEqual(READER);

    await repo.removeCardReader(ORG, READER, { exceptMachineId: oidHex("another machine") });
    expect(await repo.findById(ORG, machine.id)).toMatchObject({ cardReader: null, cardReaderLinkedAt: null });
    expect((await repo.findById("org_2", elsewhere.id))?.cardReader).toEqual(READER);
  });

  it("never links or maps another org's machine", async () => {
    const { id } = await repo.create(ORG, input());

    expect(await repo.linkCardReader("org_2", linkTo(id))).toBeNull();
    expect(await repo.setSlotCodeMappings("org_2", id, [{ reportedSlotCode: "1", slotCode: "5" }])).toBeNull();
    expect(await repo.findById(ORG, id)).toMatchObject({ cardReader: null, slotCodeMappings: [] });
  });

  describe("an unfinished link", () => {
    it("is listed in its own org until the attempt that saved it is finished", async () => {
      const { id } = await repo.create(ORG, input());
      await repo.linkCardReader(ORG, linkTo(id));
      const listed = [linkTo(id)];
      expect(await repo.findUnfinishedCardReaderLinks(ORG)).toEqual(listed);
      expect(await repo.findUnfinishedCardReaderLinks("org_2")).toEqual([]);

      expect(await repo.finishCardReaderLink(ORG, { machineId: id, attemptId: "attempt_0" })).toBe(false);
      expect(await repo.finishCardReaderLink("org_2", { machineId: id, attemptId: "attempt_1" })).toBe(false);
      expect(await repo.findUnfinishedCardReaderLinks(ORG)).toEqual(listed);

      expect(await repo.finishCardReaderLink(ORG, { machineId: id, attemptId: "attempt_1" })).toBe(true);
      expect(await repo.findUnfinishedCardReaderLinks(ORG)).toEqual([]);
    });

    it("keeps the earliest date the same reader was linked from while it's unfinished", async () => {
      const { id } = await repo.create(ORG, input());
      const linkFrom = async (linkedAt: string, over: Partial<UnfinishedCardReaderLink> = {}) => {
        const linked = await repo.linkCardReader(ORG, linkTo(id, { linkedAt, ...over }));
        expect(await repo.findUnfinishedCardReaderLinks(ORG)).toEqual([linked!.link]);
        return linked?.link.previouslyLinkedAt;
      };
      const [DEC_10, DEC_20, DEC_25] = [10, 20, 25].map((day) => `2026-12-${day}T18:00:00.000Z`) as [string, string, string];

      expect(await linkFrom(DEC_10)).toBeNull();
      expect(await linkFrom(DEC_20)).toBe(DEC_10);
      expect(await linkFrom(DEC_25)).toBe(DEC_10);
      await repo.finishCardReaderLink(ORG, { machineId: id, attemptId: "attempt_1" });
      expect(await linkFrom(DEC_20)).toBe(DEC_25);
      expect(await linkFrom(DEC_25, { cardReader: { ...READER, deviceId: "$name" } })).toBeNull();
    });

    it("updates the machine's own timestamp when it's linked", async () => {
      const machine = await repo.create(ORG, input());
      await Bun.sleep(2);

      const linked = await repo.linkCardReader(ORG, linkTo(machine.id));

      expect(linked!.machine.updatedAt > machine.updatedAt).toBe(true);
    });

    it("isn't what a machine linked before attempts were saved has", async () => {
      await repo.create(ORG, input({ cardReader: READER, cardReaderLinkedAt: LINKED_AT }));
      await MachineModel.collection.updateOne({}, { $unset: { unfinishedCardReaderLink: "" } });

      expect(await repo.findUnfinishedCardReaderLinks(ORG)).toEqual([]);
    });

    it("reopens only while the machine still has that link", async () => {
      const { id } = await repo.create(ORG, input());
      await repo.linkCardReader(ORG, linkTo(id));
      const reopened = linkTo(id, { attemptId: "attempt_2" });

      expect(await repo.reopenCardReaderLink(ORG, { ...reopened, linkedAt: "2026-12-29T18:00:00.000Z" })).toBeNull();
      expect(await repo.reopenCardReaderLink("org_2", reopened)).toBeNull();
      expect(await repo.reopenCardReaderLink(ORG, reopened)).toEqual(reopened);
      expect(await repo.findUnfinishedCardReaderLinks(ORG)).toEqual([reopened]);
    });

    it("keeps the earlier of its own previous date and the one it's reopened with", async () => {
      const { id } = await repo.create(ORG, input());
      await repo.linkCardReader(ORG, linkTo(id));
      const reopenWith = async (previouslyLinkedAt: string | null) => {
        const reopened = await repo.reopenCardReaderLink(ORG, linkTo(id, { previouslyLinkedAt }));
        return reopened?.previouslyLinkedAt;
      };
      const [DEC_1, DEC_10] = ["2026-12-01T18:00:00.000Z", "2026-12-10T18:00:00.000Z"];

      expect(await reopenWith(DEC_10)).toBe(DEC_10);
      expect(await reopenWith(DEC_1)).toBe(DEC_1);
      expect(await reopenWith(DEC_10)).toBe(DEC_1);
      expect(await reopenWith(null)).toBe(DEC_1);
    });

    it("goes with the reader, and survives a save that keeps it", async () => {
      const { id } = await repo.create(ORG, input());
      await repo.linkCardReader(ORG, linkTo(id));

      await repo.update(ORG, id, input({ cardReader: READER }), { currentCardReader: READER });
      expect(await repo.findUnfinishedCardReaderLinks(ORG)).toHaveLength(1);

      await repo.removeCardReader(ORG, READER, { exceptMachineId: oidHex("another machine") });
      expect(await repo.findUnfinishedCardReaderLinks(ORG)).toEqual([]);
    });
  });
});
