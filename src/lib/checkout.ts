import { randomInt } from "node:crypto";
import { and, eq, gt, gte, inArray, lt, or, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import { bookings, customerPacks, customers, locations, payments, services } from "@/db/schema";
import { type Interval, listSlots } from "./availability";
import { addDays, isIsoDate, zonedInstant, zonedParts } from "./dates";
import type { PaymentGateway } from "./gateway";
import { packExpiresAt, type PackSize } from "./packs";
import { packPrice, sessionPrice } from "./pricing";

// Works with both the live database driver and the in-memory one used in tests.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Db = PgDatabase<any, any, any>;

/** How long an unpaid booking keeps its slot. */
export const HOLD_MINUTES = 15;

export type CheckoutProblem =
  | "terms_not_accepted"
  | "invalid_contact"
  | "invalid_date"
  | "invalid_time"
  | "unknown_service"
  | "not_set_up"
  | "slot_taken";

export class CheckoutError extends Error {
  constructor(public problem: CheckoutProblem) {
    super(problem);
  }
}

export type Contact = { name: string; phone: string; email: string };

export function contactIsValid(c: Contact): boolean {
  return (
    c.name.trim().length > 0 &&
    c.phone.replace(/\D/g, "").length >= 8 &&
    /^\S+@\S+\.\S+$/.test(c.email.trim())
  );
}

function reference(prefix: string): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 6; i++) out += alphabet[randomInt(alphabet.length)];
  return `${prefix}-${out}`;
}

function parseTime(time: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(time);
  if (!m) return null;
  const minute = Number(m[1]) * 60 + Number(m[2]);
  return Number(m[1]) < 24 && Number(m[2]) < 60 ? minute : null;
}

/** Bookings that occupy the room between two instants: confirmed ones and unpaid holds still running. */
export async function bookedIntervals(
  db: Db,
  location: { id: number; timezone: string },
  dayStart: Date,
  dayEnd: Date,
  now: Date,
): Promise<Interval[]> {
  const rows = await db
    .select({ startsAt: bookings.startsAt, endsAt: bookings.endsAt })
    .from(bookings)
    .where(
      and(
        eq(bookings.locationId, location.id),
        lt(bookings.startsAt, dayEnd),
        gte(bookings.endsAt, dayStart),
        or(
          eq(bookings.status, "confirmed"),
          and(eq(bookings.status, "pending_payment"), gt(bookings.holdExpiresAt, now)),
        ),
      ),
    );
  return rows.map((b) => ({
    start: zonedParts(b.startsAt, location.timezone).minute,
    end: zonedParts(b.endsAt, location.timezone).minute,
  }));
}

async function findOrCreateCustomer(db: Db, contact: Contact) {
  const email = contact.email.trim().toLowerCase();
  const phone = contact.phone.replace(/[^\d+]/g, "");
  const [byEmail] = await db.select().from(customers).where(eq(customers.email, email)).limit(1);
  if (byEmail) return byEmail;
  const [byPhone] = await db.select().from(customers).where(eq(customers.phone, phone)).limit(1);
  if (byPhone) return byPhone;
  const [created] = await db
    .insert(customers)
    .values({ name: contact.name.trim(), phone, email })
    .returning();
  return created;
}

export type BookingCheckoutInput = {
  date: string;
  time: string;
  durationMinutes: number;
  contact: Contact;
  healthNotes?: string;
  termsAccepted: boolean;
};

export type CheckoutResult = { reference: string; amount: number; clientSecret: string };

/**
 * Holds the slot, records a pending payment and asks the gateway for a payment
 * to collect. The booking is only confirmed later, when the gateway reports the
 * payment succeeded (see handlePaymentSucceeded).
 */
export async function startBookingCheckout(
  db: Db,
  gateway: PaymentGateway,
  input: BookingCheckoutInput,
  now: Date,
): Promise<CheckoutResult> {
  if (!input.termsAccepted) throw new CheckoutError("terms_not_accepted");
  if (!contactIsValid(input.contact)) throw new CheckoutError("invalid_contact");
  if (!isIsoDate(input.date)) throw new CheckoutError("invalid_date");
  const startMinute = parseTime(input.time);
  if (startMinute === null) throw new CheckoutError("invalid_time");

  const [location] = await db.select().from(locations).where(eq(locations.active, true)).limit(1);
  if (!location) throw new CheckoutError("not_set_up");
  const [service] = await db
    .select()
    .from(services)
    .where(and(eq(services.durationMinutes, input.durationMinutes), eq(services.active, true)))
    .limit(1);
  if (!service) throw new CheckoutError("unknown_service");

  const today = zonedParts(now, location.timezone);
  const lastDate = addDays(today.date, location.bookingWindowDays - 1);
  if (input.date < today.date || input.date > lastDate) throw new CheckoutError("invalid_date");

  const startsAt = zonedInstant(input.date, startMinute, location.timezone);
  const endsAt = new Date(startsAt.getTime() + service.durationMinutes * 60_000);
  const dayStart = zonedInstant(input.date, 0, location.timezone);
  const dayEnd = zonedInstant(addDays(input.date, 1), 0, location.timezone);
  const dayNumber = Math.floor(dayStart.getTime() / 86_400_000);

  const held = await db.transaction(async (tx) => {
    // One checkout at a time per location and day, so two people cannot take the same slot.
    await tx.execute(sql`select pg_advisory_xact_lock(${location.id}::int, ${dayNumber}::int)`);
    const booked = await bookedIntervals(tx, location, dayStart, dayEnd, now);
    const slots = listSlots(
      location,
      service.durationMinutes,
      booked,
      input.date === today.date ? today.minute : undefined,
    );
    const slot = slots.find((s) => s.start === startMinute);
    if (!slot) throw new CheckoutError("invalid_time");
    if (!slot.available) throw new CheckoutError(slot.reason === "booked" ? "slot_taken" : "invalid_time");

    const customer = await findOrCreateCustomer(tx, input.contact);
    const earlier = await tx
      .select({ id: bookings.id })
      .from(bookings)
      .where(and(eq(bookings.customerId, customer.id), inArray(bookings.status, ["confirmed", "completed"])))
      .limit(1);
    const isFirstVisit = earlier.length === 0;
    const amount = sessionPrice(service, isFirstVisit);

    const [booking] = await tx
      .insert(bookings)
      .values({
        reference: reference("SS"),
        customerId: customer.id,
        locationId: location.id,
        serviceId: service.id,
        startsAt,
        endsAt,
        status: "pending_payment",
        priceKind: isFirstVisit ? "first" : "single",
        amount,
        healthNotes: input.healthNotes?.trim() ?? "",
        termsAcceptedAt: now,
        holdExpiresAt: new Date(now.getTime() + HOLD_MINUTES * 60_000),
      })
      .returning();
    const [payment] = await tx
      .insert(payments)
      .values({ customerId: customer.id, bookingId: booking.id, kind: "booking", amount, method: "stripe" })
      .returning();
    return { booking, payment, customer };
  });

  try {
    const intent = await gateway.createPaymentIntent({
      amountHkd: held.payment.amount,
      metadata: { kind: "booking", bookingReference: held.booking.reference },
      receiptEmail: held.customer.email ?? undefined,
    });
    await db.update(payments).set({ stripePaymentIntentId: intent.id }).where(eq(payments.id, held.payment.id));
    return { reference: held.booking.reference, amount: held.payment.amount, clientSecret: intent.clientSecret };
  } catch (error) {
    // The payment could not even be started, so give the slot back straight away.
    await db.update(bookings).set({ status: "expired", holdExpiresAt: null }).where(eq(bookings.id, held.booking.id));
    await db.update(payments).set({ status: "failed" }).where(eq(payments.id, held.payment.id));
    throw error;
  }
}

export type PackCheckoutInput = { durationMinutes: number; sessions: PackSize; contact: Contact };

/** Starts the purchase of a 5 or 10 session pack. The pack is created when the payment succeeds. */
export async function startPackCheckout(
  db: Db,
  gateway: PaymentGateway,
  input: PackCheckoutInput,
): Promise<{ amount: number; clientSecret: string }> {
  if (!contactIsValid(input.contact)) throw new CheckoutError("invalid_contact");
  const [service] = await db
    .select()
    .from(services)
    .where(and(eq(services.durationMinutes, input.durationMinutes), eq(services.active, true)))
    .limit(1);
  if (!service || (input.sessions !== 5 && input.sessions !== 10)) throw new CheckoutError("unknown_service");

  const customer = await findOrCreateCustomer(db, input.contact);
  const amount = packPrice(service, input.sessions);
  const [payment] = await db
    .insert(payments)
    .values({
      customerId: customer.id,
      kind: "pack",
      packServiceId: service.id,
      packSessions: input.sessions,
      amount,
      method: "stripe",
    })
    .returning();
  try {
    const intent = await gateway.createPaymentIntent({
      amountHkd: amount,
      metadata: { kind: "pack", paymentId: String(payment.id) },
      receiptEmail: customer.email ?? undefined,
    });
    await db.update(payments).set({ stripePaymentIntentId: intent.id }).where(eq(payments.id, payment.id));
    return { amount, clientSecret: intent.clientSecret };
  } catch (error) {
    await db.update(payments).set({ status: "failed" }).where(eq(payments.id, payment.id));
    throw error;
  }
}

export type PaymentOutcome =
  | "booking_confirmed"
  | "pack_created"
  | "already_handled"
  | "unknown_payment"
  // The money arrived after the hold ran out and someone else now has the slot.
  | "refund_needed";

/**
 * Called when the gateway reports a payment as paid. Safe to call more than
 * once for the same payment: the second call changes nothing.
 */
export async function handlePaymentSucceeded(db: Db, paymentIntentId: string, now: Date): Promise<PaymentOutcome> {
  return db.transaction(async (tx) => {
    const [payment] = await tx
      .select()
      .from(payments)
      .where(eq(payments.stripePaymentIntentId, paymentIntentId))
      .for("update")
      .limit(1);
    if (!payment) return "unknown_payment";
    if (payment.status !== "pending" && payment.status !== "failed") return "already_handled";

    if (payment.kind === "pack") {
      if (!payment.packServiceId || (payment.packSessions !== 5 && payment.packSessions !== 10)) {
        return "unknown_payment";
      }
      const [location] = await tx.select().from(locations).where(eq(locations.active, true)).limit(1);
      const timeZone = location?.timezone ?? "Asia/Hong_Kong";
      const [pack] = await tx
        .insert(customerPacks)
        .values({
          reference: reference("PK"),
          customerId: payment.customerId,
          serviceId: payment.packServiceId,
          sessionsTotal: payment.packSessions,
          amount: payment.amount,
          purchasedAt: now,
          expiresAt: packExpiresAt(now, payment.packSessions, timeZone),
        })
        .returning();
      await tx.update(payments).set({ status: "succeeded", customerPackId: pack.id }).where(eq(payments.id, payment.id));
      return "pack_created";
    }

    if (!payment.bookingId) return "unknown_payment";
    const [booking] = await tx.select().from(bookings).where(eq(bookings.id, payment.bookingId)).for("update").limit(1);
    if (!booking) return "unknown_payment";
    await tx.update(payments).set({ status: "succeeded" }).where(eq(payments.id, payment.id));
    if (booking.status === "confirmed") return "already_handled";

    const holdStillRuns =
      booking.status === "pending_payment" && booking.holdExpiresAt !== null && booking.holdExpiresAt > now;
    if (!holdStillRuns) {
      // Paid late. Confirm only if nobody else took the room in the meantime.
      const [location] = await tx.select().from(locations).where(eq(locations.id, booking.locationId)).limit(1);
      const local = zonedParts(booking.startsAt, location.timezone);
      const dayStart = zonedInstant(local.date, 0, location.timezone);
      const dayEnd = zonedInstant(addDays(local.date, 1), 0, location.timezone);
      await tx.execute(
        sql`select pg_advisory_xact_lock(${location.id}::int, ${Math.floor(dayStart.getTime() / 86_400_000)}::int)`,
      );
      const clash = await tx
        .select({ id: bookings.id })
        .from(bookings)
        .where(
          and(
            eq(bookings.locationId, booking.locationId),
            lt(bookings.startsAt, booking.endsAt),
            gt(bookings.endsAt, booking.startsAt),
            lt(bookings.startsAt, dayEnd),
            gte(bookings.endsAt, dayStart),
            or(
              eq(bookings.status, "confirmed"),
              and(eq(bookings.status, "pending_payment"), gt(bookings.holdExpiresAt, now)),
            ),
            sql`${bookings.id} <> ${booking.id}`,
          ),
        )
        .limit(1);
      if (clash.length > 0) {
        await tx.update(bookings).set({ status: "expired", holdExpiresAt: null }).where(eq(bookings.id, booking.id));
        return "refund_needed";
      }
    }
    await tx.update(bookings).set({ status: "confirmed", holdExpiresAt: null }).where(eq(bookings.id, booking.id));
    return "booking_confirmed";
  });
}

/** Called when a payment fails or is abandoned: frees the slot it was holding. */
export async function handlePaymentFailed(db: Db, paymentIntentId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [payment] = await tx
      .select()
      .from(payments)
      .where(eq(payments.stripePaymentIntentId, paymentIntentId))
      .for("update")
      .limit(1);
    if (!payment || payment.status !== "pending") return;
    await tx.update(payments).set({ status: "failed" }).where(eq(payments.id, payment.id));
    if (payment.bookingId) {
      await tx
        .update(bookings)
        .set({ status: "expired", holdExpiresAt: null })
        .where(and(eq(bookings.id, payment.bookingId), eq(bookings.status, "pending_payment")));
    }
  });
}

export async function markRefunded(db: Db, paymentIntentId: string): Promise<void> {
  await db.update(payments).set({ status: "refunded" }).where(eq(payments.stripePaymentIntentId, paymentIntentId));
}
