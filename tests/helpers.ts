import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { locations, services } from "@/db/schema";
import { seedLocation, seedServices } from "@/db/seed-data";
import type { PaymentGateway } from "@/lib/gateway";

/** A fresh in-memory PostgreSQL with the real migrations applied and the price list loaded. */
export async function testDb() {
  const client = new PGlite();
  const dir = path.resolve(__dirname, "../drizzle");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    for (const statement of readFileSync(path.join(dir, file), "utf8").split("--> statement-breakpoint")) {
      if (statement.trim()) await client.exec(statement);
    }
  }
  const db = drizzle(client);
  await db.insert(locations).values(seedLocation);
  await db.insert(services).values(seedServices);
  return db;
}

/** Stands in for Stripe: records what it was asked to do. */
export function fakeGateway() {
  const intents: { id: string; amountHkd: number; metadata: Record<string, string> }[] = [];
  const refunds: string[] = [];
  let failNext = false;
  const gateway: PaymentGateway = {
    async createPaymentIntent({ amountHkd, metadata }) {
      if (failNext) {
        failNext = false;
        throw new Error("gateway unavailable");
      }
      const id = `pi_test_${intents.length + 1}`;
      intents.push({ id, amountHkd, metadata });
      return { id, clientSecret: `${id}_secret` };
    },
    async refund(id) {
      refunds.push(id);
    },
  };
  return { gateway, intents, refunds, failOnce: () => { failNext = true; } };
}
