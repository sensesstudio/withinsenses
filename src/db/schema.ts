import {
  boolean,
  integer,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

// Money is stored as whole Hong Kong dollars. Times of day are minutes from midnight.

// pending_payment holds the slot while the client pays; expired means the
// hold ran out or the payment failed, so the slot is free again.
export const bookingStatus = pgEnum("booking_status", [
  "confirmed",
  "completed",
  "cancelled",
  "no_show",
  "pending_payment",
  "expired",
]);

export const paymentKind = pgEnum("payment_kind", ["booking", "pack"]);

export const priceKind = pgEnum("price_kind", ["first", "single", "pack"]);

export const paymentStatus = pgEnum("payment_status", [
  "pending",
  "succeeded",
  "failed",
  "refunded",
]);

export const locations = pgTable("locations", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  address: text("address").notNull(),
  timezone: text("timezone").notNull().default("Asia/Hong_Kong"),
  openMinute: integer("open_minute").notNull(),
  closeMinute: integer("close_minute").notNull(),
  slotMinutes: integer("slot_minutes").notNull().default(30),
  bookingWindowDays: integer("booking_window_days").notNull().default(14),
  active: boolean("active").notNull().default(true),
});

export const services = pgTable("services", {
  id: serial("id").primaryKey(),
  durationMinutes: integer("duration_minutes").notNull().unique(),
  area: text("area").notNull(),
  firstPrice: integer("first_price").notNull(),
  singlePrice: integer("single_price").notNull(),
  pack5Price: integer("pack5_price").notNull(),
  pack10Price: integer("pack10_price").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  active: boolean("active").notNull().default(true),
});

export const therapists = pgTable("therapists", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  active: boolean("active").notNull().default(true),
});

export const customers = pgTable(
  "customers",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull().default(""),
    phone: text("phone"),
    email: text("email"),
    googleSubject: text("google_subject"),
    healthNotes: text("health_notes").notNull().default(""),
    internalNotes: text("internal_notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("customers_phone_key").on(t.phone),
    uniqueIndex("customers_email_key").on(t.email),
    uniqueIndex("customers_google_subject_key").on(t.googleSubject),
  ],
);

export const customerPacks = pgTable(
  "customer_packs",
  {
    id: serial("id").primaryKey(),
    reference: text("reference").notNull().unique(),
    customerId: integer("customer_id").notNull().references(() => customers.id),
    serviceId: integer("service_id").notNull().references(() => services.id),
    sessionsTotal: integer("sessions_total").notNull(),
    sessionsUsed: integer("sessions_used").notNull().default(0),
    amount: integer("amount").notNull(),
    purchasedAt: timestamp("purchased_at", { withTimezone: true }).notNull().defaultNow(),
    // 5-session packs last 3 months and 10-session packs 6 months (src/lib/packs.ts).
    // A pack only pays for the session length in serviceId.
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("customer_packs_customer_idx").on(t.customerId)],
);

export const promoCodes = pgTable("promo_codes", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  amountOff: integer("amount_off").notNull(),
  active: boolean("active").notNull().default(true),
});

export const bookings = pgTable(
  "bookings",
  {
    id: serial("id").primaryKey(),
    reference: text("reference").notNull().unique(),
    customerId: integer("customer_id").notNull().references(() => customers.id),
    locationId: integer("location_id").notNull().references(() => locations.id),
    serviceId: integer("service_id").notNull().references(() => services.id),
    therapistId: integer("therapist_id").references(() => therapists.id),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    status: bookingStatus("status").notNull().default("confirmed"),
    priceKind: priceKind("price_kind").notNull(),
    amount: integer("amount").notNull(),
    promoCodeId: integer("promo_code_id").references(() => promoCodes.id),
    customerPackId: integer("customer_pack_id").references(() => customerPacks.id),
    healthNotes: text("health_notes").notNull().default(""),
    termsAcceptedAt: timestamp("terms_accepted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    // Only set while status is pending_payment: when the unpaid hold on the slot ends.
    holdExpiresAt: timestamp("hold_expires_at", { withTimezone: true }),
  },
  (t) => [
    index("bookings_location_starts_idx").on(t.locationId, t.startsAt),
    index("bookings_customer_idx").on(t.customerId),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: serial("id").primaryKey(),
    customerId: integer("customer_id").notNull().references(() => customers.id),
    bookingId: integer("booking_id").references(() => bookings.id),
    customerPackId: integer("customer_pack_id").references(() => customerPacks.id),
    kind: paymentKind("kind").notNull().default("booking"),
    // For a pack purchase: what was bought. The pack row is created once the payment succeeds.
    packServiceId: integer("pack_service_id").references(() => services.id),
    packSessions: integer("pack_sessions"),
    amount: integer("amount").notNull(),
    method: text("method").notNull(),
    status: paymentStatus("status").notNull().default("pending"),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("payments_stripe_intent_key").on(t.stripePaymentIntentId)],
);
