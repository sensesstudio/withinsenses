import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { startPackCheckout } from "@/lib/checkout";
import { bookingIsOpen, stripeGateway } from "@/lib/gateway";
import { checkoutErrorResponse, closedResponse } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Starts the payment for a 5 or 10 session pack. */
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
    const result = await startPackCheckout(getDb(), stripeGateway(), {
      durationMinutes: Number(body.durationMinutes),
      sessions: Number(body.sessions) as 5 | 10,
      contact: {
        name: String(contact.name ?? ""),
        phone: String(contact.phone ?? ""),
        email: String(contact.email ?? ""),
      },
    });
    return NextResponse.json(result);
  } catch (error) {
    return checkoutErrorResponse(error);
  }
}
