import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { isTrustedAdmin, isAdminUser } from "./trusted-admin.ts";
import { agentWorkoutSchema } from "./agent-workout-schema.ts";
import { completionQuerySchema, matchesSessionEmail } from "./completion-query.ts";
import { personalQuerySchema } from "./personal-query.ts";

const realRequire = createRequire(import.meta.url);
let session;
let dbAccesses = 0;
const firestore = {
  collection() { dbAccesses++; throw new Error("unexpected database access"); },
};

async function load(path, mocks = {}) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  const fakeRequire = (name) => {
    if (name in mocks) return mocks[name];
    if (name.endsWith("/tenant-context")) return { requireTenantContext: async () => ({ email: "admin@example.test", tenantId: "iron-acre", admin: true }) };
    if (name.endsWith("firestoreClient")) return { __esModule: true, default: firestore };
    if (name.endsWith("/lib/notify")) return {};
    if (name.includes("packages/workflow-engine/src/")) return {};
    return realRequire(name);
  };
  new Function("require", "module", "exports", compiled)(fakeRequire, module, module.exports);
  return module.exports;
}

const { requireTrustedAdmin } = await load("./require-trusted-admin.ts", {
  "next-auth": { getServerSession: async () => session },
  "../pages/api/auth/[...nextauth]": { authOptions: {} },
  "./trusted-admin": { isTrustedAdmin, isAdminUser },
});
const guardMock = { "../../../lib/require-trusted-admin": { requireTrustedAdmin } };

function response() {
  return {
    code: 200, headers: {},
    setHeader(key, value) { this.headers[key] = value; },
    status(code) { this.code = code; return this; },
    json(value) { this.body = value; return this; },
    send(value) { this.body = value; return this; },
    end(value) { this.body = value; return this; },
  };
}

test("Google identity must be verified, admin comes from the allowlist or persisted role, and provider tokens are dropped", async () => {
  const { authOptions } = await load("../pages/api/auth/[...nextauth].ts", {
    "next-auth": { __esModule: true, default: () => () => {} },
    "next-auth/providers/google": { __esModule: true, default: () => ({}) },
    "next-auth/providers/email": { __esModule: true, default: () => ({}) },
    "@next-auth/firebase-adapter": { FirestoreAdapter: () => ({}) },
    "firebase-admin/app": { cert: () => ({}) },
    "../../../lib/firestoreClient": { __esModule: true, default: {
      collection: () => ({ doc: (id) => ({ get: async () => ({ exists: true, data: () => ({ role: id === "coach@example.test" ? "admin" : "gym", permissions: ["admin"] }) }) }) }),
    } },
    "../../../lib/referrals/generateCode": { generateUniqueReferralCode: async () => "code" },
    "../../../lib/trusted-admin": { isTrustedAdmin, isAdminUser },
  });
  const old = process.env.IRON_ACRE_ADMIN_EMAILS;
  try {
    process.env.IRON_ACRE_ADMIN_EMAILS = "admin@example.test";
    assert.equal(await authOptions.callbacks.signIn({ account: { provider: "google" }, profile: { email_verified: false } }), false);
    assert.equal(await authOptions.callbacks.signIn({ account: { provider: "google" }, profile: { email_verified: true } }), true);
    const token = await authOptions.callbacks.jwt({ token: { email: "member@example.test", accessToken: "old-token" } });
    assert.equal(token.role, "user");
    assert.equal(token.accessToken, undefined);
    assert.deepEqual(token.permissions, ["iron-acre"]);
    const adminToken = await authOptions.callbacks.jwt({ token: { email: "admin@example.test" } });
    assert.equal(adminToken.role, "admin");
    const coach = await authOptions.callbacks.jwt({ token: { email: "Coach@example.test" } });
    assert.equal(coach.role, "admin");
    const output = await authOptions.callbacks.session({ session: { user: {} }, token: adminToken });
    assert.equal(output.accessToken, undefined);
  } finally {
    if (old === undefined) delete process.env.IRON_ACRE_ADMIN_EMAILS;
    else process.env.IRON_ACRE_ADMIN_EMAILS = old;
  }
});

test("agent endpoints deny anonymous and non-allowlisted users before accessing data", async () => {
  const old = process.env.IRON_ACRE_ADMIN_EMAILS;
  try {
    process.env.IRON_ACRE_ADMIN_EMAILS = "admin@example.test";
    for (const [file, method] of [["create", "POST"], ["update", "POST"], ["get", "GET"], ["list", "GET"], ["metrics", "GET"], ["execution-details", "GET"]]) {
      const { default: handler } = await load(`../pages/api/agents/${file}.ts`, guardMock);
      session = null;
      let res = response();
      await handler({ method, query: {}, body: {} }, res);
      assert.equal(res.code, 401, file);
      session = { user: { email: "member@example.test", role: "user" } };
      res = response();
      await handler({ method, query: {}, body: {} }, res);
      assert.equal(res.code, 403, file);
    }
    assert.equal(dbAccesses, 0);
    session = { user: { email: "admin@example.test" } };
    const { default: update } = await load("../pages/api/agents/update.ts", guardMock);
    const res = response();
    await update({ method: "POST", body: { id: "../bad", active: true }, query: {} }, res);
    assert.equal(res.code, 400);
    assert.equal(dbAccesses, 0);
  } finally {
    if (old === undefined) delete process.env.IRON_ACRE_ADMIN_EMAILS;
    else process.env.IRON_ACRE_ADMIN_EMAILS = old;
  }
});

test("workout and exercise creation denies untrusted callers", async () => {
  const old = process.env.IRON_ACRE_ADMIN_EMAILS;
  try {
    process.env.IRON_ACRE_ADMIN_EMAILS = "admin@example.test";
    session = { user: { email: "member@example.test", role: "user" } };
    for (const [file, guardPath] of [
      ["../pages/api/workouts/create.ts", "../../../lib/require-trusted-admin"],
      ["../pages/api/workouts/gym-create.ts", "../../../lib/require-trusted-admin"],
      ["../pages/api/workouts/admin/update.ts", "../../../../lib/require-trusted-admin"],
      ["../pages/api/exercises/create.ts", "../../../lib/require-trusted-admin"],
    ]) {
      const { default: handler } = await load(file, { [guardPath]: { requireTrustedAdmin } });
      const res = response();
      await handler({ method: "POST", query: {}, body: {} }, res);
      assert.equal(res.code, 403, file);
    }
    assert.equal(dbAccesses, 0);
  } finally {
    if (old === undefined) delete process.env.IRON_ACRE_ADMIN_EMAILS;
    else process.env.IRON_ACRE_ADMIN_EMAILS = old;
  }
});

test("notification emission rejects anonymous and ordinary users, even for system events", async () => {
  const { default: emit } = await load("../pages/api/notify/emit.ts", {
    "next-auth/next": { getServerSession: async () => session },
    "../auth/[...nextauth]": { authOptions: {} },
    "../../../lib/trusted-admin": { isTrustedAdmin, isAdminUser },
    "../../../lib/notifications/render": {},
    "../../../lib/notifications/store": {},
    "../../../lib/notifications/push": {},
    "../../../lib/notifications/email": {},
  });
  const oldKey = process.env.CRON_KEY;
  const oldAdmins = process.env.IRON_ACRE_ADMIN_EMAILS;
  try {
    process.env.CRON_KEY = "test-key";
    process.env.IRON_ACRE_ADMIN_EMAILS = "admin@example.test";
    const request = { method: "POST", headers: {}, body: { event: "class_booking_confirmed", email: "other@example.test" } };
    session = null;
    let res = response();
    await emit(request, res);
    assert.equal(res.code, 401);
    session = { user: { email: "member@example.test", role: "user" } };
    res = response();
    await emit(request, res);
    assert.equal(res.code, 403);
    session = null;
    res = response();
    await emit({ ...request, headers: { "x-internal-key": "wrong" } }, res);
    assert.equal(res.code, 401);
    process.env.CRON_KEY = " ";
    res = response();
    await emit({ ...request, headers: { "x-internal-key": " " } }, res);
    assert.equal(res.code, 401);
    process.env.CRON_KEY = "test-key";
    res = response();
    await emit({ ...request, headers: { "x-internal-key": "test-key" }, body: { event: "bad/event" } }, res);
    assert.equal(res.code, 400);
    assert.equal(dbAccesses, 0);
  } finally {
    if (oldKey === undefined) delete process.env.CRON_KEY; else process.env.CRON_KEY = oldKey;
    if (oldAdmins === undefined) delete process.env.IRON_ACRE_ADMIN_EMAILS; else process.env.IRON_ACRE_ADMIN_EMAILS = oldAdmins;
  }
});

test("notification emission accepts the exact configured internal key", async () => {
  const mocks = {
    "next-auth/next": { getServerSession: async () => null },
    "../auth/[...nextauth]": { authOptions: {} },
    "../../../lib/trusted-admin": { isTrustedAdmin, isAdminUser },
    "../../../lib/notifications/render": {},
    "../../../lib/notifications/store": {},
    "../../../lib/notifications/push": {},
    "../../../lib/notifications/email": {},
    "../../../lib/firestoreClient": { __esModule: true, default: {
      collection: (name) => name === "users"
        ? { doc: () => ({ get: async () => ({ exists: false }) }) }
        : { where() { return this; }, get: async () => ({ docs: [] }) },
    } },
  };
  const oldKey = process.env.CRON_KEY;
  try {
    process.env.CRON_KEY = " key-with-spaces ";
    const { default: emit } = await load("../pages/api/notify/emit.ts", mocks);
    const res = response();
    await emit({ method: "POST", headers: { "x-internal-key": process.env.CRON_KEY }, body: { event: "event", email: "member@example.test" } }, res);
    assert.equal(res.code, 200);
    assert.deepEqual(res.body, { emitted: 0 });
  } finally {
    if (oldKey === undefined) delete process.env.CRON_KEY; else process.env.CRON_KEY = oldKey;
  }
});

test("model output must match the workout schema before publication", () => {
  const workout = {
    title: "Strength", overview: "A workout",
    warmup: [{ exercise: "Squat", instructions: "Warm up" }],
    strength: [{ exercise: "Squat", sets: "3", reps: "5", instructions: "Controlled" }],
    conditioning: [], core: [], cooldown: [], coach_notes: [],
  };
  assert.equal(agentWorkoutSchema.safeParse(workout).success, true);
  assert.equal(agentWorkoutSchema.safeParse({ ...workout, strength: [{ exercise: "Squat" }] }).success, false);
  assert.equal(agentWorkoutSchema.safeParse({ ...workout, role: "admin" }).success, false);
});

test("only a valid draft can be approved, and repeat approval cannot publish twice", async () => {
  const workout = {
    title: "Strength", overview: "A workout",
    warmup: [], strength: [], conditioning: [], core: [], cooldown: [], coach_notes: [],
  };
  let draft = {
    status: "draft", approved: false, workout, classType: "Gym",
    classSize: 12, duration: 30, format: "", focus: "", agentName: "Coach",
  };
  const published = [];
  const db = {
    collection(name) { return { doc(id) { return { collection: name, id: id || "published-1" }; } }; },
    async runTransaction(fn) {
      await fn({
        async get() { return { exists: true, data: () => draft }; },
        create(ref, value) { published.push([ref, value]); },
        update(ref, value) { draft = { ...draft, ...value }; },
      });
    },
  };
  const { default: approve } = await load("../pages/api/ai/approve-workout.ts", {
    ...guardMock,
    "../../../lib/firestoreClient": { __esModule: true, default: db },
    "../../../lib/agent-workout-schema": { agentWorkoutSchema },
  });
  const old = process.env.IRON_ACRE_ADMIN_EMAILS;
  try {
    process.env.IRON_ACRE_ADMIN_EMAILS = "admin@example.test";
    session = { user: { email: "admin@example.test" } };
    let res = response();
    await approve({ method: "POST", body: { draftId: "draft-1" } }, res);
    assert.equal(res.code, 200);
    res = response();
    await approve({ method: "POST", body: { draftId: "draft-1" } }, res);
    assert.equal(res.code, 409);
    assert.equal(published.length, 1);
    draft = { ...draft, status: "draft", approved: false, workout: { ...workout, strength: [{}] } };
    res = response();
    await approve({ method: "POST", body: { draftId: "draft-1" } }, res);
    assert.equal(res.code, 400);
    assert.equal(published.length, 1);
  } finally {
    if (old === undefined) delete process.env.IRON_ACRE_ADMIN_EMAILS;
    else process.env.IRON_ACRE_ADMIN_EMAILS = old;
  }
});

test("cron endpoints fail closed when no key is configured", async () => {
  const old = process.env.CRON_KEY;
  delete process.env.CRON_KEY;
  try {
    const files = [
      "../pages/api/admin/notifications/daily-habits-nudge.ts",
      "../pages/api/admin/notifications/friday-checkin-reminder.ts",
      "../pages/api/admin/notifications/monday_kickoff.ts",
      "../pages/api/admin/notifications/prune-expired.ts",
      "../pages/api/admin/notifications/weekly.ts",
      "../pages/api/admin/subscriptions/enforce.ts",
      "../pages/api/workflows/process.ts",
      "../pages/api/notifications/cron/prune-expired.ts",
      "../pages/api/notify/cron/monday-kickoff.ts",
    ];
    for (const file of files) {
      const { default: handler } = await load(file);
      const res = response();
      await handler({ method: file.endsWith("monday-kickoff.ts") ? "GET" : "POST", headers: {}, query: {}, body: {} }, res);
      assert.ok(res.code === 401 || res.code === 403, file);
    }
    assert.equal(dbAccesses, 0);
  } finally {
    if (old === undefined) delete process.env.CRON_KEY;
    else process.env.CRON_KEY = old;
  }
});

test("nutrition log paths and amounts are validated before database access", async () => {
  const { default: handler } = await load("../pages/api/nutrition/logs.ts", {
    "next-auth": { getServerSession: async () => session },
    "../auth/[...nextauth]": { authOptions: {} },
  });
  session = null;
  let res = response();
  await handler({ method: "GET", query: {} }, res);
  assert.equal(res.code, 401);
  session = { user: { email: "member@example.test" } };
  for (const request of [
    { method: "GET", query: { date: "x/y" } },
    { method: "GET", query: { date: "2025-02-30" } },
    { method: "DELETE", query: { date: "2025-01-01", id: "../other" } },
    { method: "POST", body: { date: "x/y", food: {} } },
    { method: "POST", body: { food: {}, calories: -1 } },
    { method: "POST", body: { food: { description: "x".repeat(17_000) } } },
  ]) {
    res = response();
    await handler(request, res);
    assert.equal(res.code, 400, JSON.stringify(request).slice(0, 100));
    assert.equal(res.headers["Cache-Control"], "no-store");
  }
  assert.equal(dbAccesses, 0);
});

test("nutrition entries keep the signed-in user's date and food details", async () => {
  let saved;
  const paths = [];
  const { default: handler } = await load("../pages/api/nutrition/logs.ts", {
    "next-auth": { getServerSession: async () => session },
    "../auth/[...nextauth]": { authOptions: {} },
    "../../../lib/firestoreClient": { __esModule: true, default: {
      collection: (name) => {
        paths.push(name);
        return { doc: (email) => {
          paths.push(email);
          return { collection: (date) => {
            paths.push(date);
            return { add: async (value) => { saved = value; return { id: "entry" }; } };
          } };
        } };
      },
    } },
  });
  session = { user: { email: "member@example.test" } };
  const res = response();
  await handler({ method: "POST", body: { date: "2026-07-01", meal: "Lunch",
    food: { id: "food", name: "Apple" }, calories: 52, protein: 0.3, carbs: 14, fat: 0.2 } }, res);
  assert.equal(res.code, 201);
  assert.deepEqual(paths, ["nutrition_logs", "member@example.test", "2026-07-01"]);
  assert.equal(saved.food.name, "Apple");
  assert.equal(saved.grams, null);
});

test("personal data queries bind requests to the signed-in user", async () => {
  const mocks = {
    "next-auth": { getServerSession: async () => session },
    "next-auth/next": { getServerSession: async () => session },
    "../auth/[...nextauth]": { authOptions: {} },
    "../../../lib/completion-query": { completionQuerySchema, matchesSessionEmail },
    "../../../lib/personal-query": { personalQuerySchema },
  };
  for (const path of ["../pages/api/completions/index.ts", "../pages/api/benchmarks/latest.ts"]) {
    const { default: handler } = await load(path, mocks);
    session = null;
    let res = response();
    await handler({ method: "GET", query: {} }, res);
    assert.equal(res.code, 401, path);
    session = { user: { email: "member@example.test" } };
    res = response();
    await handler({ method: "GET", query: { email: "other@example.test" } }, res);
    assert.equal(res.code, 403, path);
    res = response();
    await handler({ method: "GET", query: { limit: "999999" } }, res);
    assert.equal(res.code, 400, path);
  }
  assert.equal(dbAccesses, 0);
});

test("completion cursor cannot reference another member's data", async () => {
  const conditions = [];
  const q = {
    where(field, op, value) { conditions.push([field, op, value]); return this; },
    orderBy() { return this; },
    limit() { return this; },
    startAfter() { throw new Error("foreign cursor accepted"); },
  };
  const db = { collection: () => ({
    where: (...args) => q.where(...args),
    doc: () => ({ get: async () => ({ exists: true, data: () => ({ user_email: "other@example.test" }) }) }),
  }) };
  for (const route of ["index", "range"]) {
    const { default: handler } = await load(`../pages/api/completions/${route}.ts`, {
      "next-auth/next": { getServerSession: async () => session },
      "../auth/[...nextauth]": { authOptions: {} },
      "../../../lib/completion-query": { completionQuerySchema, matchesSessionEmail },
      "../../../lib/firestoreClient": { __esModule: true, default: db },
    });
    session = { user: { email: "member@example.test" } };
    const res = response();
    await handler({ method: "GET", query: { cursor: "other-entry" } }, res);
    assert.equal(res.code, 400);
  }
  assert.ok(conditions.every((entry) => entry[2] === "member@example.test"));
});

test("notification triggers require an administrator and reject invalid scenarios", async () => {
  let sent;
  const { default: handler } = await load("../pages/api/notify/trigger.ts", {
    "../../../lib/require-trusted-admin": { requireTrustedAdmin },
    "../../../lib/messenger": { sendScenario: async (value) => { sent = value; return { ok: true }; } },
  });
  const old = process.env.IRON_ACRE_ADMIN_EMAILS;
  try {
    process.env.IRON_ACRE_ADMIN_EMAILS = "admin@example.test";
    session = { user: { email: "member@example.test" } };
    let res = response();
    await handler({ method: "POST", body: { key: "welcome" } }, res);
    assert.equal(res.code, 403);
    session = { user: { email: "admin@example.test" } };
    res = response();
    await handler({ method: "POST", body: { key: "../bad" } }, res);
    assert.equal(res.code, 400);
    res = response();
    await handler({ method: "POST", body: { key: "welcome" } }, res);
    assert.equal(res.code, 200);
    assert.equal(sent.email, "admin@example.test");
  } finally {
    if (old === undefined) delete process.env.IRON_ACRE_ADMIN_EMAILS; else process.env.IRON_ACRE_ADMIN_EMAILS = old;
  }
});

test("booking checkout uses the configured origin instead of forwarded headers", async () => {
  let checkoutRequest;
  const booking = { status: "pending_payment", payment_method: "stripe", amount_gbp: 9, user_email: "member@example.test" };
  const { default: handler } = await load("../pages/api/bookings/stripe/checkout.ts", {
    "../../../../lib/require-api-user": { requireApiUser: async () => "member@example.test" },
    "../../../../lib/firestoreClient": { __esModule: true, default: {
      collection: () => ({ doc: () => ({ get: async () => ({ exists: true, data: () => booking }), set: async () => {} }) }),
    } },
    "@google-cloud/firestore": { Timestamp: { now: () => "now" } },
    stripe: { __esModule: true, default: class {
      checkout = { sessions: { create: async (value) => { checkoutRequest = value; return { id: "cs_test", url: "https://stripe.test" }; } } };
    } },
  });
  const old = process.env.NEXTAUTH_URL;
  try {
    process.env.NEXTAUTH_URL = "https://app.example.test";
    let res = response();
    await handler({ method: "POST", body: { booking_id: "../bad" } }, res);
    assert.equal(res.code, 400);
    res = response();
    await handler({ method: "POST", headers: { "x-forwarded-host": "evil.test" }, body: { booking_id: "booking" } }, res);
    assert.equal(res.code, 200);
    assert.equal(checkoutRequest.success_url, "https://app.example.test/book/success?booking_id=booking");
    booking.amount_gbp = 0;
    res = response();
    await handler({ method: "POST", body: { booking_id: "booking" } }, res);
    assert.equal(res.code, 400);
  } finally {
    if (old === undefined) delete process.env.NEXTAUTH_URL; else process.env.NEXTAUTH_URL = old;
  }
});
