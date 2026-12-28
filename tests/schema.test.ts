import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { asc } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { bookings, customers, locations, services } from "@/db/schema";
import { seedLocation, seedServices } from "@/db/seed-data";

// Runs the real migration files against an in-memory PostgreSQL, so a
// migration that would fail on the live database fails here first.
const client = new PGlite();
const db = drizzle(client);

beforeAll(async () => {
  const dir = path.resolve(__dirname, "../drizzle");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    for (const statement of readFileSync(path.join(dir, file), "utf8").split("--> statement-breakpoint")) {
      if (statement.trim()) await client.exec(statement);
    }
  }
  await db.insert(locations).values(seedLocation);
  await db.insert(services).values(seedServices);
});

describe("database schema", () => {
  it("holds the price list", async () => {
    const rows = await db.select().from(services).orderBy(asc(services.sortOrder));
    expect(rows.map((r) => [r.durationMinutes, r.singlePrice])).toEqual([
      [30, 280],
      [45, 380],
      [60, 650],
      [90, 850],
    ]);
  });

  it("stores a booking against a customer, location and service", async () => {
    const [customer] = await db.insert(customers).values({ name: "Test", phone: "+85290000000", email: "test@example.com" }).returning();
    const [location] = await db.select().from(locations);
    const [service] = await db.select().from(services).limit(1);
    const [booking] = await db
      .insert(bookings)
      .values({
        reference: "SS-TEST-1",
        customerId: customer.id,
        locationId: location.id,
        serviceId: service.id,
        startsAt: new Date("2026-12-28T06:30:00Z"),
        endsAt: new Date("2026-12-28T07:00:00Z"),
        priceKind: "first",
        amount: service.firstPrice,
      })
      .returning();
    expect(booking.status).toBe("confirmed");
    expect(booking.therapistId).toBeNull();
  });

  it("refuses two customers with the same phone number", async () => {
    await expect(db.insert(customers).values({ name: "Other", phone: "+85290000000" })).rejects.toThrow();
  });
});
