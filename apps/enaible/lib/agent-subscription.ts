import { createHash, randomUUID } from "crypto";
import Stripe from "stripe";
import { z } from "zod";
import { adminDb, ApiError } from "./server-auth";
import { ENAIBLE_TENANTS_COLLECTION, isActiveTenant } from "./collections";
import { agentIdSchema, agents, type AgentId } from "./agent-catalogue";
import { hasAgentGrant } from "./agent-grants";

const subscriptionRecordSchema = z.object({
  tenantId: z.string().min(1),
  agentId: agentIdSchema,
  attemptId: z.string().uuid(),
  priceId: z.string().min(1),
  createdAt: z.string().datetime(),
  checkoutSessionId: z.string().min(1).optional(),
}).strict();
type SubscriptionRecord = z.infer<typeof subscriptionRecordSchema>;

type SubscriptionState = {
  status: string;
  canWrite: boolean;
  checkoutUrl?: string;
  customerId?: string;
  replaceable: boolean;
};

function freeTenant(tenantId: string) {
  return Boolean(process.env.ENAIBLE_FREE_TEST_TENANT_ID && process.env.ENAIBLE_FREE_TEST_TENANT_ID === tenantId);
}

function stripeClient() {
  if (!process.env.ENAIBLE_STRIPE_SECRET_KEY) throw new ApiError(503, "Stripe billing is not configured");
  return new Stripe(process.env.ENAIBLE_STRIPE_SECRET_KEY, { apiVersion: "2023-10-16", timeout: 10000, maxNetworkRetries: 1 });
}

async function portalConfiguration(stripe: Stripe) {
  const configurationId = process.env.ENAIBLE_STRIPE_PORTAL_CONFIGURATION_ID;
  if (!configurationId) throw new ApiError(503, "Stripe billing portal is not configured");
  const configuration = await stripe.billingPortal.configurations.retrieve(configurationId);
  if (!configuration.active || configuration.features.subscription_update.enabled ||
      !configuration.features.subscription_cancel.enabled || !configuration.features.payment_method_update.enabled) {
    throw new ApiError(503, "Stripe billing portal configuration is invalid");
  }
  return configurationId;
}

function subscriptionRef(tenantId: string, agentId: AgentId) {
  return adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(tenantId).collection("enaible_agent_subscriptions").doc(agentId);
}

function parseRecord(value: unknown, tenantId: string, agentId: AgentId) {
  const parsed = subscriptionRecordSchema.safeParse(value);
  if (!parsed.success || parsed.data.tenantId !== tenantId || parsed.data.agentId !== agentId) throw new Error("Invalid agent subscription record");
  return parsed.data;
}

function origin() {
  const value = process.env.ENAIBLE_URL;
  if (!value) throw new ApiError(503, "EnAIble URL is not configured");
  let url: URL;
  try { url = new URL(value); } catch { throw new ApiError(503, "EnAIble URL is invalid"); }
  if ((url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new ApiError(503, "EnAIble URL must be an HTTPS origin");
  }
  return url.origin;
}

function validateSession(session: Stripe.Checkout.Session, record: SubscriptionRecord) {
  if (session.id !== record.checkoutSessionId || session.mode !== "subscription" ||
      session.metadata?.tenantId !== record.tenantId || session.metadata?.agentId !== record.agentId ||
      session.metadata?.attemptId !== record.attemptId) throw new Error("Checkout session does not match the organisation subscription");
}

async function stateForRecord(record: SubscriptionRecord): Promise<SubscriptionState> {
  if (!record.checkoutSessionId) return { status: "checkout_pending", canWrite: false, replaceable: false };
  const stripe = stripeClient();
  const session = await stripe.checkout.sessions.retrieve(record.checkoutSessionId);
  validateSession(session, record);
  if (session.status === "expired") return { status: "checkout_expired", canWrite: false, replaceable: true };
  if (session.status === "open" && session.url) return { status: "checkout_open", canWrite: false, checkoutUrl: session.url, replaceable: false };
  if (session.status !== "complete" || !session.subscription || !session.customer) throw new ApiError(503, "Stripe checkout is not ready; try again shortly");
  const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription.id;
  const customerId = typeof session.customer === "string" ? session.customer : session.customer.id;
  const subscription = await stripe.subscriptions.retrieve(subscriptionId);
  const subscriptionCustomer = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
  if (subscriptionCustomer !== customerId || subscription.metadata.tenantId !== record.tenantId ||
      subscription.metadata.agentId !== record.agentId || subscription.metadata.attemptId !== record.attemptId ||
      subscription.items.data.length !== 1 || subscription.items.data[0].price.id !== record.priceId ||
      subscription.items.data[0].quantity !== 1) {
    throw new Error("Stripe subscription does not match the organisation agent");
  }
  return {
    status: subscription.pause_collection ? "paused" : subscription.status,
    canWrite: !subscription.pause_collection && (subscription.status === "active" || subscription.status === "trialing"),
    customerId,
    replaceable: subscription.status === "canceled" || subscription.status === "incomplete_expired",
  };
}

export async function getAgentSubscription(tenantId: string, agentId: AgentId): Promise<SubscriptionState> {
  if (freeTenant(tenantId)) return { status: "free_test", canWrite: true, replaceable: false };
  const granted = await hasAgentGrant(tenantId, agentId);
  const snapshot = await subscriptionRef(tenantId, agentId).get();
  if (!snapshot.exists) return granted
    ? { status: "granted", canWrite: true, replaceable: false }
    : { status: "not_subscribed", canWrite: false, replaceable: true };
  const state = await stateForRecord(parseRecord(snapshot.data(), tenantId, agentId));
  return granted && !state.canWrite ? { ...state, status: "granted", canWrite: true, replaceable: false } : state;
}

export async function requireAgentSubscription(tenantId: string, agentId: AgentId) {
  const state = await getAgentSubscription(tenantId, agentId);
  if (!state.canWrite) throw new ApiError(403, "An active agent subscription is required for changes and runs");
}

export async function startAgentCheckout(tenantId: string, agentId: AgentId, uid: string) {
  if (freeTenant(tenantId)) throw new ApiError(409, "This organisation has free test access");
  if (await hasAgentGrant(tenantId, agentId)) throw new ApiError(409, "This organisation already has administrator-granted access");
  const stripe = stripeClient();
  await portalConfiguration(stripe);
  const priceId = process.env.ENAIBLE_WORKOUT_STRIPE_PRICE_ID;
  if (!priceId) throw new ApiError(503, "Agent price is not configured");
  const price = await stripe.prices.retrieve(priceId);
  if (!price.active || price.currency !== "gbp" || price.unit_amount !== agents[agentId].monthlyPriceGbp * 100 ||
      price.recurring?.interval !== "month" || price.recurring.interval_count !== 1) {
    throw new ApiError(503, "Agent price must be an active £5 GBP monthly recurring Stripe price");
  }
  const base = origin();
  const ref = subscriptionRef(tenantId, agentId);
  const existing = await ref.get();
  let previous: SubscriptionRecord | undefined;
  if (existing.exists) {
    previous = parseRecord(existing.data(), tenantId, agentId);
    const state = await stateForRecord(previous);
    if (state.canWrite) throw new ApiError(409, "This agent is already subscribed");
    if (state.checkoutUrl) return state.checkoutUrl;
    if (!state.replaceable && previous.checkoutSessionId) throw new ApiError(409, "Use billing management to restore or cancel the existing subscription");
  }
  const record = await adminDb.runTransaction(async (transaction) => {
    const tenantRef = adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(tenantId);
    const [tenant, member, current] = await Promise.all([
      transaction.get(tenantRef),
      transaction.get(tenantRef.collection("members").doc(uid)),
      transaction.get(ref),
    ]);
    if (!tenant.exists || tenant.get("tenantId") !== tenantId || !isActiveTenant(tenant.get("status")) ||
        !member.exists || member.get("tenantId") !== tenantId || member.get("userId") !== uid || member.get("role") !== "owner") {
      throw new ApiError(403, "Organisation billing access is no longer available");
    }
    if (current.exists) {
      const currentRecord = parseRecord(current.data(), tenantId, agentId);
      if (!currentRecord.checkoutSessionId) return currentRecord;
      if (!previous || currentRecord.attemptId !== previous.attemptId || currentRecord.checkoutSessionId !== previous.checkoutSessionId) {
        throw new ApiError(409, "Subscription changed; refresh and try again");
      }
    } else if (previous) throw new ApiError(409, "Subscription changed; refresh and try again");
    const newRecord: SubscriptionRecord = { tenantId, agentId, attemptId: randomUUID(), priceId, createdAt: new Date().toISOString() };
    transaction.set(ref, newRecord);
    return newRecord;
  });
  if (Date.now() - Date.parse(record.createdAt) >= 23 * 60 * 60 * 1000) {
    throw new ApiError(409, "Checkout could not be confirmed; contact support before retrying to avoid duplicate charges");
  }
  const metadata = { tenantId, agentId, attemptId: record.attemptId };
  const key = createHash("sha256").update(`${tenantId}:${agentId}:${record.attemptId}`).digest("hex");
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    payment_method_types: ["card"],
    line_items: [{ price: record.priceId, quantity: 1 }],
    metadata,
    subscription_data: { metadata },
    success_url: `${base}/workout-agent?checkout=success`,
    cancel_url: `${base}/workout-agent?checkout=cancelled`,
  }, { idempotencyKey: `enaible-checkout-${key}` });
  await adminDb.runTransaction(async (transaction) => {
    const current = await transaction.get(ref);
    const saved = parseRecord(current.data(), tenantId, agentId);
    if (saved.attemptId !== record.attemptId || (saved.checkoutSessionId && saved.checkoutSessionId !== session.id)) throw new Error("Checkout reservation changed");
    transaction.update(ref, { checkoutSessionId: session.id });
  });
  if (!session.url) throw new ApiError(409, "Checkout has completed or expired; refresh the agent page");
  return session.url;
}

export async function createBillingPortal(tenantId: string, agentId: AgentId) {
  const state = await getAgentSubscription(tenantId, agentId);
  if (!state.customerId) throw new ApiError(409, "No Stripe subscription is available to manage");
  const stripe = stripeClient();
  const configurationId = await portalConfiguration(stripe);
  const portal = await stripe.billingPortal.sessions.create({ customer: state.customerId, configuration: configurationId, return_url: `${origin()}/workout-agent` });
  return portal.url;
}
