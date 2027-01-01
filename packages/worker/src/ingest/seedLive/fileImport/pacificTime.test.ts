import { describe, expect, it } from "bun:test";
import { instantFromPacific } from "./pacificTime.ts";

describe("instantFromPacific", () => {
  it.each([
    ["in winter", "12/30/2026", "11:33:49", "2026-12-30T19:33:49.000Z"],
    ["in summer", "07/04/2026", "11:33:49", "2026-07-04T18:33:49.000Z"],
    ["late enough to be the next day in UTC", "12/31/2026", "23:15:00", "2027-01-01T07:15:00.000Z"],
    ["at midnight", "07/04/2026", "00:00:00", "2026-07-04T07:00:00.000Z"],
    ["just before clocks go forward", "03/14/2027", "01:59:59", "2027-03-14T09:59:59.000Z"],
    ["just after clocks go forward", "03/14/2027", "03:00:00", "2027-03-14T10:00:00.000Z"],
    ["in the hour that happens twice, as the first one", "11/07/2027", "01:30:00", "2027-11-07T08:30:00.000Z"],
    ["just after the hour that happens twice", "11/07/2027", "02:00:00", "2027-11-07T10:00:00.000Z"],
  ])("converts a time %s", (_when, date, time, instant) => {
    expect(instantFromPacific(date, time)?.toISOString()).toBe(instant);
  });

  it.each([
    ["in the hour clocks skip", "03/14/2027", "02:30:00"],
    ["on a day that doesn't exist", "02/30/2027", "12:00:00"],
    ["of 24:00:00", "12/30/2026", "24:00:00"],
    ["with an unpadded date", "1/5/2027", "12:00:00"],
    ["with no seconds", "12/30/2026", "12:00"],
    ["that is empty", "", ""],
  ])("returns null for a time %s", (_when, date, time) => {
    expect(instantFromPacific(date, time)).toBeNull();
  });
});
