/** Clients may cancel or freely reschedule until this many hours before the session. */
export const FREE_CHANGE_HOURS = 12;

const HOUR_MS = 60 * 60 * 1000;

function hoursUntil(startsAt: Date, now: Date): number {
  return (startsAt.getTime() - now.getTime()) / HOUR_MS;
}

/** Cancelling is allowed only when the session is at least 12 hours away. */
export function canCancel(startsAt: Date, now: Date): boolean {
  return hoursUntil(startsAt, now) >= FREE_CHANGE_HOURS;
}

export type RescheduleRule = "any_time" | "same_day_only" | "not_allowed";

/**
 * At least 12 hours ahead the client may move to any open slot. Inside 12 hours
 * they may only move to another slot on the same day. Once the session has
 * started nothing can be changed.
 */
export function rescheduleRule(startsAt: Date, now: Date): RescheduleRule {
  const hours = hoursUntil(startsAt, now);
  if (hours <= 0) return "not_allowed";
  return hours >= FREE_CHANGE_HOURS ? "any_time" : "same_day_only";
}
