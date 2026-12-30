import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const realRequire = createRequire(import.meta.url);
async function load(path, mocks = {}) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", output)((name) => {
    if (name in mocks) return mocks[name];
    return realRequire(name);
  }, module, module.exports);
  return module.exports;
}

function response() {
  return {
    code: 200, headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test("tenant context creates only verified identities and rejects conflicting membership records", async () => {
  let actor;
  let membership;
  const db = { runTransaction: async (fn) => fn({
    get: async () => ({ exists: !!membership, data: () => membership }),
    create: (_ref, value) => { membership = value; },
  }) };
  const { requireTenantContext } = await load("./tenant-context.ts", {
    "next-auth": { getServerSession: async () => actor ? { user: { email: actor } } : null },
    "../pages/api/auth/[...nextauth]": { authOptions: {} },
    "./firestoreClient": { __esModule: true, default: db },
    "./community-membership": { COMMUNITY_TENANT_ID: "iron-acre", memberRef: () => ({}) },
    "./trusted-admin": { isTrustedAdmin: () => false, isAdminUser: () => false },
  });
  let res = response();
  assert.equal(await requireTenantContext({}, res), false);
  assert.equal(res.code, 401);
  actor = " MEMBER@example.test ";
  res = response();
  assert.deepEqual(await requireTenantContext({}, res), { email: "member@example.test", tenantId: "iron-acre", admin: false });
  assert.deepEqual(membership, { email: "member@example.test", tenantId: "iron-acre" });
  membership = { email: "member@example.test", tenantId: "other" };
  res = response();
  assert.equal(await requireTenantContext({}, res), false);
  assert.equal(res.code, 403);
  assert.equal(membership.tenantId, "other");
});

test("private, foreign and untagged workouts are isolated in both detail routes", async () => {
  const { canReadWorkout, visibleWorkoutData } = await load("./workout-access.ts");
  let workout;
  let actor = { email: "member@example.test", tenantId: "iron-acre", admin: false };
  const childQueries = [];
  function child(name) {
    const query = {
      where(field, op, value) { childQueries.push([name, field, op, value]); return query; },
      orderBy() { return query; },
      async get() { return { docs: [], empty: true }; },
      doc() { return { collection: child }; },
    };
    return query;
  }
  const db = { collection: () => ({ doc: () => ({
    get: async () => ({ exists: true, data: () => workout, id: "workout" }),
    collection: child,
  }) }) };
  for (const [file, query] of [
    ["../pages/api/workouts/[id].ts", { id: "workout" }],
    ["../pages/api/workouts/get.ts", { workout_id: "workout" }],
  ]) {
    const { default: handler } = await load(file, {
      "../../../lib/firebaseAdmin": { adminDb: db },
      "../../../lib/tenant-context": { requireTenantContext: async () => actor },
      "../../../lib/workout-access": { canReadWorkout, visibleWorkoutData },
    });
    for (const record of [
      { tenantId: "other", visibility: "global" },
      { visibility: "global" },
      { tenantId: "iron-acre", visibility: "private", owner_email: "other@example.test" },
      { tenantId: "iron-acre", owner_email: "member@example.test" },
    ]) {
      workout = record;
      const res = response();
      const before = childQueries.length;
      await handler({ method: "GET", query }, res);
      assert.equal(res.code, 404, `${file} ${JSON.stringify(record)}`);
      assert.equal(childQueries.length, before);
    }
    for (const record of [
      { tenantId: "iron-acre", visibility: "global" },
      { tenantId: "iron-acre", visibility: "private", owner_email: "member@example.test" },
      { tenantId: "iron-acre", visibility: "private", owner_email: "other@example.test", assigned_to: ["MEMBER@example.test", "other@example.test"] },
    ]) {
      workout = record;
      const res = response();
      await handler({ method: "GET", query }, res);
      assert.equal(res.code, 200);
      assert.equal(res.headers["Cache-Control"], "no-store");
      if (record.owner_email === "other@example.test") {
        assert.equal(res.body.owner_email, null);
        assert.deepEqual(res.body.assigned_to, ["MEMBER@example.test"]);
      }
    }
    actor = { ...actor, admin: true };
    workout = { tenantId: "other", visibility: "private", owner_email: "member@example.test" };
    const res = response();
    await handler({ method: "GET", query }, res);
    assert.equal(res.code, 404);
    actor = { ...actor, admin: false };
  }
  assert.ok(childQueries.length > 0);
  assert.ok(childQueries.every(([, field, op, value]) => field === "tenantId" && op === "==" && value === "iron-acre"));
});

test("workout listings query the tenant and never return another member's private data", async () => {
  const { canReadWorkout } = await load("./workout-access.ts");
  const actor = { email: "member@example.test", tenantId: "iron-acre", admin: false };
  const records = [
    { id: "shared", tenantId: "iron-acre", visibility: "global", workout_name: "Shared" },
    { id: "mine", tenantId: "iron-acre", visibility: "private", owner_email: actor.email, assigned_to: [actor.email, "other@example.test"] },
    { id: "theirs", tenantId: "iron-acre", visibility: "private", owner_email: "other@example.test" },
    { id: "foreign", tenantId: "other", visibility: "global" },
    { id: "legacy", visibility: "global" },
  ];
  const filters = [];
  const query = {
    where(field, op, value) { filters.push([field, op, value]); return query; },
    orderBy() { return query; },
    limit() { return query; },
    async get() {
      return { docs: records.filter((r) => r.tenantId === "iron-acre").map((r) => ({ id: r.id, data: () => r })) };
    },
  };
  const { default: handler } = await load("../pages/api/workouts/list.ts", {
    "../../../lib/firestoreClient": { __esModule: true, default: { collection: () => query } },
    "../../../lib/tenant-context": { requireTenantContext: async () => actor },
    "../../../lib/workout-access": { canReadWorkout },
  });
  let res = response();
  await handler({ method: "GET", query: {} }, res);
  assert.equal(res.code, 200);
  assert.deepEqual(res.body.items.map((row) => row.workout_id), ["shared", "mine"]);
  assert.deepEqual(res.body.items[1].assigned_to, [actor.email]);
  assert.deepEqual(filters, [["tenantId", "==", "iron-acre"]]);
  res = response();
  await handler({ method: "GET", query: { assigned_to_contains: "other@example.test" } }, res);
  assert.equal(res.code, 403);
});

test("new workouts and their nested records carry the persisted tenant ID", async () => {
  const writes = [];
  function collection() {
    return { doc: () => ({ id: "generated", collection }) };
  }
  const db = {
    collection,
    batch: () => ({
      set: (_ref, data) => writes.push(data),
      commit: async () => {},
    }),
  };
  const { default: handler } = await load("../pages/api/workouts/gym-create.ts", {
    "../../../lib/firestoreClient": { __esModule: true, default: db },
    "../../../lib/require-trusted-admin": { requireTrustedAdmin: async () => "coach@example.test" },
    "../../../lib/tenant-context": { requireTenantContext: async () => ({
      email: "coach@example.test", tenantId: "iron-acre", admin: true,
    }) },
    "@google-cloud/firestore": { Timestamp: { now: () => "now" } },
  });
  const res = response();
  await handler({ method: "POST", body: {
    visibility: "private", owner_email: "member@example.test", workout_name: "Squat day",
    main: { name: "Main", order: 1, items: [{ type: "Single", order: 1, exercise_id: "squat" }] },
  } }, res);
  assert.equal(res.code, 201);
  assert.equal(writes.length, 3);
  assert.ok(writes.every((data) => data.tenantId === "iron-acre"));
});

test("staff cannot edit unverified or other-tenant workouts", async () => {
  let record;
  let writes = 0;
  const { default: handler } = await load("../pages/api/workouts/admin/update.ts", {
    "../../../../lib/firestoreClient": { __esModule: true, default: {
      collection: () => ({ doc: () => ({
        get: async () => ({ exists: true, data: () => record }),
        update: async () => { writes++; },
      }) }),
    } },
    "../../../../lib/require-trusted-admin": { requireTrustedAdmin: async () => "coach@example.test" },
    "../../../../lib/tenant-context": { requireTenantContext: async () => ({
      email: "coach@example.test", tenantId: "iron-acre", admin: true,
    }) },
  });
  for (record of [{ tenantId: "other" }, {}]) {
    const res = response();
    await handler({ method: "POST", body: {
      workout_id: "workout", visibility: "global", workout_name: "Workout",
      main: { name: "Main", order: 1, items: [{ type: "Single", order: 1, exercise_id: "squat" }] },
    } }, res);
    assert.equal(res.code, 404);
  }
  assert.equal(writes, 0);
});

test("workout assignment validates both tenant records before any write", async () => {
  let target = { tenantId: "iron-acre", email: "member@example.test" };
  let workout = { tenantId: "iron-acre", visibility: "private" };
  const writes = [];
  const targetRef = { kind: "member" };
  const workoutRef = { kind: "workout" };
  const db = {
    collection(name) {
      return { doc: () => name === "workouts" ? workoutRef : { id: "assignment", kind: "assignment" } };
    },
    runTransaction: async (fn) => fn({
      get: async (ref) => {
        const data = ref.kind === "member" ? target : workout;
        return { exists: !!data, data: () => data };
      },
      update: (ref, value) => writes.push({ ref, value }),
      create: (ref, value) => writes.push({ ref, value }),
    }),
  };
  const { default: handler } = await load("../pages/api/admin/members/workouts/assign.ts", {
    "../../../../../lib/firestoreClient": { __esModule: true, default: db },
    "../../../../../lib/community-membership": { memberRef: () => targetRef },
    "../../../../../lib/tenant-context": { requireTenantContext: async () => ({
      email: "coach@example.test", tenantId: "iron-acre", admin: true,
    }) },
    "@google-cloud/firestore": { FieldValue: { arrayUnion: (email) => ["union", email] } },
  });
  const req = { method: "POST", body: {
    user_email: "member@example.test", workout_id: "workout", recurring_day: "Monday",
    start_date: "2026-01-01", end_date: "2026-02-01",
  } };
  for (const [memberRecord, workoutRecord] of [
    [{ tenantId: "other", email: "member@example.test" }, workout],
    [target, { tenantId: "other", visibility: "global" }],
    [target, { visibility: "global" }],
  ]) {
    target = memberRecord;
    workout = workoutRecord;
    const res = response();
    await handler(req, res);
    assert.equal(res.code, 404);
    assert.equal(writes.length, 0);
  }
  target = { tenantId: "iron-acre", email: "member@example.test" };
  workout = { tenantId: "iron-acre", visibility: "private" };
  const res = response();
  await handler(req, res);
  assert.equal(res.code, 201);
  assert.deepEqual(writes[0].value.assigned_to, ["union", "member@example.test"]);
  assert.equal(writes[1].value.tenantId, "iron-acre");
  assert.equal(writes[1].value.created_by, "coach@example.test");
});

test("AI workout context queries only global workouts from the tenant and excludes ownership metadata", async () => {
  const filters = [];
  const query = {
    where(field, op, value) { filters.push([field, op, value]); return this; },
    orderBy() { return this; },
    limit() { return this; },
    async get() { return { docs: [{ id: "w", data: () => ({
      workout_name: "Public workout", owner_email: "private@example.test", assigned_to: ["private@example.test"],
    }) }] }; },
  };
  const { getRecentWorkouts } = await load("./ai/getRecentWorkouts.ts", {
    "../firestoreClient": { __esModule: true, default: { collection: () => query } },
    "../community-membership": { COMMUNITY_TENANT_ID: "iron-acre" },
  });
  const rows = await getRecentWorkouts();
  assert.ok(filters.some(([field, op, value]) => field === "tenantId" && op === "==" && value === "iron-acre"));
  assert.ok(filters.some(([field, op, value]) => field === "visibility" && op === "==" && value === "global"));
  assert.equal(rows[0].workout_name, "Public workout");
  assert.equal("owner_email" in rows[0], false);
  assert.equal("assigned_to" in rows[0], false);
});
