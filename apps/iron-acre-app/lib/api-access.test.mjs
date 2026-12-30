import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { encode } from "next-auth/jwt";
import { NextRequest } from "next/server.js";
import { isTrustedAdmin, isAdminUser } from "./trusted-admin.ts";

const realRequire = createRequire(import.meta.url);
async function load(path, mocks = {}) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", compiled)((name) => {
    if (name in mocks) return mocks[name];
    return realRequire(name);
  }, module, module.exports);
  return module.exports;
}

const policy = await load("./api-access-policy.ts", { "./trusted-admin": { isTrustedAdmin, isAdminUser } });
const { middleware, config } = await load("../middleware.ts", {
  "./lib/api-access-policy": policy,
});

test("API middleware validates signed sessions and checks live administrator access", async () => {
  const oldSecret = process.env.NEXTAUTH_SECRET;
  const oldAdmins = process.env.IRON_ACRE_ADMIN_EMAILS;
  process.env.NEXTAUTH_SECRET = "test-only-secret-strong-enough-for-jwt";
  process.env.IRON_ACRE_ADMIN_EMAILS = "admin@example.test";
  try {
    assert.deepEqual(config.matcher, ["/api/:path*"]);
    async function request(path, method = "GET", email, secret = process.env.NEXTAUTH_SECRET, role = "user") {
      const headers = {};
      if (email) {
        const jwt = await encode({ token: { email, role }, secret, maxAge: 3600 });
        headers.cookie = `next-auth.session-token=${jwt}`;
      }
      return middleware(new NextRequest(`http://localhost:3000${path}`, { method, headers }));
    }

    assert.equal((await request("/api/workouts/abc")).status, 401);
    assert.equal((await request("/api/workouts/abc", "GET", "member@example.test", "wrong-secret")).status, 401);
    assert.equal((await request("/api/workouts/abc", "GET", "member@example.test")).status, 200);
    assert.equal((await request("/api/admin/members/list", "GET", "member@example.test")).status, 403);
    assert.equal((await request("/api/admin/members/list", "GET", "admin@example.test")).status, 200);
    assert.equal((await request("/api/admin/members/list", "GET", "coach@example.test", process.env.NEXTAUTH_SECRET, "admin")).status, 200);
    assert.equal((await request("/api/supplements", "GET", "member@example.test")).status, 200);
    assert.equal((await request("/api/supplements", "POST", "member@example.test")).status, 403);
    assert.equal((await request("/api/workout-blocks", "PUT", "member@example.test")).status, 403);
    assert.equal((await request("/api/referrals/payout/admin-update", "POST", "member@example.test")).status, 403);
    assert.equal((await request("/api/health", "GET", "member@example.test")).status, 403);
    assert.equal((await request("/api/auth/callback/google")).status, 200);
    assert.equal((await request("/api/auth/new-handler")).status, 401);
    assert.equal((await request("/api/gyms/list")).status, 200);
    assert.equal((await request("/api/schedule/upcoming")).status, 200);
    assert.equal((await request("/api/schedule/upcoming", "POST")).status, 401);
    assert.equal((await request("/api/billing/webhook", "POST")).status, 200);
    assert.equal((await request("/api/cron/generate-recurring-sessions", "POST")).status, 200);
    assert.equal((await request("/api/cron/new-unreviewed-job", "POST")).status, 401);
    process.env.IRON_ACRE_ADMIN_EMAILS = "";
    assert.equal((await request("/api/admin/members/list", "GET", "admin@example.test")).status, 403);
  } finally {
    if (oldSecret === undefined) delete process.env.NEXTAUTH_SECRET; else process.env.NEXTAUTH_SECRET = oldSecret;
    if (oldAdmins === undefined) delete process.env.IRON_ACRE_ADMIN_EMAILS; else process.env.IRON_ACRE_ADMIN_EMAILS = oldAdmins;
  }
});

test("catalogue and workout block mutations require an administrator at the handler", async () => {
  let actor;
  let databaseCalls = 0;
  const memberGuard = async (_req, res) => {
    if (!actor) { res.status(401).json({ error: "Authentication required" }); return false; }
    return actor;
  };
  const adminGuard = async (req, res) => {
    const email = await memberGuard(req, res);
    if (!email) return false;
    if (email !== "admin@example.test") { res.status(403).json({ error: "Forbidden" }); return false; }
    return email;
  };
  const mocks = {
    "../../../lib/firestoreClient": { __esModule: true, default: {
      collection() { databaseCalls++; throw new Error("unexpected database access"); },
    } },
    "../../../lib/require-api-user": { requireApiUser: memberGuard },
    "../../../lib/require-trusted-admin": { requireTrustedAdmin: adminGuard },
  };
  for (const [file, method] of [
    ["../pages/api/supplements/index.ts", "POST"],
    ["../pages/api/supplements/[id].ts", "DELETE"],
    ["../pages/api/workout-blocks/index.ts", "PUT"],
  ]) {
    const { default: handler } = await load(file, mocks);
    actor = undefined;
    let res = response();
    await handler({ method, query: {}, body: {} }, res);
    assert.equal(res.code, 401, file);
    actor = "member@example.test";
    res = response();
    await handler({ method, query: {}, body: {} }, res);
    assert.equal(res.code, 403, file);
  }
  assert.equal(databaseCalls, 0);
});

test("public timetable rejects oversized or invalid query ranges before reading data", async () => {
  let databaseCalls = 0;
  const { default: handler } = await load("../pages/api/schedule/upcoming.ts", {
    "../../../lib/firestoreClient": { __esModule: true, default: {
      collection() { databaseCalls++; throw new Error("unexpected database access"); },
    } },
  });
  for (const query of [
    { location: "gym", from: "invalid", to: "2026-02-01T00:00:00.000Z" },
    { location: "gym", from: "2026-01-01T00:00:00.000Z", to: "2027-01-01T00:00:00.000Z" },
    { location: "gym", from: "2026-02-01T00:00:00.000Z", to: "2026-01-01T00:00:00.000Z" },
  ]) {
    const res = response();
    await handler({ method: "GET", query }, res);
    assert.equal(res.code, 400);
  }
  assert.equal(databaseCalls, 0);
});

function response() {
  return {
    code: 200,
    setHeader() {},
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
    end() { return this; },
  };
}

test("checkout requires a session and ownership before reaching Stripe", async () => {
  let actor;
  let stripeCalls = 0;
  class Stripe {
    checkout = { sessions: { create: async () => { stripeCalls++; return { id: "session", url: "https://example.test" }; } } };
  }
  const { default: handler } = await load("../pages/api/bookings/stripe/checkout.ts", {
    "../../../../lib/require-api-user": { requireApiUser: async (_req, res) => {
      if (!actor) { res.status(401).json({ error: "Authentication required" }); return false; }
      return actor;
    } },
    "../../../../lib/firestoreClient": { __esModule: true, default: {
      collection: () => ({ doc: () => ({ get: async () => ({ exists: true, data: () => ({
        user_email: "owner@example.test", status: "pending_payment", payment_method: "stripe",
      }) }) }) }),
    } },
    stripe: { __esModule: true, default: Stripe },
  });
  const req = { method: "POST", body: { booking_id: "booking" } };
  let res = response();
  await handler(req, res);
  assert.equal(res.code, 401);
  actor = "other@example.test";
  res = response();
  await handler(req, res);
  assert.equal(res.code, 403);
  assert.equal(stripeCalls, 0);
});

test("booking creation and token redemption reject anonymous callers", async () => {
  let databaseCalls = 0;
  for (const [file, mocks] of [
    ["../pages/api/bookings/create.ts", {
      "../../../lib/firestoreClient": { __esModule: true, default: {
        collection() { databaseCalls++; throw new Error("unexpected database access"); },
      } },
      "next-auth": { getServerSession: async () => null },
      "../auth/[...nextauth]": { authOptions: {} },
      "../../../lib/rbac": { hasRole: () => true },
    }],
    ["../pages/api/book/[token].ts", {
      "../../../lib/firestoreClient": { __esModule: true, default: {
        collection() { databaseCalls++; throw new Error("unexpected database access"); },
      } },
      "next-auth": { getServerSession: async () => null },
      "../auth/[...nextauth]": { authOptions: {} },
    }],
  ]) {
    const { default: handler } = await load(file, mocks);
    const res = response();
    await handler({ method: "POST", query: { token: "token" }, body: {} }, res);
    assert.equal(res.code, 401, file);
  }
  assert.equal(databaseCalls, 0);
});

test("test push cannot target another user without administrator access", async () => {
  let session;
  let calls = 0;
  const { default: handler } = await load("../pages/api/notifications/test-send.ts", {
    "next-auth": { getServerSession: async () => session },
    "../auth/[...nextauth]": { authOptions: {} },
    "../../../lib/trusted-admin": { isTrustedAdmin, isAdminUser },
    "../../../lib/sendWebPush": { sendToUser: async () => { calls++; return { ok: true }; } },
  });
  const req = { method: "POST", body: { email: "other@example.test" } };
  let res = response();
  await handler(req, res);
  assert.equal(res.code, 401);
  session = { user: { email: "member@example.test" } };
  res = response();
  await handler(req, res);
  assert.equal(res.code, 403);
  assert.equal(calls, 0);
});
