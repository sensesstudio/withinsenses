import { NextRequest, NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { locations, services } from "@/db/schema";
import { formatMinute, listSlots } from "@/lib/availability";
import { bookedIntervals } from "@/lib/checkout";
import { addDays, isIsoDate, zonedInstant, zonedParts } from "@/lib/dates";

export const dynamic = "force-dynamic";

/**
 * Start times for one day: GET /api/availability?date=2026-12-28&duration=60
 * `duration` is optional and defaults to the shortest session.
 */
export async function GET(request: NextRequest) {
  const date = request.nextUrl.searchParams.get("date") ?? "";
  if (!isIsoDate(date)) {
    return NextResponse.json({ error: "date must look like 2026-12-28" }, { status: 400 });
  }

  const db = getDb();
  const [location] = await db.select().from(locations).where(eq(locations.active, true)).limit(1);
  if (!location) {
    return NextResponse.json({ error: "no location is set up" }, { status: 503 });
  }

  const durations = (
    await db.select().from(services).where(eq(services.active, true)).orderBy(asc(services.durationMinutes))
  ).map((s) => s.durationMinutes);
  if (durations.length === 0) {
    return NextResponse.json({ error: "no services are set up" }, { status: 503 });
  }

  const durationParam = request.nextUrl.searchParams.get("duration");
  const duration = durationParam === null ? durations[0] : Number(durationParam);
  if (!durations.includes(duration)) {
    return NextResponse.json({ error: `duration must be one of ${durations.join(", ")}` }, { status: 400 });
  }

  const now = zonedParts(new Date(), location.timezone);
  const lastDate = addDays(now.date, location.bookingWindowDays - 1);
  if (date < now.date || date > lastDate) {
    return NextResponse.json({ error: `date must be between ${now.date} and ${lastDate}` }, { status: 400 });
  }

  const dayStart = zonedInstant(date, 0, location.timezone);
  const dayEnd = zonedInstant(addDays(date, 1), 0, location.timezone);
  const booked = await bookedIntervals(db, location, dayStart, dayEnd, new Date());

  const slots = listSlots(location, duration, booked, date === now.date ? now.minute : undefined);
  return NextResponse.json({
    date,
    durationMinutes: duration,
    slots: slots.map((s) => ({ time: formatMinute(s.start), available: s.available, reason: s.reason })),
  });
}
