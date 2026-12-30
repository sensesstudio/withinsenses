CREATE TYPE "public"."payment_kind" AS ENUM('booking', 'pack');--> statement-breakpoint
ALTER TYPE "public"."booking_status" ADD VALUE 'pending_payment';--> statement-breakpoint
ALTER TYPE "public"."booking_status" ADD VALUE 'expired';--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "hold_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "kind" "payment_kind" DEFAULT 'booking' NOT NULL;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "pack_service_id" integer;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "pack_sessions" integer;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_pack_service_id_services_id_fk" FOREIGN KEY ("pack_service_id") REFERENCES "public"."services"("id") ON DELETE no action ON UPDATE no action;