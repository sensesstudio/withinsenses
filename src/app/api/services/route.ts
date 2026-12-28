import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { services } from "@/db/schema";

export const dynamic = "force-dynamic";

/** The price list: one row per session length. */
export async function GET() {
  const rows = await getDb()
    .select()
    .from(services)
    .where(eq(services.active, true))
    .orderBy(asc(services.sortOrder));
  return NextResponse.json({
    services: rows.map((s) => ({
      id: s.id,
      durationMinutes: s.durationMinutes,
      area: s.area,
      firstPrice: s.firstPrice,
      singlePrice: s.singlePrice,
      pack5Price: s.pack5Price,
      pack5PerSession: s.pack5Price / 5,
      pack10Price: s.pack10Price,
      pack10PerSession: s.pack10Price / 10,
    })),
  });
}
