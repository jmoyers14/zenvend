import { describe, expect, test } from "bun:test";
import { cardReaderFrom, cardReaderSearchFrom, machineWithReader } from "./cardReader.ts";

const reader = { provider: "cantaloupe", deviceId: "VJ1" } as const;

describe("a card reader in the URL", () => {
  test("reads the reader it names", () => {
    const search = cardReaderSearchFrom({ readerProvider: "cantaloupe", readerDeviceId: "VJ1" });
    expect(cardReaderFrom(search)).toEqual(reader);
  });

  test("ignores an unknown provider or a missing device ID", () => {
    expect(cardReaderSearchFrom({ readerProvider: "toString", readerDeviceId: "VJ1" })).toEqual({});
    expect(cardReaderSearchFrom({ readerProvider: "cantaloupe" })).toEqual({});
    expect(cardReaderFrom({})).toBeNull();
  });
});

test("machineWithReader matches provider and device ID together", () => {
  const machines = [{ cardReader: null }, { cardReader: { ...reader, provider: "nayax" as const } }, { cardReader: reader }];

  expect(machineWithReader(machines, reader)).toBe(machines[2]!);
  expect(machineWithReader(machines.slice(0, 2), reader)).toBeUndefined();
});
