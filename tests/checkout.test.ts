import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { bookings, customerPacks, customers, payments } from "@/db/schema";
import {
  CheckoutError,
  handlePaymentFailed,
  handlePaymentSucceeded,
  startBookingCheckout,
  startPackCheckout,
} from "@/lib/checkout";
import { fakeGateway, testDb } from "./helpers";

// Monday 28 Dec 2026, 09:00 in Hong Kong.
const now = new Date("2026-12-28T01:00:00Z");
const minutesLater = (m: number) => new Date(now.getTime() + m * 60_000);
const kayan = { name: "陳嘉欣", phone: "+852 9123 4567", email: "kayan@example.com" };
const other = { name: "李慧敏", phone: "+852 9000 0001", email: "wm@example.com" };
const request = { date: "2026-12-28", time: "14:30", durationMinutes: 60, contact: kayan, termsAccepted: true };

let db: Awaited<ReturnType<typeof testDb>>;
let stripe: ReturnType<typeof fakeGateway>;

beforeEach(async () => {
  db = await testDb();
  stripe = fakeGateway();
});

const problem = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof CheckoutError) return error.problem;
    throw error;
  }
  return "no error";
};

describe("booking checkout", () => {
  it("holds the slot and asks for the first-visit price", async () => {
    const result = await startBookingCheckout(db, stripe.gateway, request, now);
    expect(result.amount).toBe(600);
    expect(result.clientSecret).toBe("pi_test_1_secret");
    expect(stripe.intents[0].amountHkd).toBe(600);
    const [booking] = await db.select().from(bookings);
    expect(booking.status).toBe("pending_payment");
    expect(booking.startsAt.toISOString()).toBe("2026-12-28T06:30:00.000Z");
    expect(booking.endsAt.toISOString()).toBe("2026-12-28T07:30:00.000Z");
  });

  it("confirms the booking once the payment succeeds, and only once", async () => {
    await startBookingCheckout(db, stripe.gateway, request, now);
    expect(await handlePaymentSucceeded(db, "pi_test_1", minutesLater(2))).toBe("booking_confirmed");
    expect(await handlePaymentSucceeded(db, "pi_test_1", minutesLater(3))).toBe("already_handled");
    const [booking] = await db.select().from(bookings);
    expect(booking.status).toBe("confirmed");
    const [payment] = await db.select().from(payments);
    expect(payment.status).toBe("succeeded");
  });

  it("refuses a second client while the first is still paying", async () => {
    await startBookingCheckout(db, stripe.gateway, request, now);
    expect(await problem(startBookingCheckout(db, stripe.gateway, { ...request, contact: other }, minutesLater(1)))).toBe("slot_taken");
    // An overlapping start is blocked too: there is only one room.
    expect(await problem(startBookingCheckout(db, stripe.gateway, { ...request, time: "15:00", contact: other }, minutesLater(1)))).toBe("slot_taken");
  });

  it("frees the slot when the payment fails", async () => {
    await startBookingCheckout(db, stripe.gateway, request, now);
    await handlePaymentFailed(db, "pi_test_1");
    const result = await startBookingCheckout(db, stripe.gateway, { ...request, contact: other }, minutesLater(1));
    expect(result.amount).toBe(600);
  });

  it("frees the slot when the hold runs out unpaid", async () => {
    await startBookingCheckout(db, stripe.gateway, request, now);
    const result = await startBookingCheckout(db, stripe.gateway, { ...request, contact: other }, minutesLater(16));
    expect(result.clientSecret).toBe("pi_test_2_secret");
  });

  it("asks for a refund when a late payment lands on a slot someone else now has", async () => {
    await startBookingCheckout(db, stripe.gateway, request, now);
    await startBookingCheckout(db, stripe.gateway, { ...request, contact: other }, minutesLater(16));
    expect(await handlePaymentSucceeded(db, "pi_test_2", minutesLater(17))).toBe("booking_confirmed");
    expect(await handlePaymentSucceeded(db, "pi_test_1", minutesLater(18))).toBe("refund_needed");
    const rows = await db.select().from(bookings).orderBy(bookings.id);
    expect(rows.map((b) => b.status)).toEqual(["expired", "confirmed"]);
  });

  it("still confirms a late payment when the slot is free", async () => {
    await startBookingCheckout(db, stripe.gateway, request, now);
    expect(await handlePaymentSucceeded(db, "pi_test_1", minutesLater(40))).toBe("booking_confirmed");
  });

  it("charges the single price from the second visit", async () => {
    await startBookingCheckout(db, stripe.gateway, request, now);
    await handlePaymentSucceeded(db, "pi_test_1", minutesLater(1));
    const second = await startBookingCheckout(db, stripe.gateway, { ...request, date: "2026-12-30" }, minutesLater(5));
    expect(second.amount).toBe(650);
    expect(await db.select().from(customers)).toHaveLength(1);
  });

  it("gives the slot back if the payment cannot be started", async () => {
    stripe.failOnce();
    await expect(startBookingCheckout(db, stripe.gateway, request, now)).rejects.toThrow("gateway unavailable");
    const [booking] = await db.select().from(bookings);
    expect(booking.status).toBe("expired");
    const retry = await startBookingCheckout(db, stripe.gateway, request, minutesLater(1));
    expect(retry.amount).toBe(600);
  });

  it("rejects requests that break the rules", async () => {
    const start = (changes: object) => problem(startBookingCheckout(db, stripe.gateway, { ...request, ...changes }, now));
    expect(await start({ termsAccepted: false })).toBe("terms_not_accepted");
    expect(await start({ contact: { ...kayan, email: "" } })).toBe("invalid_contact");
    expect(await start({ contact: { ...kayan, phone: "123" } })).toBe("invalid_contact");
    expect(await start({ date: "2026-12-27" })).toBe("invalid_date"); // yesterday
    expect(await start({ date: "2027-01-11" })).toBe("invalid_date"); // beyond 14 days
    expect(await start({ time: "08:30" })).toBe("invalid_time"); // already past today
    expect(await start({ time: "10:30", date: "2026-12-29" })).toBe("invalid_time"); // before opening
    expect(await start({ time: "14:15" })).toBe("invalid_time"); // not on the half hour
    expect(await start({ time: "19:30" })).toBe("invalid_time"); // 60 minutes would pass closing
    expect(await start({ durationMinutes: 75 })).toBe("unknown_service");
    expect(await db.select().from(bookings)).toHaveLength(0);
  });
});

describe("pack checkout", () => {
  it("charges the pack total and creates the pack when paid", async () => {
    const result = await startPackCheckout(db, stripe.gateway, { durationMinutes: 60, sessions: 5, contact: kayan });
    expect(result.amount).toBe(2825);
    expect(await db.select().from(customerPacks)).toHaveLength(0);

    expect(await handlePaymentSucceeded(db, "pi_test_1", now)).toBe("pack_created");
    const [pack] = await db.select().from(customerPacks);
    expect(pack.sessionsTotal).toBe(5);
    expect(pack.sessionsUsed).toBe(0);
    expect(pack.amount).toBe(2825);
    // Bought 28 Dec: valid through 28 Mar, Hong Kong time.
    expect(pack.expiresAt.toISOString()).toBe("2027-03-28T16:00:00.000Z");
    const [payment] = await db.select().from(payments).where(eq(payments.customerPackId, pack.id));
    expect(payment.status).toBe("succeeded");
  });

  it("gives a 10-session pack six months and never creates it twice", async () => {
    await startPackCheckout(db, stripe.gateway, { durationMinutes: 90, sessions: 10, contact: kayan });
    await handlePaymentSucceeded(db, "pi_test_1", now);
    expect(await handlePaymentSucceeded(db, "pi_test_1", now)).toBe("already_handled");
    const packs = await db.select().from(customerPacks);
    expect(packs).toHaveLength(1);
    expect(packs[0].amount).toBe(6550);
    expect(packs[0].expiresAt.toISOString()).toBe("2027-06-28T16:00:00.000Z");
  });

  it("creates nothing when the payment fails", async () => {
    await startPackCheckout(db, stripe.gateway, { durationMinutes: 60, sessions: 5, contact: kayan });
    await handlePaymentFailed(db, "pi_test_1");
    expect(await db.select().from(customerPacks)).toHaveLength(0);
  });

  it("ignores payments it does not know", async () => {
    expect(await handlePaymentSucceeded(db, "pi_unknown", now)).toBe("unknown_payment");
  });
});
