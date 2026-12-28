import { describe, expect, it } from "vitest";
import { canCancel, rescheduleRule } from "@/lib/policy";

const startsAt = new Date("2026-12-28T06:30:00Z"); // 14:30 in Hong Kong
const hoursBefore = (h: number) => new Date(startsAt.getTime() - h * 3_600_000);

describe("cancellation and rescheduling", () => {
  it("allows cancelling 12 hours or more ahead", () => {
    expect(canCancel(startsAt, hoursBefore(24))).toBe(true);
    expect(canCancel(startsAt, hoursBefore(12))).toBe(true);
  });

  it("refuses cancelling inside 12 hours", () => {
    expect(canCancel(startsAt, hoursBefore(11.9))).toBe(false);
    expect(canCancel(startsAt, hoursBefore(1))).toBe(false);
  });

  it("limits rescheduling to the same day inside 12 hours", () => {
    expect(rescheduleRule(startsAt, hoursBefore(13))).toBe("any_time");
    expect(rescheduleRule(startsAt, hoursBefore(3))).toBe("same_day_only");
    expect(rescheduleRule(startsAt, hoursBefore(0))).toBe("not_allowed");
    expect(rescheduleRule(startsAt, hoursBefore(-1))).toBe("not_allowed");
  });
});
