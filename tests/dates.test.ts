import { describe, expect, it } from "vitest";
import { addDays, isIsoDate, zonedInstant, zonedParts } from "@/lib/dates";

describe("dates", () => {
  it("validates calendar dates", () => {
    expect(isIsoDate("2026-12-28")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("28/12/2026")).toBe(false);
  });

  it("converts between an instant and Hong Kong local time", () => {
    const instant = zonedInstant("2026-12-28", 14 * 60 + 30, "Asia/Hong_Kong");
    expect(instant.toISOString()).toBe("2026-12-28T06:30:00.000Z");
    expect(zonedParts(instant, "Asia/Hong_Kong")).toEqual({ date: "2026-12-28", minute: 870 });
  });

  it("rolls the date over at local midnight, not UTC midnight", () => {
    expect(zonedParts(new Date("2026-12-27T16:00:00Z"), "Asia/Hong_Kong")).toEqual({ date: "2026-12-28", minute: 0 });
  });

  it("adds days across a year end", () => {
    expect(addDays("2026-12-28", 5)).toBe("2027-01-02");
  });
});
