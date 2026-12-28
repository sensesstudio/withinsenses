/** Times are minutes from midnight in the location's own time zone. */
export type Interval = { start: number; end: number };

export type OpeningHours = {
  openMinute: number;
  closeMinute: number;
  slotMinutes: number;
};

export type SlotReason = "booked" | "past" | "too_late";

export type Slot = {
  start: number;
  available: boolean;
  reason?: SlotReason;
};

function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}

/**
 * Start times for one day. There is one private room, so a slot is free only
 * if the whole session fits before closing and touches no existing booking.
 *
 * @param durationMinutes length of the session the client wants
 * @param booked          existing bookings on that day
 * @param nowMinute       current time if the day is today, otherwise undefined
 */
export function listSlots(
  hours: OpeningHours,
  durationMinutes: number,
  booked: Interval[],
  nowMinute?: number,
): Slot[] {
  const slots: Slot[] = [];
  for (let start = hours.openMinute; start < hours.closeMinute; start += hours.slotMinutes) {
    const session = { start, end: start + durationMinutes };
    let reason: SlotReason | undefined;
    if (nowMinute !== undefined && start <= nowMinute) reason = "past";
    else if (session.end > hours.closeMinute) reason = "too_late";
    else if (booked.some((b) => overlaps(session, b))) reason = "booked";
    slots.push(reason ? { start, available: false, reason } : { start, available: true });
  }
  return slots;
}

/** Which session lengths can start at a given time without running into closing or another booking. */
export function durationsThatFit(
  hours: OpeningHours,
  start: number,
  durations: number[],
  booked: Interval[],
): number[] {
  return durations.filter((d) => {
    const session = { start, end: start + d };
    return session.end <= hours.closeMinute && !booked.some((b) => overlaps(session, b));
  });
}

export function formatMinute(minute: number): string {
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
