import { beforeEach, describe, expect, it } from "bun:test";
import { CategoryServiceImpl } from "./CategoryServiceImpl.ts";
import { FakeCategoryRepository } from "../test-support/fakes.ts";

const ORG = "org_1";

describe("CategoryService", () => {
  let service: CategoryServiceImpl;

  beforeEach(() => {
    service = new CategoryServiceImpl(new FakeCategoryRepository());
  });

  it("finds an existing category ignoring case and surrounding whitespace", async () => {
    const cookies = await service.findOrCreate(ORG, { name: "Cookies", group: "snacks" });
    const lower = await service.findOrCreate(ORG, { name: "cookies", group: "snacks" });
    const padded = await service.findOrCreate(ORG, { name: " Cookies ", group: "snacks" });
    expect(lower.id).toBe(cookies.id);
    expect(padded.id).toBe(cookies.id);
    expect(await service.list(ORG)).toHaveLength(1);
  });

  it("stores a new category's name trimmed", async () => {
    const created = await service.findOrCreate(ORG, { name: "  Bars ", group: "snacks" });
    expect(created.name).toBe("Bars");
  });

  it("lists only the org's own categories", async () => {
    await service.findOrCreate(ORG, { name: "Soda", group: "drinks" });
    await service.findOrCreate("org_2", { name: "Soda", group: "drinks" });
    await service.findOrCreate("org_2", { name: "Chips", group: "snacks" });
    expect((await service.list(ORG)).map((category) => category.name)).toEqual(["Soda"]);
  });

  it("rejects a blank name", async () => {
    await expect(service.findOrCreate(ORG, { name: "   ", group: "other" })).rejects.toThrow(
      /category/i,
    );
  });
});
