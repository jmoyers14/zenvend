const HOUR_MS = 60 * 60 * 1000;
/** Daylight time first, so a time that happens twice when clocks go back means the earlier one. */
const HOURS_BEHIND_UTC = [7, 8];

const pacificClock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** The instant of an `MM/DD/YYYY` and `HH:MM:SS` in Pacific time, or null when there was no such time. */
export function instantFromPacific(date: string, time: string): Date | null {
  const [, month, day, year] = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(date) ?? [];
  const asIfUtc = Date.parse(`${year}-${month}-${day}T${time}.000Z`);
  if (Number.isNaN(asIfUtc)) {
    return null;
  }
  for (const hours of HOURS_BEHIND_UTC) {
    const instant = new Date(asIfUtc + hours * HOUR_MS);
    if (pacificClock.format(instant) === `${date}, ${time}`) {
      return instant;
    }
  }
  return null;
}
