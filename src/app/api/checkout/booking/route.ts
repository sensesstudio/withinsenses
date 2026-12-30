import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { startBookingCheckout } from "@/lib/checkout";
import { bookingIsOpen, stripeGateway } from "@/lib/gateway";
import { checkoutErrorResponse, closedResponse } from "@/lib/http";

export const dynamic = "force-dynamic";

/**
 * Holds a slot and starts its payment. The reply carries the Stripe client
 * secret that the payment form needs; the booking is confirmed by the webhook.
 */
export async function POST(request: NextRequest) {
  if (!bookingIsOpen()) return closedResponse();
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const contact = (body.contact ?? {}) as Record<string, unknown>;
  try {
    const result = await startBookingCheckout(
      getDb(),
      stripeGateway(),
      {
        date: String(body.date ?? ""),
        time: String(body.time ?? ""),
        durationMinutes: Number(body.durationMinutes),
        contact: {
          name: String(contact.name ?? ""),
          phone: String(contact.phone ?? ""),
          email: String(contact.email ?? ""),
        },
        healthNotes: typeof body.healthNotes === "string" ? body.healthNotes : "",
        termsAccepted: body.termsAccepted === true,
      },
      new Date(),
    );
    return NextResponse.json(result);
  } catch (error) {
    return checkoutErrorResponse(error);
  }
}
