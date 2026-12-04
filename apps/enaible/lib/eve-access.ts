import { decode } from "next-auth/jwt";
import { NextRequest } from "next/server.js";
import { randomUUID } from "crypto";
import { z } from "zod";
import { adminDb, ApiError } from "./server-auth";
import { ENAIBLE_TENANTS_COLLECTION, isActiveTenant } from "./collections";
import { verifyTenantCookie } from "./tenant-cookie";

const sessionIdSchema = z.string().uuid();

export type EveCaller = { tenantId: string; uid: string };

async function decodeSession(request: NextRequest, cookieName: string, secret: string) {
  const cookies = request.cookies.getAll();
  const direct = cookies.filter((cookie) => cookie.name === cookieName);
  const chunks = cookies.filter((cookie) => cookie.name.startsWith(`${cookieName}.`));
  if (direct.length > 1 || (direct.length && chunks.length)) return null;
  let value = direct[0]?.value;
  if (!value && chunks.length) {
    const indexed = chunks.map((cookie) => ({ index: cookie.name.slice(cookieName.length + 1), value: cookie.value }));
    if (indexed.some((chunk) => !/^(0|[1-9]\d*)$/.test(chunk.index))) return null;
    indexed.sort((a, b) => Number(a.index) - Number(b.index));
    if (indexed.some((chunk, index) => Number(chunk.index) !== index)) return null;
    value = indexed.map((chunk) => chunk.value).join("");
  }
  if (!value) return null;
  try { return await decode({ token: value, secret }); } catch { return null; }
}

export async function requireEveCaller(request: Request): Promise<EveCaller> {
  if (process.env.ENAIBLE_EVE_TENANT_DEMO !== "true") throw new ApiError(503, "Tenant Eve sessions are disabled.");
  const sessionSecret = process.env.ENAIBLE_NEXTAUTH_SECRET || process.env.NEXTAUTH_SECRET;
  const tenantSecret = process.env.ENAIBLE_SESSION_SECRET;
  if (!sessionSecret || !tenantSecret || tenantSecret.length < 32) throw new ApiError(503, "Eve authentication is not configured.");
  if (request.method !== "GET") {
    const origin = process.env.ENAIBLE_URL;
    if (!origin || request.headers.get("origin") !== origin) throw new ApiError(403, "Invalid request origin.");
  }
  const nextRequest = new NextRequest(request.url, { headers: { cookie: request.headers.get("cookie") || "" } });
  const cookieName = `${process.env.NODE_ENV === "production" ? "__Secure-" : ""}enaible.session-token`;
  const token = await decodeSession(nextRequest, cookieName, sessionSecret);
  if (typeof token?.sub !== "string" || !token.sub) throw new ApiError(401, "Authentication required.");
  const tenantCookie = nextRequest.cookies.get("enaible_active_tenant")?.value;
  const tenantId = tenantCookie && verifyTenantCookie(tenantCookie, token.sub, tenantSecret);
  if (!tenantId || !/^[A-Za-z0-9_-]{1,128}$/.test(tenantId)) throw new ApiError(403, "Select an organisation.");
  const tenant = adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(tenantId);
  const [tenantDoc, member] = await Promise.all([tenant.get(), tenant.collection("members").doc(token.sub).get()]);
  if (!tenantDoc.exists || tenantDoc.get("tenantId") !== tenantId || !isActiveTenant(tenantDoc.get("status")) ||
      !member.exists || member.get("tenantId") !== tenantId || member.get("userId") !== token.sub ||
      !["owner", "administrator"].includes(member.get("role"))) throw new ApiError(403, "Organisation access is not available.");
  return { tenantId, uid: token.sub };
}

function sessions(caller: EveCaller) {
  return adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(caller.tenantId).collection("enaible_eve_sessions");
}

async function reserve(caller: EveCaller, kind: "sessions" | "turns", id?: string) {
  const tenant = adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(caller.tenantId);
  const ref = sessions(caller).doc(id || randomUUID());
  const day = new Date().toISOString().slice(0, 10);
  const quota = tenant.collection("enaible_eve_settings").doc(`demo-quota-${day}`);
  await adminDb.runTransaction(async (tx) => {
    const [tenantDoc, member, usage, current] = await Promise.all([
      tx.get(tenant), tx.get(tenant.collection("members").doc(caller.uid)), tx.get(quota),
      kind === "turns" ? tx.get(ref) : Promise.resolve(null),
    ]);
    if (!tenantDoc.exists || tenantDoc.get("tenantId") !== caller.tenantId || !isActiveTenant(tenantDoc.get("status")) ||
        !member.exists || member.get("tenantId") !== caller.tenantId || member.get("userId") !== caller.uid ||
        !["owner", "administrator"].includes(member.get("role"))) throw new ApiError(403, "Organisation access is no longer available.");
    if (kind === "turns" && (!current?.exists || current.get("tenantId") !== caller.tenantId ||
        current.get("ownerId") !== caller.uid || current.get("purpose") !== "synthetic-demo")) throw new ApiError(404, "Session not found.");
    const counts = usage.exists ? { sessions: usage.get("sessions"), turns: usage.get("turns") } : { sessions: 0, turns: 0 };
    if ((usage.exists && (usage.get("tenantId") !== caller.tenantId || usage.get("purpose") !== "synthetic-demo")) ||
        !Number.isInteger(counts.sessions) || counts.sessions < 0 || !Number.isInteger(counts.turns) || counts.turns < 0) throw new Error("Invalid Eve quota record.");
    if (counts[kind] >= 20) throw new ApiError(429, "Daily synthetic Eve limit reached.");
    tx.set(quota, { tenantId: caller.tenantId, purpose: "synthetic-demo", ...counts, [kind]: counts[kind] + 1 });
    if (kind === "sessions") tx.create(ref, { tenantId: caller.tenantId, ownerId: caller.uid, createdAt: new Date().toISOString(), purpose: "synthetic-demo" });
  });
  return ref.id;
}

export async function createEveSessionRecord(caller: EveCaller) {
  return reserve(caller, "sessions");
}

export async function reserveEveTurn(caller: EveCaller, id: string) {
  if (!sessionIdSchema.safeParse(id).success) throw new ApiError(400, "Invalid session ID.");
  await reserve(caller, "turns", id);
}

export async function requireEveSession(caller: EveCaller, id: string) {
  if (!sessionIdSchema.safeParse(id).success) throw new ApiError(400, "Invalid session ID.");
  const snapshot = await sessions(caller).doc(id).get();
  if (!snapshot.exists || snapshot.get("tenantId") !== caller.tenantId || snapshot.get("ownerId") !== caller.uid ||
      snapshot.get("purpose") !== "synthetic-demo") throw new ApiError(404, "Session not found.");
}

export async function reserveEveCodeExecution(caller: EveCaller) {
  const tenant = adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(caller.tenantId);
  const day = new Date().toISOString().slice(0, 10);
  const quota = tenant.collection("enaible_eve_settings").doc(`code-demo-quota-${day}`);
  await adminDb.runTransaction(async (tx) => {
    const [organization, member, usage] = await Promise.all([
      tx.get(tenant), tx.get(tenant.collection("members").doc(caller.uid)), tx.get(quota),
    ]);
    if (!organization.exists || organization.get("tenantId") !== caller.tenantId || !isActiveTenant(organization.get("status")) ||
        !member.exists || member.get("tenantId") !== caller.tenantId || member.get("userId") !== caller.uid ||
        !["owner", "administrator"].includes(member.get("role"))) throw new ApiError(403, "Organisation access is no longer available.");
    const count = usage.exists ? usage.get("count") : 0;
    if ((usage.exists && (usage.get("tenantId") !== caller.tenantId || usage.get("purpose") !== "synthetic-code")) ||
        !Number.isInteger(count) || count < 0) throw new Error("Invalid Code Mode quota record.");
    if (count >= 10) throw new ApiError(429, "Daily synthetic Code Mode limit reached.");
    tx.set(quota, { tenantId: caller.tenantId, purpose: "synthetic-code", count: count + 1 });
  });
}
