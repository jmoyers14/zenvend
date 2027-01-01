import { beforeEach, describe, expect, it } from "bun:test";
import { ServiceError } from "../errors.ts";
import { MachineServiceImpl } from "./MachineServiceImpl.ts";
import {
  FakeLocationRepository,
  FakeMachineRepository,
  FakeMachineTemplateRepository,
  FakePlanogramRepository,
  FakeSaleRepository,
  locationInput,
  machineInput,
  machineTemplateInput,
  saleInput,
} from "../test-support/fakes.ts";

const ORG = "org_1";
const READER = { provider: "cantaloupe", deviceId: "VJ000000002" } as const;
const DEC_1 = "2026-12-01T18:00:00.000Z";
const DEC_10 = "2026-12-10T18:00:00.000Z";
const DEC_20 = "2026-12-20T18:00:00.000Z";
const DEC_30 = "2026-12-30T18:00:00.000Z";

describe("MachineService", () => {
  let locations: FakeLocationRepository;
  let machines: FakeMachineRepository;
  let planograms: FakePlanogramRepository;
  let templates: FakeMachineTemplateRepository;
  let sales: FakeSaleRepository;
  let service: MachineServiceImpl;
  let locationId: string;

  beforeEach(() => {
    locations = new FakeLocationRepository();
    machines = new FakeMachineRepository();
    planograms = new FakePlanogramRepository();
    templates = new FakeMachineTemplateRepository();
    sales = new FakeSaleRepository();
    service = new MachineServiceImpl(machines, locations, planograms, templates, sales);
    locationId = locations.seed(ORG, locationInput()).id;
  });

  it("rejects a machine referencing a location that doesn't exist", async () => {
    await expect(
      service.create(ORG, machineInput({ locationId: "ghost" })),
    ).rejects.toThrow(/location/i);
  });

  it("uppercases and trims slot codes, dropping empty shelves", async () => {
    const machine = await service.create(
      ORG,
      machineInput({ locationId, slots: [[" a1", "b2 "], []] }),
    );
    expect(machine.slots).toEqual([["A1", "B2"]]);
  });

  it("rejects duplicate slot codes, even across shelves", async () => {
    await expect(
      service.create(ORG, machineInput({ locationId, slots: [["A1"], ["a1"]] })),
    ).rejects.toThrow(/slot/i);
  });

  it("rejects a machine referencing a template that doesn't exist", async () => {
    await expect(
      service.create(ORG, machineInput({ locationId, templateId: "ghost" })),
    ).rejects.toThrow(/template/i);
  });

  it("records the template a machine was built from", async () => {
    const template = templates.seed(ORG, machineTemplateInput());
    const machine = await service.create(
      ORG,
      machineInput({ locationId, templateId: template.id }),
    );
    expect(machine.templateId).toBe(template.id);
  });

  // The template check is create-only on purpose: templates are soft-deletable
  // with no dependency check, and lineage is never dereferenced.
  it("still saves a machine whose template was deleted afterward", async () => {
    const template = templates.seed(ORG, machineTemplateInput());
    const machine = await service.create(
      ORG,
      machineInput({ locationId, templateId: template.id }),
    );
    await templates.softDelete(ORG, template.id);
    const updated = await service.update(
      ORG,
      machine.id,
      machineInput({ locationId, templateId: template.id, name: "Renamed" }),
    );
    expect(updated.name).toBe("Renamed");
    expect(updated.templateId).toBe(template.id);
  });

  it("keeps tagCode unique within the org", async () => {
    await service.create(ORG, machineInput({ locationId, tagCode: "VP-001" }));
    await expect(
      service.create(ORG, machineInput({ locationId, tagCode: "VP-001" })),
    ).rejects.toThrow(/tag/i);
  });

  it("lets an update keep its own tagCode", async () => {
    const machine = await service.create(
      ORG,
      machineInput({ locationId, tagCode: "VP-001" }),
    );
    const updated = await service.update(
      ORG,
      machine.id,
      machineInput({ locationId, tagCode: "VP-001", name: "Renamed" }),
    );
    expect(updated.name).toBe("Renamed");
  });

  it("blocks removing a machine that has planograms", async () => {
    const machine = await service.create(ORG, machineInput({ locationId }));
    planograms.seed(ORG, {
      machineId: machine.id,
      effectiveFrom: new Date().toISOString(),
      slots: [],
    });
    await expect(service.remove(ORG, machine.id)).rejects.toThrow(ServiceError);
  });

  /** Saves one of the reader's sales and returns how to ask whose it is now. */
  const seedSale = async (soldAt: string, over: Parameters<typeof saleInput>[0] = {}) => {
    const sale = saleInput({ deviceId: READER.deviceId, soldAt, ...over });
    await sales.record(ORG, sale);
    return () => sales.rows.find((row) => row.transactionId === sale.transactionId)?.machineId ?? null;
  };

  /** Makes the next call fail as if the database went away, then work again. */
  const failOnce = (method: "detachAllFromReader" | "attachAllFromReader" | "detachAllFromMachine") => {
    const original = sales[method];
    sales[method] = async () => {
      sales[method] = original as never;
      throw new Error("The database went away");
    };
  };

  /** A link as the repository takes it, for one that lands mid-operation. */
  const repositoryLink = (machineId: string) => ({
    machineId,
    cardReader: READER,
    linkedAt: DEC_1,
    attemptId: "someone else's",
  });

  const createMachine = (name: string) => service.create(ORG, machineInput({ locationId, name }));

  describe("removing a machine with reported sales", () => {
    it("leaves its sales unattached, from every reader it had, and touches no others", async () => {
      const [machine, other] = [await createMachine("Mistake"), await createMachine("Break Room")];
      const current = await seedSale(DEC_10, { machineId: machine.id });
      const earlierReader = await seedSale(DEC_1, { deviceId: "READER-2", machineId: machine.id });
      const elsewhere = await seedSale(DEC_10, { machineId: other.id });
      const theirs = saleInput({ machineId: machine.id });
      await sales.record("org_2", theirs);

      await service.remove(ORG, machine.id);

      expect([current(), earlierReader(), elsewhere()]).toEqual([null, null, other.id]);
      expect(sales.rows.find(({ orgId }) => orgId === "org_2")?.machineId).toBe(machine.id);
      expect(await sales.countUnattached(ORG)).toHaveLength(2);
    });

    it("finishes on a retry when letting go of its sales failed", async () => {
      const machine = await createMachine("Mistake");
      const sale = await seedSale(DEC_10, { machineId: machine.id });
      failOnce("detachAllFromMachine");
      await expect(service.remove(ORG, machine.id)).rejects.toThrow("The database went away");

      await service.remove(ORG, machine.id);

      expect(sale()).toBeNull();
      expect(await service.get(ORG, machine.id)).toBeNull();
    });

    it("keeps the sales of a machine it refuses to remove", async () => {
      const machine = await createMachine("Break Room");
      const sale = await seedSale(DEC_10, { machineId: machine.id });
      planograms.seed(ORG, { machineId: machine.id, effectiveFrom: DEC_1, slots: [] });

      await expect(service.remove(ORG, machine.id)).rejects.toMatchObject({ code: "CONFLICT" });

      expect(sale()).toBe(machine.id);
    });
  });

  describe("linking a card reader", () => {
    it("gives the machine the reader's sales from that time on, and leaves earlier ones", async () => {
      const machine = await createMachine("Break Room");
      const [before, at, after] = [await seedSale(DEC_1), await seedSale(DEC_10), await seedSale(DEC_20)];

      const linked = await service.linkCardReader(ORG, machine.id, { cardReader: READER, linkedAt: DEC_10 });

      expect(linked).toMatchObject({ cardReader: READER, cardReaderLinkedAt: DEC_10 });
      expect([before(), at(), after()]).toEqual([null, machine.id, machine.id]);
    });

    it("moves a reader, keeping its old sales on the old machine", async () => {
      const [old, next] = [await createMachine("Old"), await createMachine("Next")];
      const [before, after] = [await seedSale(DEC_10), await seedSale(DEC_30)];
      await service.linkCardReader(ORG, old.id, { cardReader: READER, linkedAt: DEC_1 });

      await service.linkCardReader(ORG, next.id, { cardReader: READER, linkedAt: DEC_20 });

      expect([before(), after()]).toEqual([old.id, next.id]);
      expect(await service.get(ORG, old.id)).toMatchObject({ cardReader: null, cardReaderLinkedAt: null });
    });

    it("corrects a wrong machine", async () => {
      const [wrong, right] = [await createMachine("Wrong"), await createMachine("Right")];
      const sale = await seedSale(DEC_10);
      await service.linkCardReader(ORG, wrong.id, { cardReader: READER, linkedAt: DEC_1 });

      await service.linkCardReader(ORG, right.id, { cardReader: READER, linkedAt: DEC_1 });

      expect(sale()).toBe(right.id);
    });

    it("corrects a date that was too late", async () => {
      const machine = await createMachine("Break Room");
      const sale = await seedSale(DEC_10);
      await service.linkCardReader(ORG, machine.id, { cardReader: READER, linkedAt: DEC_20 });
      expect(sale()).toBeNull();

      await service.linkCardReader(ORG, machine.id, { cardReader: READER, linkedAt: DEC_1 });

      expect(sale()).toBe(machine.id);
    });

    it("corrects a date that was too early by letting go of the sales in between", async () => {
      const machine = await createMachine("Break Room");
      const [between, after] = [await seedSale(DEC_10), await seedSale(DEC_20)];
      await service.linkCardReader(ORG, machine.id, { cardReader: READER, linkedAt: DEC_1 });

      await service.linkCardReader(ORG, machine.id, { cardReader: READER, linkedAt: DEC_20 });

      expect([between(), after()]).toEqual([null, machine.id]);
    });

    it("keeps a machine's first stint when its reader comes back later", async () => {
      const [machine, other] = [await createMachine("Break Room"), await createMachine("Residents")];
      const [first, away, back] = [await seedSale(DEC_1), await seedSale(DEC_10), await seedSale(DEC_30)];
      await service.linkCardReader(ORG, machine.id, { cardReader: READER, linkedAt: DEC_1 });
      await service.linkCardReader(ORG, other.id, { cardReader: READER, linkedAt: DEC_10 });

      await service.linkCardReader(ORG, machine.id, { cardReader: READER, linkedAt: DEC_20 });

      expect([first(), away(), back()]).toEqual([machine.id, other.id, machine.id]);
    });

    it("ends where the last link says when another lands before the first has moved its sales", async () => {
      const [first, last] = [await createMachine("First"), await createMachine("Last")];
      const sale = await seedSale(DEC_30);
      const attachAll = sales.attachAllFromReader.bind(sales);
      sales.attachAllFromReader = async (orgId, attachment) => {
        sales.attachAllFromReader = attachAll;
        await service.linkCardReader(ORG, last.id, { cardReader: READER, linkedAt: DEC_20 });
        await attachAll(orgId, attachment);
      };

      await service.linkCardReader(ORG, first.id, { cardReader: READER, linkedAt: DEC_10 });

      expect(sale()).toBe(last.id);
    });

    it("lets go of the sales in between when a later date lands mid-link on the same machine", async () => {
      const machine = await createMachine("Break Room");
      const sale = await seedSale(DEC_10);
      const attachAll = sales.attachAllFromReader.bind(sales);
      sales.attachAllFromReader = async (orgId, attachment) => {
        sales.attachAllFromReader = attachAll;
        await service.linkCardReader(ORG, machine.id, { cardReader: READER, linkedAt: DEC_20 });
        await attachAll(orgId, attachment);
      };

      await service.linkCardReader(ORG, machine.id, { cardReader: READER, linkedAt: DEC_1 });

      expect(sale()).toBeNull();
    });

    it("lets go of the sales in between when an earlier date is saved and finished just before this one", async () => {
      const machine = await createMachine("Break Room");
      const [between, after] = [await seedSale(DEC_10), await seedSale(DEC_20)];
      const remove = machines.removeCardReader.bind(machines);
      machines.removeCardReader = async (...args) => {
        machines.removeCardReader = remove;
        await service.linkCardReader(ORG, machine.id, { cardReader: READER, linkedAt: DEC_10 });
        expect(between()).toBe(machine.id);
        return remove(...args);
      };

      await service.linkCardReader(ORG, machine.id, { cardReader: READER, linkedAt: DEC_20 });

      expect([between(), after()]).toEqual([null, machine.id]);
      expect(await service.listUnfinishedCardReaderLinks(ORG)).toEqual([]);
    });

    it("finishes a later date on a retry when letting go of sales failed", async () => {
      const machine = await createMachine("Break Room");
      const [between, after] = [await seedSale(DEC_10), await seedSale(DEC_20)];
      await service.linkCardReader(ORG, machine.id, { cardReader: READER, linkedAt: DEC_1 });
      const link = { cardReader: READER, linkedAt: DEC_20 };
      failOnce("detachAllFromReader");
      await expect(service.linkCardReader(ORG, machine.id, link)).rejects.toThrow("The database went away");

      await service.linkCardReader(ORG, machine.id, link);

      expect([between(), after()]).toEqual([null, machine.id]);
    });

    it("finishes a link on a retry when giving the machine its sales failed", async () => {
      const machine = await createMachine("Break Room");
      const sale = await seedSale(DEC_10);
      const link = { cardReader: READER, linkedAt: DEC_1 };
      failOnce("attachAllFromReader");
      await expect(service.linkCardReader(ORG, machine.id, link)).rejects.toThrow("The database went away");
      expect(sale()).toBeNull();

      await service.linkCardReader(ORG, machine.id, link);

      expect(sale()).toBe(machine.id);
    });

    describe("that fails after it's saved", () => {
      const unfinishedMachineIds = async () => {
        const links = await service.listUnfinishedCardReaderLinks(ORG);
        return links.map(({ machineId }) => machineId);
      };
      const failLink = async (
        method: Parameters<typeof failOnce>[0],
        { id, linkedAt }: { id: string; linkedAt: string },
      ) => {
        failOnce(method);
        await expect(service.linkCardReader(ORG, id, { cardReader: READER, linkedAt })).rejects.toThrow(
          "The database went away",
        );
      };

      it("stays unfinished until its sales are attached", async () => {
        const machine = await createMachine("Break Room");
        const sale = await seedSale(DEC_10);
        await failLink("attachAllFromReader", { id: machine.id, linkedAt: DEC_1 });
        expect(await unfinishedMachineIds()).toEqual([machine.id]);

        await service.finishCardReaderLink(ORG, machine.id);

        expect(sale()).toBe(machine.id);
        expect(await unfinishedMachineIds()).toEqual([]);
      });

      it.each(["detachAllFromReader", "attachAllFromReader"] as const)(
        "still lets go of the sales before a later date when %s failed",
        async (method) => {
          const machine = await createMachine("Break Room");
          const [between, after] = [await seedSale(DEC_10), await seedSale(DEC_20)];
          await service.linkCardReader(ORG, machine.id, { cardReader: READER, linkedAt: DEC_1 });
          await failLink(method, { id: machine.id, linkedAt: DEC_20 });
          expect(await unfinishedMachineIds()).toEqual([machine.id]);

          await service.finishCardReaderLink(ORG, machine.id);

          expect([between(), after()]).toEqual([null, machine.id]);
          expect(await unfinishedMachineIds()).toEqual([]);
        },
      );

      it("is unfinished when only marking it finished failed", async () => {
        const machine = await createMachine("Break Room");
        const finish = machines.finishCardReaderLink.bind(machines);
        machines.finishCardReaderLink = async () => {
          machines.finishCardReaderLink = finish;
          throw new Error("The database went away");
        };
        await expect(
          service.linkCardReader(ORG, machine.id, { cardReader: READER, linkedAt: DEC_1 }),
        ).rejects.toThrow("The database went away");

        expect(await unfinishedMachineIds()).toEqual([machine.id]);
      });

      it("finishes a reader moved from another machine, which keeps its earlier sales", async () => {
        const [old, next] = [await createMachine("Old"), await createMachine("Next")];
        const [before, after] = [await seedSale(DEC_10), await seedSale(DEC_30)];
        await service.linkCardReader(ORG, old.id, { cardReader: READER, linkedAt: DEC_1 });
        await failLink("attachAllFromReader", { id: next.id, linkedAt: DEC_20 });

        await service.finishCardReaderLink(ORG, next.id);

        expect([before(), after()]).toEqual([old.id, next.id]);
      });

      it("is finished first when its reader moves on to another machine", async () => {
        const [old, next] = [await createMachine("Old"), await createMachine("Next")];
        const [between, during, after] = [await seedSale(DEC_1), await seedSale(DEC_10), await seedSale(DEC_30)];
        await service.linkCardReader(ORG, old.id, { cardReader: READER, linkedAt: DEC_1 });
        await failLink("detachAllFromReader", { id: old.id, linkedAt: DEC_10 });

        await service.linkCardReader(ORG, next.id, { cardReader: READER, linkedAt: DEC_20 });

        expect([between(), during(), after()]).toEqual([null, old.id, next.id]);
        expect(await unfinishedMachineIds()).toEqual([]);
      });

      it.each([
        ["another reader is linked", { ...READER, deviceId: "VJ000000001" }],
        ["the reader is taken off", null],
      ])("is finished first when %s", async (_what, cardReader) => {
        const machine = await createMachine("Break Room");
        const [between, after] = [await seedSale(DEC_10), await seedSale(DEC_20)];
        await service.linkCardReader(ORG, machine.id, { cardReader: READER, linkedAt: DEC_1 });
        await failLink("detachAllFromReader", { id: machine.id, linkedAt: DEC_20 });

        if (cardReader) {
          await service.linkCardReader(ORG, machine.id, { cardReader, linkedAt: DEC_30 });
        } else {
          await service.update(ORG, machine.id, machineInput({ locationId }));
        }

        expect([between(), after()]).toEqual([null, machine.id]);
        expect(await unfinishedMachineIds()).toEqual([]);
      });

      it("stays unfinished through a save that leaves the reader alone", async () => {
        const machine = await createMachine("Break Room");
        await failLink("attachAllFromReader", { id: machine.id, linkedAt: DEC_1 });

        await service.update(ORG, machine.id, machineInput({ locationId, name: "Renamed", cardReader: READER }));

        expect(await unfinishedMachineIds()).toEqual([machine.id]);
      });

      it.each(["the same machine", "another machine"])(
        "isn't marked finished by an older link finishing, on %s",
        async (where) => {
          const first = await createMachine("First");
          const last = where === "the same machine" ? first : await createMachine("Last");
          const sale = await seedSale(DEC_30);
          const attachAll = sales.attachAllFromReader.bind(sales);
          const attachments: string[] = [];
          sales.attachAllFromReader = async (orgId, attachment) => {
            attachments.push(attachment.soldFrom);
            if (attachments.length === 1) {
              // The newer link finishes the older one, then fails on its own sales.
              await service
                .linkCardReader(ORG, last.id, { cardReader: READER, linkedAt: DEC_20 })
                .catch(() => undefined);
              return attachAll(orgId, attachment);
            }
            if (attachment.soldFrom === DEC_20) {
              throw new Error("The database went away");
            }
            return attachAll(orgId, attachment);
          };

          await expect(
            service.linkCardReader(ORG, first.id, { cardReader: READER, linkedAt: DEC_10 }),
          ).rejects.toThrow("The database went away");
          expect(await unfinishedMachineIds()).toEqual([last.id]);

          sales.attachAllFromReader = attachAll;
          await service.finishCardReaderLink(ORG, last.id);
          expect(sale()).toBe(last.id);
          expect(await unfinishedMachineIds()).toEqual([]);
        },
      );

      it("is unfinished again when an older link moved its sales and couldn't put them back", async () => {
        const [first, last] = [await createMachine("First"), await createMachine("Last")];
        const sale = await seedSale(DEC_30);
        const attachAll = sales.attachAllFromReader.bind(sales);
        sales.attachAllFromReader = async (orgId, attachment) => {
          sales.attachAllFromReader = attachAll;
          await service.linkCardReader(ORG, last.id, { cardReader: READER, linkedAt: DEC_20 });
          expect(await unfinishedMachineIds()).toEqual([]);
          await attachAll(orgId, attachment);
          failOnce("attachAllFromReader");
        };
        await expect(
          service.linkCardReader(ORG, first.id, { cardReader: READER, linkedAt: DEC_10 }),
        ).rejects.toThrow("The database went away");
        expect(sale()).toBe(first.id);
        expect(await unfinishedMachineIds()).toEqual([last.id]);

        await service.finishCardReaderLink(ORG, last.id);

        expect(sale()).toBe(last.id);
      });

      it("is neither listed nor finished for another org", async () => {
        const machine = await createMachine("Break Room");
        const sale = await seedSale(DEC_10);
        await failLink("attachAllFromReader", { id: machine.id, linkedAt: DEC_1 });

        await service.finishCardReaderLink("org_2", machine.id);

        expect(await service.listUnfinishedCardReaderLinks("org_2")).toEqual([]);
        expect(sale()).toBeNull();
        expect(await unfinishedMachineIds()).toEqual([machine.id]);
      });
    });

    it("lets go of a sale the worker attaches under the old date just before the new one is saved", async () => {
      const machine = await createMachine("Break Room");
      await service.linkCardReader(ORG, machine.id, { cardReader: READER, linkedAt: DEC_1 });
      const link = machines.linkCardReader.bind(machines);
      let arrived = () => null as string | null;
      machines.linkCardReader = async (...args) => {
        arrived = await seedSale(DEC_10, { machineId: machine.id });
        return link(...args);
      };

      await service.linkCardReader(ORG, machine.id, { cardReader: READER, linkedAt: DEC_20 });

      expect(arrived()).toBeNull();
    });

    it("says so when another link takes the reader at the same moment", async () => {
      const [machine, other] = [await createMachine("Break Room"), await createMachine("Residents")];
      const remove = machines.removeCardReader.bind(machines);
      machines.removeCardReader = async (...args) => {
        await remove(...args);
        await machines.linkCardReader(ORG, repositoryLink(other.id));
      };

      await expect(
        service.linkCardReader(ORG, machine.id, { cardReader: READER, linkedAt: DEC_1 }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
    });

    it("refuses a time that hasn't happened yet", async () => {
      const machine = await createMachine("Break Room");
      const linkedAt = new Date(Date.now() + 60_000).toISOString();

      await expect(service.linkCardReader(ORG, machine.id, { cardReader: READER, linkedAt })).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    });

    it("never touches another org's machines, readers or sales", async () => {
      const mine = await createMachine("Break Room");
      const theirs = machines.seed("org_2", {
        ...machineInput({ cardReader: READER }),
        cardReaderLinkedAt: DEC_1,
      });
      const theirSale = saleInput({ deviceId: READER.deviceId, soldAt: DEC_10, machineId: theirs.id });
      await sales.record("org_2", theirSale);

      await service.linkCardReader(ORG, mine.id, { cardReader: READER, linkedAt: DEC_1 });

      expect(sales.rows).toEqual([{ orgId: "org_2", ...theirSale }]);
      expect(await service.get("org_2", theirs.id)).toMatchObject({ cardReader: READER, cardReaderLinkedAt: DEC_1 });
      await expect(
        service.linkCardReader(ORG, theirs.id, { cardReader: READER, linkedAt: DEC_1 }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    });
  });

  describe("saving a machine without knowing about links or mappings", () => {
    const expectJustNow = (instant: string | null) =>
      expect(Math.abs(Date.now() - Date.parse(instant ?? ""))).toBeLessThan(5_000);

    it("keeps the link date and mappings", async () => {
      const { id } = await createMachine("Break Room");
      await service.linkCardReader(ORG, id, { cardReader: READER, linkedAt: DEC_1 });
      const mappings = [{ reportedSlotCode: "0005", slotCode: "A2" }];
      await service.setSlotCodeMappings(ORG, id, mappings);

      const saved = await service.update(ORG, id, machineInput({ locationId, name: "Renamed", cardReader: READER }));

      expect(saved).toMatchObject({ name: "Renamed", cardReaderLinkedAt: DEC_1, slotCodeMappings: mappings });
    });

    it("leaves a reader typed in before links existed unlinked", async () => {
      const { id } = machines.seed(ORG, machineInput({ locationId, cardReader: READER }));
      const sale = await seedSale(DEC_10);

      const saved = await service.update(ORG, id, machineInput({ locationId, cardReader: READER }));

      expect(saved.cardReaderLinkedAt).toBeNull();
      expect(sale()).toBeNull();
    });

    it("links a changed device id from that moment, leaving past sales alone", async () => {
      const { id } = await createMachine("Break Room");
      await service.linkCardReader(ORG, id, { cardReader: READER, linkedAt: DEC_1 });
      const changed = { ...READER, deviceId: "VJ000000001" };
      const sale = await seedSale(DEC_10, { deviceId: changed.deviceId });

      const saved = await service.update(ORG, id, machineInput({ locationId, cardReader: changed }));

      expectJustNow(saved.cardReaderLinkedAt);
      expect(sale()).toBeNull();
    });

    it("links a reader given to a new machine from that moment", async () => {
      const machine = await service.create(ORG, machineInput({ locationId, cardReader: READER }));

      expectJustNow(machine.cardReaderLinkedAt);
    });

    it("clears the link date with the reader", async () => {
      const { id } = await createMachine("Break Room");
      await service.linkCardReader(ORG, id, { cardReader: READER, linkedAt: DEC_1 });

      expect((await service.update(ORG, id, machineInput({ locationId }))).cardReaderLinkedAt).toBeNull();
    });

    it("refuses a reader that's on another machine, naming it", async () => {
      await service.create(ORG, machineInput({ locationId, name: "Residents", cardReader: READER }));
      const { id } = await createMachine("Break Room");
      const input = machineInput({ locationId, cardReader: READER });

      await expect(service.create(ORG, input)).rejects.toThrow(/Residents/);
      await expect(service.update(ORG, id, input)).rejects.toThrow(/Residents/);
    });

    it("refuses a save when the reader changes underneath it", async () => {
      const { id } = await createMachine("Break Room");
      const find = machines.findById.bind(machines);
      machines.findById = async (orgId, machineId) => {
        machines.findById = find;
        const found = await find(orgId, machineId);
        const stale = found && { ...found };
        await machines.linkCardReader(ORG, repositoryLink(id));
        return stale;
      };

      await expect(service.update(ORG, id, machineInput({ locationId }))).rejects.toMatchObject({ code: "CONFLICT" });
      expect(await service.get(ORG, id)).toMatchObject({ cardReader: READER, cardReaderLinkedAt: DEC_1 });
    });
  });

  describe("mapping codes to slots", () => {
    it("replaces the mappings, keeping each code as sent", async () => {
      const { id } = await createMachine("Break Room");
      await service.setSlotCodeMappings(ORG, id, [{ reportedSlotCode: "0001", slotCode: "A1" }]);

      const saved = await service.setSlotCodeMappings(ORG, id, [{ reportedSlotCode: "0005", slotCode: " a2 " }]);

      expect(saved.slotCodeMappings).toEqual([{ reportedSlotCode: "0005", slotCode: "A2" }]);
    });

    it("refuses a slot the machine doesn't have, and a code mapped twice", async () => {
      const { id } = await createMachine("Break Room");

      await expect(
        service.setSlotCodeMappings(ORG, id, [{ reportedSlotCode: "0005", slotCode: "Z9" }]),
      ).rejects.toThrow(/no slot Z9/);
      await expect(
        service.setSlotCodeMappings(ORG, id, [
          { reportedSlotCode: "0005", slotCode: "A1" },
          { reportedSlotCode: "0005", slotCode: "A2" },
        ]),
      ).rejects.toThrow(/twice/);
    });

    it("still saves a mapping whose slot the layout has dropped", async () => {
      const { id } = await createMachine("Break Room");
      const dropped = { reportedSlotCode: "0002", slotCode: "A2" };
      await service.setSlotCodeMappings(ORG, id, [dropped]);
      await service.update(ORG, id, machineInput({ locationId, slots: [["A1"]] }));

      const mappings = [dropped, { reportedSlotCode: "0001", slotCode: "A1" }];
      expect((await service.setSlotCodeMappings(ORG, id, mappings)).slotCodeMappings).toEqual(mappings);
    });

    it("never maps another org's machine", async () => {
      const { id } = await createMachine("Break Room");

      await expect(service.setSlotCodeMappings("org_2", id, [])).rejects.toMatchObject({ code: "NOT_FOUND" });
    });
  });
});
