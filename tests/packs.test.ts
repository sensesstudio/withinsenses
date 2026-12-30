import { describe, expect, it } from "vitest";
import { addMonths, packExpiresAt, packLastValidDate, packRefusal, sessionsLeft } from "@/lib/packs";

const HK = "Asia/Hong_Kong";
const bought = new Date("2026-12-25T04:00:00Z"); // 25 Dec, noon in Hong Kong

describe("pack validity", () => {
  it("gives a 5-session pack 3 months and a 10-session pack 6 months", () => {
    expect(packLastValidDate(bought, 5, HK)).toBe("2027-03-25");
    expect(packLastValidDate(bought, 10, HK)).toBe("2027-06-25");
  });

  it("counts the purchase date in Hong Kong time, not UTC", () => {
    // 17:30 UTC on 24 Dec is already 01:30 on 25 Dec in Hong Kong.
    expect(packLastValidDate(new Date("2026-12-24T17:30:00Z"), 5, HK)).toBe("2027-03-25");
  });

  it("clamps to the end of a shorter month", () => {
    expect(addMonths("2026-11-30", 3)).toBe("2027-02-28");
    expect(addMonths("2027-08-31", 6)).toBe("2028-02-29");
  });

  it("expires at the end of the last valid day", () => {
    expect(packExpiresAt(bought, 5, HK).toISOString()).toBe("2027-03-25T16:00:00.000Z");
  });
});

describe("paying with a pack", () => {
  const pack = { serviceId: 3, sessionsTotal: 5, sessionsUsed: 2, expiresAt: packExpiresAt(bought, 5, HK) };

  it("accepts a session of the same length before expiry", () => {
    expect(packRefusal(pack, 3, new Date("2027-01-01T06:30:00Z"))).toBeNull();
    expect(sessionsLeft(pack)).toBe(3);
  });

  it("accepts a session late on the last valid day", () => {
    expect(packRefusal(pack, 3, new Date("2027-03-25T11:00:00Z"))).toBeNull(); // 19:00 Hong Kong
  });

  it("refuses a different session length", () => {
    expect(packRefusal(pack, 1, new Date("2027-01-01T06:30:00Z"))).toBe("wrong_service");
  });

  it("refuses a session after expiry", () => {
    expect(packRefusal(pack, 3, new Date("2027-03-26T03:00:00Z"))).toBe("expired");
  });

  it("refuses when every session is used", () => {
    expect(packRefusal({ ...pack, sessionsUsed: 5 }, 3, new Date("2027-01-01T06:30:00Z"))).toBe("no_sessions_left");
  });
});
