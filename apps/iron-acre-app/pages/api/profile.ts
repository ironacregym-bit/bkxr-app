
// pages/api/profile.ts
import type { NextApiRequest, NextApiResponse } from "next";
import firestore from "../../lib/firestoreClient";
import { getServerSession } from "next-auth";
import { authOptions } from "./auth/[...nextauth]";
import { profileUpdateFields, profileUpdateSchema } from "../../lib/profile-update";
import { z } from "zod";
import { isAdminUser } from "../../lib/trusted-admin";

const querySchema = z.object({ email: z.string().email().optional() }).strict();

interface ProfileResponse {
  email: string;
  name: string;
  image: string;
  created_at: string;
  last_login_at: string;

  // metrics
  DOB: string;
  sex: string;
  height_cm: number | null;
  weight_kg: number | null;
  bodyfat_pct: number | null;

  // activity + targets (canonical: caloric_target)
  activity_factor: number | null;
  caloric_target: number | null;
  protein_target: number | null;
  carb_target: number | null;
  fat_target: number | null;

  // context
  gym_id: string | null;
  requested_user_type: "gym" | "online" | null;
  requested_gym_id: string | null;
  requested_gym_name: string | null;
  location: string;
  role: string | null;

  // goals
  goal_primary: "lose" | "tone" | "gain" | null;
  goal_intensity: "small" | "large" | "maint" | "lean" | null;

  // onboarding extras
  equipment: { bodyweight?: boolean; kettlebell?: boolean; dumbbell?: boolean } | null;
  preferences: { boxing_focus?: boolean; kettlebell_focus?: boolean; schedule_days?: number } | null;

  // 🔐 premium access flags
  subscription_status: string | null;
  membership_status: string | null;

  // NEW (read-only): trial/subscription fields for UI
  trial_start: string;
  trial_end: string;
  grace_until: string;
  is_premium: boolean;
  stripe_customer_id?: string | null;
  stripe_subscription_id?: string | null;
}

function toIsoStringOrEmpty(value: any): string {
  if (!value) return "";
  if (typeof value === "object" && typeof value.toDate === "function") {
    try { return value.toDate().toISOString(); } catch { return ""; }
  }
  if (typeof value === "object" && typeof value.seconds === "number") {
    const ms = value.seconds * 1000 + Math.floor((value.nanoseconds ?? 0) / 1e6);
    return new Date(ms).toISOString();
  }
  if (typeof value === "object" && typeof value._seconds === "number") {
    const ms = value._seconds * 1000 + Math.floor((value._nanoseconds ?? 0) / 1e6);
    return new Date(ms).toISOString();
  }
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return new Date(value).toISOString();
  return "";
}

function buildProfileResponse(email: string, data: Record<string, any> = {}): ProfileResponse {
  // Prefer caloric_target; fallback to calorie_target if older docs have it
  const caloric =
    typeof data.caloric_target === "number" ? data.caloric_target :
    typeof data.calorie_target === "number" ? data.calorie_target : null;

  return {
    // identity
    email: (typeof data.email === "string" && data.email.trim()) || email,
    name: (typeof data.name === "string" && data.name) || "",
    image: (typeof data.image === "string" && data.image) || "",
    created_at: toIsoStringOrEmpty(data.created_at),
    last_login_at: toIsoStringOrEmpty(data.last_login_at),

    // metrics
    DOB: (typeof data.DOB === "string" && data.DOB) || "",
    sex: (typeof data.sex === "string" && data.sex) || "",
    height_cm: typeof data.height_cm === "number" ? data.height_cm : null,
    weight_kg: typeof data.weight_kg === "number" ? data.weight_kg : null,
    bodyfat_pct: typeof data.bodyfat_pct === "number" ? data.bodyfat_pct : null,

    // activity + targets
    activity_factor: typeof data.activity_factor === "number" ? data.activity_factor : null,
    caloric_target: caloric,
    protein_target: typeof data.protein_target === "number" ? data.protein_target : null,
    carb_target: typeof data.carb_target === "number" ? data.carb_target : null,
    fat_target: typeof data.fat_target === "number" ? data.fat_target : null,

    // context
    gym_id: typeof data.gym_id === "string" ? data.gym_id : null,
    requested_user_type: data.requested_user_type === "gym" || data.requested_user_type === "online" ? data.requested_user_type : null,
    requested_gym_id: typeof data.requested_gym_id === "string" ? data.requested_gym_id : null,
    requested_gym_name: typeof data.requested_gym_name === "string" ? data.requested_gym_name : null,
    location: (typeof data.location === "string" && data.location.trim()) || "",
    role: typeof data.role === "string" ? data.role : null,

    // goals
    goal_primary:
      data.goal_primary === "lose" || data.goal_primary === "tone" || data.goal_primary === "gain"
        ? data.goal_primary
        : null,
    goal_intensity:
      data.goal_intensity === "small" ||
      data.goal_intensity === "large" ||
      data.goal_intensity === "maint" ||
      data.goal_intensity === "lean"
        ? data.goal_intensity
        : null,

    // onboarding extras
    equipment: data.equipment ?? null,
    preferences: data.preferences ?? null,

    // 🔐 premium access flags (pass-through; string or null)
    subscription_status: typeof data.subscription_status === "string" ? data.subscription_status : null,
    membership_status: typeof data.membership_status === "string" ? data.membership_status : null,

    // NEW (read-only) — exposed for UI
    trial_start: toIsoStringOrEmpty(data.trial_start),
    trial_end: toIsoStringOrEmpty(data.trial_end),
    grace_until: toIsoStringOrEmpty(data.grace_until),
    is_premium: Boolean(data.is_premium),
    stripe_customer_id: typeof data.stripe_customer_id === "string" ? data.stripe_customer_id : null,
    stripe_subscription_id: typeof data.stripe_subscription_id === "string" ? data.stripe_subscription_id : null,
  };
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET" && req.method !== "PATCH") {
    res.setHeader("Allow", "GET, PATCH");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const session = await getServerSession(req, res, authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return res.status(401).json({ error: "Unauthorized" });
  const query = querySchema.safeParse(req.query);
  if (!query.success) return res.status(400).json({ error: "Invalid query" });
  if (query.data.email && query.data.email.trim().toLowerCase() !== email) {
    return res.status(403).json({ error: "Forbidden" });
  }
  res.setHeader("Cache-Control", "no-store");

  try {
    // Use lowercase 'users' collection; docId is the email string
    const docRef = firestore.collection("users").doc(email);

    if (req.method === "GET") {
      const snap = await docRef.get();
      if (!snap.exists) {
        return res.status(200).json(
          buildProfileResponse(email, {
            name: "", image: "", DOB: "", sex: "",
            height_cm: null, weight_kg: null, bodyfat_pct: null,
            activity_factor: null, caloric_target: null,
            protein_target: null, carb_target: null, fat_target: null,
            goal_primary: null, goal_intensity: null,
            equipment: null, preferences: null, gym_id: null,
            location: "", role: isAdminUser(session?.user) ? "admin" : "user", created_at: "", last_login_at: "",
            subscription_status: null, membership_status: null,
            trial_start: "", trial_end: "", grace_until: "",
            is_premium: false, stripe_customer_id: null, stripe_subscription_id: null,
          })
        );
      }
      const data = snap.data() || {};
      return res.status(200).json(buildProfileResponse(email, { ...data, role: isAdminUser(session?.user) ? "admin" : "user" }));
    }

    if (req.method === "PATCH") {
      const parsed = profileUpdateSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Invalid profile fields" });
      await docRef.set(profileUpdateFields(parsed.data), { merge: true });
      const updated = await docRef.get();
      return res.status(200).json(buildProfileResponse(email, { ...updated.data(), role: isAdminUser(session?.user) ? "admin" : "user" }));
    }

  } catch (err: any) {
    console.error("Profile API error:", err?.message || err);
    return res.status(500).json({ error: "Failed to process profile request" });
  }
}
