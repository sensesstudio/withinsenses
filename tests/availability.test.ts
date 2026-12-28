import { describe, expect, it } from "vitest";
import { durationsThatFit, formatMinute, listSlots } from "@/lib/availability";

const hours = { openMinute: 11 * 60, closeMinute: 20 * 60, slotMinutes: 30 };
const at = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
};
const free = (slots: ReturnType<typeof listSlots>) => slots.filter((s) => s.available).map((s) => formatMinute(s.start));

describe("availability", () => {
  it("offers every half hour from opening until the last one that fits", () => {
    const slots = listSlots(hours, 30, []);
    expect(slots).toHaveLength(18);
    expect(free(slots)[0]).toBe("11:00");
    expect(free(slots).at(-1)).toBe("19:30");
  });

  it("stops offering starts that would run past closing", () => {
    const slots = listSlots(hours, 90, []);
    expect(free(slots).at(-1)).toBe("18:30");
    expect(slots.find((s) => s.start === at("19:00"))?.reason).toBe("too_late");
  });

  it("blocks anything that would overlap a booking in the single room", () => {
    const booked = [{ start: at("14:30"), end: at("15:30") }];
    const slots = listSlots(hours, 60, booked);
    const blocked = slots.filter((s) => s.reason === "booked").map((s) => formatMinute(s.start));
    expect(blocked).toEqual(["14:00", "14:30", "15:00"]);
    expect(free(slots)).toContain("13:30");
    expect(free(slots)).toContain("15:30");
  });

  it("hides times that have already passed today", () => {
    const slots = listSlots(hours, 30, [], at("13:10"));
    expect(free(slots)[0]).toBe("13:30");
    expect(slots.find((s) => s.start === at("13:00"))?.reason).toBe("past");
  });

  it("lists which session lengths fit a chosen start", () => {
    const booked = [{ start: at("15:00"), end: at("16:00") }];
    expect(durationsThatFit(hours, at("14:00"), [30, 45, 60, 90], booked)).toEqual([30, 45, 60]);
    expect(durationsThatFit(hours, at("19:00"), [30, 45, 60, 90], [])).toEqual([30, 45, 60]);
  });
});
