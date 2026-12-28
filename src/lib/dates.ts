/** Helpers for working in a location's own time zone without a date library. */

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** The calendar date and minute of the day that `instant` falls on in `timeZone`. */
export function zonedParts(instant: Date, timeZone: string): { date: string; minute: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    minute: Number(get("hour")) * 60 + Number(get("minute")),
  };
}

/** The instant at which the given local date and minute occur in `timeZone`. */
export function zonedInstant(date: string, minute: number, timeZone: string): Date {
  const guess = new Date(`${date}T00:00:00Z`).getTime() + minute * 60_000;
  // Shift the guess by the zone's offset at that moment. Two passes settle days that change offset.
  let result = guess;
  for (let i = 0; i < 2; i++) {
    const seen = zonedParts(new Date(result), timeZone);
    const seenAsUtc = new Date(`${seen.date}T00:00:00Z`).getTime() + seen.minute * 60_000;
    result += guess - seenAsUtc;
  }
  return new Date(result);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
