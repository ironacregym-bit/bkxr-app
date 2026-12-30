import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { profileUpdateFields, profileUpdateSchema } from "./profile-update.ts";
import { isTrustedAdmin, isAdminUser } from "./trusted-admin.ts";
import { londonDay } from "./reward-score.ts";

const realRequire = createRequire(import.meta.url);
const paths = {
  profile: "../pages/api/profile.ts",
  update: "../pages/api/profile/update.ts",
  upsert: "../pages/api/users/upsert.ts",
  history: "../pages/api/completions/history.ts",
  session: "../pages/api/session.ts",
};
const compiled = Object.fromEntries(await Promise.all(
  Object.entries(paths).map(async ([name, path]) => {
    const source = await readFile(new URL(path, import.meta.url), "utf8");
    return [name, ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText];
  })
));

function setup(name, session) {
  const documents = new Map([["member@example.test", { email: "member@example.test", role: "user" }]]);
  const filters = [];
  const completions = new Map();
  const firestore = {
    collection(collection) {
      if (collection === "users") {
        return { doc(id) { return {
          async get() { return { exists: documents.has(id), data: () => documents.get(id) }; },
          async set(value, options) { documents.set(id, options?.merge ? { ...documents.get(id), ...value } : value); },
          async update(value) { documents.set(id, { ...documents.get(id), ...value }); },
        }; } };
      }
      assert.equal(collection, "workoutCompletions");
      const query = {
        doc(id) { return { async set(value) { completions.set(id, value); } }; },
        where(field, operator, value) { filters.push([field, operator, value]); return query; },
        orderBy() { return query; },
        limit() { return query; },
        async get() { return { docs: [] }; },
      };
      return query;
    },
  };
  const module = { exports: {} };
  const fakeRequire = (dependency) => {
    if (dependency === "next-auth") return { getServerSession: async () => session };
    if (dependency.includes("auth/[...nextauth]")) return { authOptions: {} };
    if (dependency.endsWith("lib/firestoreClient")) return { __esModule: true, default: firestore };
    if (dependency.endsWith("lib/profile-update")) return { profileUpdateFields, profileUpdateSchema };
    if (dependency.endsWith("lib/trusted-admin")) return { isTrustedAdmin, isAdminUser };
    if (dependency.endsWith("lib/community-membership")) return { COMMUNITY_TENANT_ID: "iron-acre" };
    if (dependency.endsWith("lib/reward-score")) return { londonDay };
    return realRequire(dependency);
  };
  new Function("require", "module", "exports", compiled[name])(fakeRequire, module, module.exports);
  async function send({ method = "GET", body, query = {} } = {}) {
    const res = {
      code: 200, headers: {},
      setHeader(key, value) { this.headers[key] = value; },
      status(code) { this.code = code; return this; },
      json(value) { this.body = value; return this; },
    };
    await module.exports.default({ method, body, query }, res);
    return res;
  }
  return { send, documents, filters, completions };
}

const member = { user: { email: "Member@example.test" } };

test("administrator access requires the server allowlist", () => {
  const previous = process.env.IRON_ACRE_ADMIN_EMAILS;
  try {
    delete process.env.IRON_ACRE_ADMIN_EMAILS;
    assert.equal(isTrustedAdmin("admin@example.test"), false);
    process.env.IRON_ACRE_ADMIN_EMAILS = " ADMIN@example.test, second@example.test ";
    assert.equal(isTrustedAdmin("admin@example.test"), true);
    assert.equal(isTrustedAdmin("notadmin@example.test"), false);
  } finally {
    if (previous === undefined) delete process.env.IRON_ACRE_ADMIN_EMAILS;
    else process.env.IRON_ACRE_ADMIN_EMAILS = previous;
  }
});

test("profile routes require a session and reject cross-user and privileged updates", async () => {
  assert.equal((await setup("profile", null).send()).code, 401);
  assert.equal((await setup("update", null).send({ method: "POST", body: { name: "Test" } })).code, 401);
  const api = setup("profile", member);
  assert.equal((await api.send({ query: { email: "other@example.test" } })).code, 403);
  assert.equal((await api.send({ method: "PATCH", body: { role: "admin" } })).code, 400);
  assert.equal((await api.send({ method: "PATCH", body: { gym_id: "another" } })).code, 400);
  assert.equal((await setup("update", member).send({ method: "POST", body: { userId: "other@example.test", role: "admin" } })).code, 400);
  assert.equal(api.documents.get("member@example.test").role, "user");
});

test("profile updates use the session identity and preserve calorie alias behavior", async () => {
  const api = setup("profile", member);
  const result = await api.send({ method: "PATCH", body: { name: " Member ", calorie_target: 2100 } });
  assert.equal(result.code, 200);
  assert.equal(result.body.name, "Member");
  assert.equal(result.body.caloric_target, 2100);
  assert.equal(api.documents.get("member@example.test").role, "user");
  assert.equal((await setup("update", member).send({ method: "POST", body: { caloric_target: 1800 } })).code, 200);
});

test("upsert cannot change another member or inject privileged fields", async () => {
  const api = setup("upsert", member);
  assert.equal((await setup("upsert", null).send({ method: "POST" })).code, 401);
  assert.equal((await api.send({ method: "POST", body: { email: "other@example.test", name: "Other" } })).code, 403);
  assert.equal((await api.send({ method: "POST", body: { email: "member@example.test", role: "admin" } })).code, 400);
  assert.equal((await api.send({ method: "POST", body: { email: "member@example.test", name: "Member" } })).code, 200);
  assert.equal(api.documents.get("member@example.test").role, "user");
  assert.equal(api.documents.has("other@example.test"), false);
});

test("completion history is private and uses the authenticated identity", async () => {
  assert.equal((await setup("history", null).send()).code, 401);
  const api = setup("history", member);
  assert.equal((await api.send({ query: { email: "other@example.test" } })).code, 403);
  assert.equal((await api.send({ query: { limit: "not-a-number" } })).code, 400);
  const response = await api.send({ query: { email: "member@example.test", range: "all" } });
  assert.equal(response.code, 200);
  assert.equal(response.headers["Cache-Control"], "no-store");
  assert.deepEqual(api.filters[0], ["user_email", "==", "member@example.test"]);
});

test("legacy workout logging requires the owner and validates the completion", async () => {
  const body = { email: "member@example.test", workoutId: "workout-1", duration: 30 };
  assert.equal((await setup("session", null).send({ method: "POST", body })).code, 401);
  const api = setup("session", member);
  assert.equal((await api.send({ method: "POST", body: { ...body, email: "other@example.test" } })).code, 403);
  assert.equal((await api.send({ method: "POST", body: { ...body, workoutId: "../other" } })).code, 400);
  assert.equal((await api.send({ method: "POST", body: { ...body, duration: -1 } })).code, 400);
  assert.equal(api.completions.size, 0);
  assert.equal((await api.send({ method: "POST", body })).code, 200);
  assert.equal(api.completions.get(`member@example.test_workout-1_${londonDay(new Date())}`).user_email, "member@example.test");
});
