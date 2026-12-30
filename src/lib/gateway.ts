import Stripe from "stripe";

/** The few payment operations the booking code needs. Tests replace this with a fake. */
export type PaymentGateway = {
  createPaymentIntent(args: {
    amountHkd: number;
    metadata: Record<string, string>;
    receiptEmail?: string;
  }): Promise<{ id: string; clientSecret: string }>;
  refund(paymentIntentId: string): Promise<void>;
};

let stripe: Stripe | undefined;

export function getStripe(): Stripe {
  if (!stripe) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
    stripe = new Stripe(key);
  }
  return stripe;
}

export function stripeGateway(): PaymentGateway {
  return {
    async createPaymentIntent({ amountHkd, metadata, receiptEmail }) {
      const intent = await getStripe().paymentIntents.create({
        // Stripe counts Hong Kong dollars in cents.
        amount: amountHkd * 100,
        currency: "hkd",
        automatic_payment_methods: { enabled: true },
        metadata,
        receipt_email: receiptEmail,
      });
      if (!intent.client_secret) throw new Error("Stripe returned no client secret");
      return { id: intent.id, clientSecret: intent.client_secret };
    },
    async refund(paymentIntentId) {
      await getStripe().refunds.create({ payment_intent: paymentIntentId });
    },
  };
}

/** Booking stays closed until it is switched on and Stripe is configured. */
export function bookingIsOpen(): boolean {
  return process.env.BOOKING_OPEN === "true" && Boolean(process.env.STRIPE_SECRET_KEY);
}
