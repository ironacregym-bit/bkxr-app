import { createHash, randomBytes } from "node:crypto";
import type { Transaction } from "firebase-admin/firestore";
import { z } from "zod";
import { authorizationUrl, exchangeAuthorizationCode, refreshTokens, WorkflowMaxReadClient } from "@pt/workflowmax";
import { ENAIBLE_TENANTS_COLLECTION, isActiveTenant } from "./collections";
import { adminDb, ApiError, type TenantContext } from "./server-auth";
import { readWorkflowMaxSecret, validateWorkflowMaxSecretConfiguration, writeWorkflowMaxSecret } from "./workflowmax-secrets";

const stateSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const accountSchema = z.uuid();
const codeSchema = z.string().min(1).max(4096);
const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const nonce = () => randomBytes(32).toString("base64url");
const tenantRef = (context: TenantContext) => adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(context.tenantId);
const connectionRef = (context: TenantContext) => tenantRef(context).collection("integrations").doc("workflowmax");

function oauthConfig() {
  const rawOrigin = process.env.ENAIBLE_URL;
  if (!rawOrigin) throw new Error("ENAIBLE_URL is required.");
  const origin = new URL(rawOrigin);
  if (origin.protocol !== "https:" || origin.username || origin.password || origin.search || origin.hash || origin.pathname !== "/") {
    throw new Error("ENAIBLE_URL must be an HTTPS origin.");
  }
  return {
    clientId: z.uuid().parse(process.env.WORKFLOWMAX_CLIENT_ID),
    clientSecret: z.string().min(1).parse(process.env.WORKFLOWMAX_CLIENT_SECRET),
    redirectUri: `${origin.origin}/api/workflowmax/callback`,
  };
}

async function assertManager(tx: Transaction, context: TenantContext) {
  const tenant = tenantRef(context);
  const [organisation, member] = await Promise.all([tx.get(tenant), tx.get(tenant.collection("members").doc(context.uid))]);
  if (!organisation.exists || organisation.get("tenantId") !== context.tenantId || !isActiveTenant(organisation.get("status")) ||
      !member.exists || member.get("tenantId") !== context.tenantId || member.get("userId") !== context.uid ||
      !["owner", "administrator"].includes(member.get("role"))) {
    throw new ApiError(403, "Organisation access is no longer available.");
  }
}

export async function beginWorkflowMaxConnection(context: TenantContext, input: { accountId: string }) {
  const accountId = accountSchema.parse(input.accountId);
  const state = nonce();
  const url = authorizationUrl({ ...oauthConfig(), state });
  validateWorkflowMaxSecretConfiguration();
  const ref = connectionRef(context);
  await adminDb.runTransaction(async (tx) => {
    await assertManager(tx, context);
    tx.set(ref, {
      tenantId: context.tenantId, accountId, status: "authorizing", createdBy: context.uid,
      stateHash: sha(state), expiresAt: Date.now() + 10 * 60_000, updatedAt: Date.now(),
    });
  });
  return { authorizationUrl: url };
}

async function claimCallback(context: TenantContext, state: string) {
  const checkedState = stateSchema.parse(state);
  const ref = connectionRef(context);
  const operationId = nonce();
  const accountId = await adminDb.runTransaction(async (tx) => {
    await assertManager(tx, context);
    const snapshot = await tx.get(ref);
    const data = snapshot.data();
    if (!snapshot.exists || data?.tenantId !== context.tenantId || data.createdBy !== context.uid ||
        data.status !== "authorizing" || data.stateHash !== sha(checkedState) ||
        !Number.isSafeInteger(data.expiresAt) || data.expiresAt <= Date.now()) {
      throw new ApiError(409, "WorkflowMax authorization is expired or invalid.");
    }
    const account = accountSchema.parse(data.accountId);
    tx.update(ref, { status: "exchanging", operationId, stateHash: null, updatedAt: Date.now() });
    return account;
  });
  return { operationId, accountId };
}

async function markNeedsReconnect(context: TenantContext, operationId: string) {
  const ref = connectionRef(context);
  await adminDb.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);
    if (snapshot.get("tenantId") === context.tenantId && snapshot.get("operationId") === operationId &&
        ["exchanging", "refreshing"].includes(snapshot.get("status"))) {
      tx.update(ref, { status: "needs_reconnect", operationId: null, updatedAt: Date.now() });
    }
  });
}

async function saveVersion(context: TenantContext, operationId: string, version: string, expiresAt: number, expectedStatus: string) {
  const ref = connectionRef(context);
  await adminDb.runTransaction(async (tx) => {
    await assertManager(tx, context);
    const snapshot = await tx.get(ref);
    if (!snapshot.exists || snapshot.get("tenantId") !== context.tenantId ||
        snapshot.get("status") !== expectedStatus || snapshot.get("operationId") !== operationId) {
      throw new ApiError(409, "WorkflowMax connection changed; connect again.");
    }
    tx.update(ref, { status: "connected", secretVersion: version, tokenExpiresAt: expiresAt, operationId: null, updatedAt: Date.now() });
  });
}

export async function completeWorkflowMaxConnection(context: TenantContext, input: { state: string; code?: string }) {
  const { operationId, accountId } = await claimCallback(context, input.state);
  try {
    if (!input.code) throw new Error("Authorization was declined.");
    const tokens = await exchangeAuthorizationCode(oauthConfig(), codeSchema.parse(input.code));
    await new WorkflowMaxReadClient({ accountId, accessToken: tokens.access_token }).verifyAccount();
    const version = await writeWorkflowMaxSecret({ tenantId: context.tenantId, accountId, accessToken: tokens.access_token, refreshToken: tokens.refresh_token });
    await saveVersion(context, operationId, version, Date.now() + tokens.expires_in * 1000, "exchanging");
  } catch (error) {
    await markNeedsReconnect(context, operationId);
    console.error("[WorkflowMax] connection could not be completed", error instanceof Error ? error.name : "UnknownError");
    if (error instanceof ApiError) throw error;
    throw new ApiError(502, "WorkflowMax connection could not be completed. Check the account ID and configuration.");
  }
}

export async function workflowMaxStatus(context: TenantContext) {
  return adminDb.runTransaction(async (tx) => {
    await assertManager(tx, context);
    const snapshot = await tx.get(connectionRef(context));
    if (!snapshot.exists) return { status: "disconnected" };
    if (snapshot.get("tenantId") !== context.tenantId) throw new ApiError(403, "Invalid connection.");
    const status = z.enum(["authorizing", "exchanging", "connected", "refreshing", "needs_reconnect", "disconnected"]).parse(snapshot.get("status"));
    return { status, accountId: accountSchema.optional().parse(snapshot.get("accountId")) };
  });
}

export async function disconnectWorkflowMax(context: TenantContext) {
  const ref = connectionRef(context);
  await adminDb.runTransaction(async (tx) => {
    await assertManager(tx, context);
    tx.set(ref, { tenantId: context.tenantId, status: "disconnected", updatedAt: Date.now() });
  });
}

export async function workflowMaxClient(context: TenantContext) {
  const ref = connectionRef(context);
  const operationId = nonce();
  const current = await adminDb.runTransaction(async (tx) => {
    await assertManager(tx, context);
    const snapshot = await tx.get(ref);
    const value = snapshot.data();
    if (!snapshot.exists || value?.tenantId !== context.tenantId || value.status !== "connected") {
      throw new ApiError(409, "WorkflowMax is not connected or needs attention.");
    }
    const parsed = z.object({
      accountId: accountSchema, secretVersion: z.string().min(1), tokenExpiresAt: z.number().int().positive(),
    }).safeParse(value);
    if (!parsed.success) throw new Error("Invalid WorkflowMax connection record.");
    const refresh = parsed.data.tokenExpiresAt <= Date.now() + 60_000;
    if (refresh) tx.update(ref, { status: "refreshing", operationId, updatedAt: Date.now() });
    return { ...parsed.data, refresh };
  });
  try {
    const secret = await readWorkflowMaxSecret(context.tenantId, current.secretVersion);
    if (secret.accountId !== current.accountId) throw new Error("WorkflowMax account mismatch.");
    if (!current.refresh) return new WorkflowMaxReadClient({ accountId: secret.accountId, accessToken: secret.accessToken });
    const tokens = await refreshTokens(oauthConfig(), secret.refreshToken);
    const version = await writeWorkflowMaxSecret({ tenantId: context.tenantId, accountId: current.accountId, accessToken: tokens.access_token, refreshToken: tokens.refresh_token });
    await saveVersion(context, operationId, version, Date.now() + tokens.expires_in * 1000, "refreshing");
    return new WorkflowMaxReadClient({ accountId: current.accountId, accessToken: tokens.access_token });
  } catch (error) {
    if (current.refresh) await markNeedsReconnect(context, operationId);
    console.error("[WorkflowMax] credentials could not be loaded", error instanceof Error ? error.name : "UnknownError");
    if (error instanceof ApiError) throw error;
    throw new ApiError(502, "WorkflowMax credentials could not be used. Reconnect if the problem persists.");
  }
}
