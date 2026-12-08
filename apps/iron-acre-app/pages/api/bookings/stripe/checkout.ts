// pages/api/bookings/stripe/checkout.ts
import type { NextApiRequest, NextApiResponse } from "next";
import firestore from "../../../../lib/firestoreClient";
import { Timestamp } from "@google-cloud/firestore";
import Stripe from "stripe";
import { z } from "zod";
import { requireApiUser } from "../../../../lib/require-api-user";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY as string);

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const email = await requireApiUser(req, res);
  if (!email) return;
  const parsed = z.object({
    booking_id: z.string().trim().min(1).max(1500).refine((id) => !id.includes("/") && id !== "." && id !== ".."),
  }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid booking request" });
  const { booking_id } = parsed.data;

  try {
    const bookingRef = firestore.collection("bookings").doc(booking_id);
    const bookingSnap = await bookingRef.get();

    if (!bookingSnap.exists) {
      return res.status(404).json({ error: "Booking not found" });
    }

    const booking = bookingSnap.data() as any;
    if (typeof booking?.user_email !== "string" || booking.user_email.trim().toLowerCase() !== email) {
      return res.status(403).json({ error: "Forbidden" });
    }

    if (String(booking?.status || "") !== "pending_payment") {
      return res.status(400).json({ error: "Booking is not pending payment" });
    }

    if (String(booking?.payment_method || "") !== "stripe") {
      return res.status(400).json({ error: "Booking is not a Stripe prebook booking" });
    }

    const amountGbp = Number(booking?.amount_gbp ?? 9);
    const unitAmountPence = Math.round(amountGbp * 100);

    if (!Number.isFinite(unitAmountPence) || unitAmountPence <= 0) {
      return res.status(400).json({ error: "Invalid booking amount" });
    }

    const className = String(booking?.class_name || booking?.class_id || "Iron Acre Session").trim();
    const gymName = String(booking?.gym_name || "Iron Acre Gym").trim();
    const productName = `${className} – ${gymName}`;

    const configuredUrl = process.env.NEXTAUTH_URL;
    if (!configuredUrl) return res.status(500).json({ error: "Application URL is not configured" });
    const origin = new URL(configuredUrl);
    if (!["http:", "https:"].includes(origin.protocol) || origin.username || origin.password) {
      return res.status(500).json({ error: "Application URL is invalid" });
    }
    const baseUrl = origin.origin;

    const checkout = await stripe.checkout.sessions.create({
      mode: "payment",
      customer_email: booking?.user_email || booking?.guest_email || undefined,
      line_items: [
        {
          price_data: {
            currency: "gbp",
            unit_amount: unitAmountPence,
            product_data: {
              name: productName,
            },
          },
          quantity: 1,
        },
      ],
      metadata: {
        booking_id,
        session_id: String(booking?.session_id || ""),
        class_id: String(booking?.class_id || ""),
        class_name: className,
        gym_name: gymName,
        booking_type: "class_prebook",
      },
      success_url: `${baseUrl}/book/success?booking_id=${encodeURIComponent(booking_id)}`,
      cancel_url: `${baseUrl}/book/cancel?booking_id=${encodeURIComponent(booking_id)}`,
    });

    await bookingRef.set(
      {
        stripe_checkout_session_id: checkout.id,
        updated_at: Timestamp.now(),
      },
      { merge: true }
    );

    return res.status(200).json({
      ok: true,
      url: checkout.url,
    });
  } catch (e: any) {
    console.error("[bookings/stripe/checkout]", e?.message || e);
    return res.status(500).json({ error: "Failed to create checkout session" });
  }
}
