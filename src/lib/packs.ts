import { addDays, zonedInstant, zonedParts } from "./dates";

export type PackSize = 5 | 10;

/** A 5-session pack is valid for 3 months and a 10-session pack for 6 months. */
export const PACK_VALIDITY_MONTHS: Record<PackSize, number> = { 5: 3, 10: 6 };

/** Adds calendar months to a date, clamping to the month's last day (30 Nov + 3 months = 28 Feb). */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, lastDay));
  return first.toISOString().slice(0, 10);
}

/** The last calendar day, in the location's time zone, on which the pack can be used. */
export function packLastValidDate(purchasedAt: Date, sessions: PackSize, timeZone: string): string {
  return addMonths(zonedParts(purchasedAt, timeZone).date, PACK_VALIDITY_MONTHS[sessions]);
}

/** The instant the pack stops being valid: the end of its last valid day in the location's time zone. */
export function packExpiresAt(purchasedAt: Date, sessions: PackSize, timeZone: string): Date {
  return zonedInstant(addDays(packLastValidDate(purchasedAt, sessions, timeZone), 1), 0, timeZone);
}

export type PackState = {
  serviceId: number;
  sessionsTotal: number;
  sessionsUsed: number;
  expiresAt: Date;
};

export type PackRefusal = "wrong_service" | "no_sessions_left" | "expired";

/**
 * Whether a pack can pay for a session. A pack only covers the session length
 * it was bought for, and the session itself must start before the pack expires.
 */
export function packRefusal(pack: PackState, serviceId: number, sessionStartsAt: Date): PackRefusal | null {
  if (pack.serviceId !== serviceId) return "wrong_service";
  if (pack.sessionsUsed >= pack.sessionsTotal) return "no_sessions_left";
  if (sessionStartsAt.getTime() >= pack.expiresAt.getTime()) return "expired";
  return null;
}

export function sessionsLeft(pack: Pick<PackState, "sessionsTotal" | "sessionsUsed">): number {
  return Math.max(0, pack.sessionsTotal - pack.sessionsUsed);
}
