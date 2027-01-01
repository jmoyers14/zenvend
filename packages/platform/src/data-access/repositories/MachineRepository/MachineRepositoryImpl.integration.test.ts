import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { oidHex } from "../../../test-support/ids.ts";
import { MachineModel } from "../../models/Machine.ts";
import { MachineRepositoryImpl } from "./MachineRepositoryImpl.ts";
import type { CardReader, MachineWrite } from "./MachineRepository.ts";

/** Skipped by default; run it with `bun run test:integration`. */
const ENABLED = process.env.ZENVEND_INTEGRATION === "1";

const ORG = "org_1";
const READER: CardReader = { provider: "cantaloupe", deviceId: "VJ000000002" };
const LINKED_AT = "2026-12-28T18:00:00.000Z";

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
    await repo.linkCardReader(ORG, machine.id, { cardReader: READER, linkedAt: LINKED_AT });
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
    await repo.linkCardReader(ORG, machine.id, { cardReader: READER, linkedAt: LINKED_AT });

    expect(await repo.update(ORG, machine.id, input(), { currentCardReader: null })).toBeNull();
    expect(await repo.findById(ORG, machine.id)).toMatchObject({ cardReader: READER, cardReaderLinkedAt: LINKED_AT });
  });

  it("lets one of many simultaneous links win", async () => {
    const machines = await Promise.all(Array.from({ length: 10 }, () => repo.create(ORG, input())));

    const results = await Promise.allSettled(
      machines.map(({ id }) => repo.linkCardReader(ORG, id, { cardReader: READER, linkedAt: LINKED_AT })),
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

    expect(await repo.linkCardReader("org_2", id, { cardReader: READER, linkedAt: LINKED_AT })).toBeNull();
    expect(await repo.setSlotCodeMappings("org_2", id, [{ reportedSlotCode: "1", slotCode: "5" }])).toBeNull();
    expect(await repo.findById(ORG, id)).toMatchObject({ cardReader: null, slotCodeMappings: [] });
  });
});
