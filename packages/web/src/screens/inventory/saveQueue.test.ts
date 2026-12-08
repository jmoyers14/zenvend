import { describe, expect, it } from "bun:test";
import { buildSaveQueue } from "./saveQueue.ts";

/** A save that waits until the test releases it, to hold one in flight. */
const heldSaves = () => {
  const saved: string[] = [];
  const releases: (() => void)[] = [];
  const save = (value: string) =>
    new Promise<void>((resolve) => {
      releases.push(() => {
        saved.push(value);
        resolve();
      });
    });
  const releaseNext = async () => {
    releases.shift()?.();
    await Promise.resolve();
    await Promise.resolve();
  };
  return { saved, save, releaseNext };
};

describe("buildSaveQueue", () => {
  it("saves one at a time, so an older save can't land after a newer one", async () => {
    const { saved, save, releaseNext } = heldSaves();
    const queue = buildSaveQueue(save);

    queue.push("a");
    queue.push("b");
    await releaseNext();
    await releaseNext();

    expect(saved).toEqual(["a", "b"]);
  });

  it("skips versions typed while a save was in flight, saving only the latest", async () => {
    const { saved, save, releaseNext } = heldSaves();
    const queue = buildSaveQueue(save);

    queue.push("a");
    queue.push("b");
    queue.push("c");
    await releaseNext();
    await releaseNext();

    expect(saved).toEqual(["a", "c"]);
  });

  it("resolves when everything pushed so far is saved", async () => {
    const saved: string[] = [];
    const queue = buildSaveQueue(async (value: string) => {
      saved.push(value);
    });

    queue.push("a");
    await queue.push("b");

    expect(saved).toEqual(["a", "b"]);
  });

  it("rejects when a save fails, and saves again on the next push", async () => {
    let shouldFail = true;
    const saved: string[] = [];
    const queue = buildSaveQueue(async (value: string) => {
      if (shouldFail) {
        throw new Error("offline");
      }
      saved.push(value);
    });

    await expect(queue.push("a")).rejects.toThrow("offline");
    shouldFail = false;
    await queue.push("b");

    expect(saved).toEqual(["b"]);
  });
});
