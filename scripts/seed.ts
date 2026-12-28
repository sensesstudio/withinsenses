import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { locations, services } from "../src/db/schema";
import { seedLocation, seedServices } from "../src/db/seed-data";

// Adds the starting location and price list. Safe to run again: it only
// fills tables that are still empty, so it never overwrites edited prices.
async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  const pool = new Pool({ connectionString });
  const db = drizzle(pool);
  try {
    if ((await db.select().from(locations).limit(1)).length === 0) {
      await db.insert(locations).values(seedLocation);
      console.log("Added location");
    }
    if ((await db.select().from(services).limit(1)).length === 0) {
      await db.insert(services).values(seedServices);
      console.log("Added services");
    }
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
