import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  record: undefined as Record<string, unknown> | undefined,
  checkoutCreate: vi.fn(),
  checkoutRetrieve: vi.fn(),
  subscriptionRetrieve: vi.fn(),
  priceRetrieve: vi.fn(),
  portalCreate: vi.fn(),
  portalConfig: vi.fn(),
  tenantStatus: "active",
  memberRole: "owner",
  granted: false,
  paths: [] as string[],
}));
vi.mock("./agent-grants", () => ({ hasAgentGrant: async () => mocks.granted }));
vi.mock("stripe", () => ({
  default: class {
    checkout = { sessions: { create: mocks.checkoutCreate, retrieve: mocks.checkoutRetrieve } };
    subscriptions = { retrieve: mocks.subscriptionRetrieve };
    prices = { retrieve: mocks.priceRetrieve };
    billingPortal = { sessions: { create: mocks.portalCreate }, configurations: { retrieve: mocks.portalConfig } };
  },
}));
vi.mock("./server-auth", () => {
  const ref = {
    kind: "subscription",
    get: async () => ({ exists: Boolean(mocks.record), data: () => mocks.record }),
  };
  return {
    ApiError: class ApiError extends Error { constructor(public statusCode: number, message: string) { super(message); } },
    adminDb: {
      collection: (collection: string) => {
        mocks.paths.push(collection);
        return { doc: (tenant: string) => {
          mocks.paths.push(tenant);
          return { kind: "tenant", collection: (sub: string) => {
            mocks.paths.push(sub);
            return { doc: (id: string) => { mocks.paths.push(id); return sub === "members" ? { kind: "member" } : ref; } };
          } };
        } };
      },
      runTransaction: async (callback: (transaction: unknown) => Promise<unknown>) => callback({
        get: async (target: { kind: string }) => {
          if (target.kind === "tenant") return { exists: true, get: (field: string) => field === "tenantId" ? "tenant-a" : mocks.tenantStatus };
          if (target.kind === "member") return { exists: true, get: (field: string) => ({ tenantId: "tenant-a", userId: "user-a", role: mocks.memberRole }[field]) };
          return ref.get();
        },
        set: (_ref: unknown, value: Record<string, unknown>) => { mocks.record = value; },
        update: (_ref: unknown, value: Record<string, unknown>) => { mocks.record = { ...mocks.record, ...value }; },
      }),
    },
  };
});

import { createBillingPortal, getAgentSubscription, requireAgentSubscription, startAgentCheckout } from "./agent-subscription";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.record = undefined;
  mocks.paths = [];
  mocks.tenantStatus = "active";
  mocks.memberRole = "owner";
  mocks.granted = false;
  vi.stubEnv("ENAIBLE_FREE_TEST_TENANT_ID", "");
  vi.stubEnv("ENAIBLE_STRIPE_SECRET_KEY", "sk_test_dummy");
  vi.stubEnv("ENAIBLE_WORKOUT_STRIPE_PRICE_ID", "price_test");
  vi.stubEnv("ENAIBLE_STRIPE_PORTAL_CONFIGURATION_ID", "bpc_test");
  vi.stubEnv("ENAIBLE_URL", "https://enaible.example");
  mocks.priceRetrieve.mockResolvedValue({ active: true, currency: "gbp", unit_amount: 500, recurring: { interval: "month", interval_count: 1 } });
  mocks.portalConfig.mockResolvedValue({ active: true, features: { subscription_update: { enabled: false }, subscription_cancel: { enabled: true }, payment_method_update: { enabled: true } } });
});
afterEach(() => vi.unstubAllEnvs());

describe("organisation agent subscriptions", () => {
  it("only grants the exact configured test tenant free access", async () => {
    vi.stubEnv("ENAIBLE_FREE_TEST_TENANT_ID", "iron-acre-id");
    expect(await getAgentSubscription("iron-acre-id", "workout-builder")).toMatchObject({ status: "free_test", canWrite: true });
    await expect(requireAgentSubscription("another-id", "workout-builder")).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.paths).toEqual(["enaible_tenants", "another-id", "enaible_agent_subscriptions", "workout-builder"]);
  });

  it("allows an administrator grant without a paid subscription", async () => {
    mocks.granted = true;
    expect(await getAgentSubscription("tenant-a", "workout-builder")).toMatchObject({ status: "granted", canWrite: true });
    await expect(requireAgentSubscription("tenant-a", "workout-builder")).resolves.toBeUndefined();
    mocks.granted = false;
    await expect(requireAgentSubscription("tenant-a", "workout-builder")).rejects.toMatchObject({ statusCode: 403 });
  });

  it("reuses a checkout rather than creating duplicate subscriptions", async () => {
    mocks.checkoutCreate.mockImplementation(async (params: { metadata: object }) => ({
      id: "cs_test", url: "https://checkout.stripe.com/test", metadata: params.metadata,
    }));
    expect(await startAgentCheckout("tenant-a", "workout-builder", "user-a")).toBe("https://checkout.stripe.com/test");
    expect(mocks.record).toMatchObject({ tenantId: "tenant-a", agentId: "workout-builder", priceId: "price_test", checkoutSessionId: "cs_test" });
    mocks.checkoutRetrieve.mockResolvedValue({
      id: "cs_test", mode: "subscription", status: "open", url: "https://checkout.stripe.com/test",
      metadata: { tenantId: "tenant-a", agentId: "workout-builder", attemptId: mocks.record!.attemptId },
    });
    expect(await startAgentCheckout("tenant-a", "workout-builder", "user-a")).toBe("https://checkout.stripe.com/test");
    expect(mocks.checkoutCreate).toHaveBeenCalledTimes(1);
    expect(mocks.checkoutCreate.mock.calls[0][1].idempotencyKey).toMatch(/^enaible-checkout-/);
  });

  it("records an already-completed idempotent checkout before asking for a refresh", async () => {
    mocks.checkoutCreate.mockResolvedValue({ id: "cs_completed", url: null });
    await expect(startAgentCheckout("tenant-a", "workout-builder", "user-a")).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.record).toMatchObject({ checkoutSessionId: "cs_completed" });
  });

  it("rechecks the tenant and owner before reserving a checkout", async () => {
    mocks.tenantStatus = "archived";
    await expect(startAgentCheckout("tenant-a", "workout-builder", "user-a")).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.checkoutCreate).not.toHaveBeenCalled();
    mocks.tenantStatus = "active";
    mocks.memberRole = "operator";
    await expect(startAgentCheckout("tenant-a", "workout-builder", "user-a")).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.checkoutCreate).not.toHaveBeenCalled();
  });

  it("does not retry an uncertain checkout after the idempotency window", async () => {
    mocks.record = { tenantId: "tenant-a", agentId: "workout-builder", attemptId: "9b80401a-e762-4b56-a3ac-8bcb992a4b03", priceId: "price_test", createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString() };
    await expect(startAgentCheckout("tenant-a", "workout-builder", "user-a")).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.checkoutCreate).not.toHaveBeenCalled();
  });

  it("checks current Stripe status and tenant metadata before granting access", async () => {
    mocks.record = { tenantId: "tenant-a", agentId: "workout-builder", attemptId: "9b80401a-e762-4b56-a3ac-8bcb992a4b03", priceId: "price_test", createdAt: new Date().toISOString(), checkoutSessionId: "cs_test" };
    const metadata = { tenantId: "tenant-a", agentId: "workout-builder", attemptId: mocks.record.attemptId };
    mocks.checkoutRetrieve.mockResolvedValue({ id: "cs_test", mode: "subscription", status: "complete", subscription: "sub_test", customer: "cus_test", metadata });
    const stripeSubscription = { customer: "cus_test", metadata, items: { data: [{ price: { id: "price_test" }, quantity: 1 }] } };
    mocks.subscriptionRetrieve.mockResolvedValue({ ...stripeSubscription, status: "active" });
    expect(await getAgentSubscription("tenant-a", "workout-builder")).toMatchObject({ status: "active", canWrite: true });
    mocks.granted = true;
    expect(await getAgentSubscription("tenant-a", "workout-builder")).toMatchObject({ status: "active", canWrite: true, customerId: "cus_test" });
    mocks.portalConfig.mockResolvedValue({ active: true, features: { subscription_update: { enabled: false }, subscription_cancel: { enabled: true }, payment_method_update: { enabled: true } } });
    mocks.portalCreate.mockResolvedValue({ url: "https://billing.stripe.com/test" });
    expect(await createBillingPortal("tenant-a", "workout-builder")).toBe("https://billing.stripe.com/test");
    expect(mocks.portalCreate).toHaveBeenCalledWith({ customer: "cus_test", configuration: "bpc_test", return_url: "https://enaible.example/workout-agent" });
    mocks.granted = false;
    mocks.portalConfig.mockResolvedValue({ active: true, features: { subscription_update: { enabled: true }, subscription_cancel: { enabled: true }, payment_method_update: { enabled: true } } });
    await expect(createBillingPortal("tenant-a", "workout-builder")).rejects.toMatchObject({ statusCode: 503 });
    mocks.subscriptionRetrieve.mockResolvedValue({ ...stripeSubscription, status: "past_due" });
    await expect(requireAgentSubscription("tenant-a", "workout-builder")).rejects.toMatchObject({ statusCode: 403 });
    mocks.subscriptionRetrieve.mockResolvedValue({ ...stripeSubscription, status: "active", pause_collection: { behavior: "void" } });
    expect(await getAgentSubscription("tenant-a", "workout-builder")).toMatchObject({ status: "paused", canWrite: false });
    mocks.subscriptionRetrieve.mockResolvedValue({ ...stripeSubscription, status: "canceled" });
    expect(await getAgentSubscription("tenant-a", "workout-builder")).toMatchObject({ canWrite: false, replaceable: true });
    mocks.subscriptionRetrieve.mockResolvedValue({ ...stripeSubscription, status: "active", metadata: { ...metadata, tenantId: "tenant-b" } });
    await expect(getAgentSubscription("tenant-a", "workout-builder")).rejects.toThrow("does not match");
  });

  it("rejects incorrect prices and cannot open a portal without a subscription", async () => {
    mocks.priceRetrieve.mockResolvedValue({ active: true, currency: "usd", unit_amount: 500, recurring: { interval: "month", interval_count: 1 } });
    await expect(startAgentCheckout("tenant-a", "workout-builder", "user-a")).rejects.toMatchObject({ statusCode: 503 });
    expect(mocks.checkoutCreate).not.toHaveBeenCalled();
    await expect(createBillingPortal("tenant-a", "workout-builder")).rejects.toMatchObject({ statusCode: 409 });
  });
});
