import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { handlePaymentFailed, handlePaymentSucceeded, markRefunded } from "@/lib/checkout";
import { getStripe, stripeGateway } from "@/lib/gateway";

export const dynamic = "force-dynamic";

/**
 * Stripe calls this when a payment changes state. This, not the browser, is
 * what confirms a booking, so a client who closes the page after paying still
 * gets their slot.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const signature = request.headers.get("stripe-signature");
  if (!secret || !signature) {
    return NextResponse.json({ error: "webhook not configured" }, { status: 400 });
  }

  let event;
  try {
    // The signature proves the call really came from Stripe. It is checked against the exact bytes sent.
    event = getStripe().webhooks.constructEvent(await request.text(), signature, secret);
  } catch {
    return NextResponse.json({ error: "invalid signature" }, { status: 400 });
  }

  const db = getDb();
  if (event.type === "payment_intent.succeeded") {
    const outcome = await handlePaymentSucceeded(db, event.data.object.id, new Date());
    if (outcome === "refund_needed") {
      await stripeGateway().refund(event.data.object.id);
      await markRefunded(db, event.data.object.id);
    }
  } else if (event.type === "payment_intent.payment_failed" || event.type === "payment_intent.canceled") {
    await handlePaymentFailed(db, event.data.object.id);
  }
  return NextResponse.json({ received: true });
}
