import { describe, expect, it } from "vitest";
import { seedServices } from "@/db/seed-data";
import { packDiscount, packDiscountProblems, packPricePerSession, sessionPrice } from "@/lib/pricing";

const sixty = seedServices.find((s) => s.durationMinutes === 60)!;

describe("pricing", () => {
  it("charges new clients the first-visit price", () => {
    expect(sessionPrice(sixty, true)).toBe(600);
    expect(sessionPrice(sixty, false)).toBe(650);
  });

  it("works out the per-session price of a pack", () => {
    expect(packPricePerSession(sixty, 5)).toBe(565);
    expect(packPricePerSession(sixty, 10)).toBe(500);
  });

  it("keeps every seeded price inside the discount limits", () => {
    for (const service of seedServices) {
      expect(packDiscountProblems(service)).toEqual([]);
      expect(packDiscount(service, 5)).toBeLessThanOrEqual(0.15);
      expect(packDiscount(service, 10)).toBeLessThanOrEqual(0.25);
    }
  });

  it("flags packs that are discounted too deeply", () => {
    // The first draft of the price list: 30 minutes at $200 a session in a 10-pack is 28.6% off.
    const tooCheap = { firstPrice: 250, singlePrice: 280, pack5Price: 1250, pack10Price: 2000 };
    expect(packDiscountProblems(tooCheap)).toEqual(["10-session pack discount is more than 25%"]);
  });

  it("accepts a discount of exactly 25%", () => {
    const exact = { firstPrice: 250, singlePrice: 280, pack5Price: 1250, pack10Price: 2100 };
    expect(packDiscountProblems(exact)).toEqual([]);
  });
});
