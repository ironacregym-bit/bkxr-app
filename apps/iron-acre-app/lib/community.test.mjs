import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { calculateRewards, londonDay } from "./reward-score.ts";
import { isTrustedAdmin, isAdminUser } from "./trusted-admin.ts";
import { selectStrengthPoints } from "./progress-range.ts";

const realRequire = createRequire(import.meta.url);
const hash = (email) => createHash("sha256").update(email.trim().toLowerCase()).digest("hex");

function harness() {
  const docs = new Map();
  let actor = null;
  let sequence = 0;
  const ref = (path) => ({
    path, id: path.split("/").at(-1),
    collection: (name) => collection(`${path}/${name}`),
    async get() { return snapshot(path); },
    async set(value, options) { docs.set(path, options?.merge ? { ...docs.get(path), ...value } : value); },
  });
  const snapshot = (path) => ({ id: path.split("/").at(-1), exists: docs.has(path), data: () => docs.get(path) });
  function collection(path) {
    let filters = [];
    let order = null;
    let max = Infinity;
    return {
      doc(id = `auto-${++sequence}`) { return ref(`${path}/${id}`); },
      where(key, op, value) { assert.equal(op, "=="); filters.push([key, value]); return this; },
      orderBy(key, direction) { order = [key, direction]; return this; },
      limit(value) { max = value; return this; },
      async get() {
        let rows = [...docs.keys()].filter((key) => key.startsWith(`${path}/`) && !key.slice(path.length + 1).includes("/"))
          .map(snapshot).filter((row) => filters.every(([key, value]) => row.data()[key] === value));
        if (order) rows.sort((a, b) => String(b.data()[order[0]]).localeCompare(String(a.data()[order[0]])));
        return { docs: rows.slice(0, max) };
      },
    };
  }
  const db = {
    collection,
    async runTransaction(fn) {
      const writes = [];
      const tx = {
        get: (r) => r.get(),
        set: (r, value, options) => writes.push(() => docs.set(r.path, options?.merge ? { ...docs.get(r.path), ...value } : value)),
        update: (r, value) => writes.push(() => docs.set(r.path, { ...docs.get(r.path), ...value })),
        delete: (r) => writes.push(() => docs.delete(r.path)),
      };
      const result = await fn(tx);
      writes.forEach((write) => write());
      return result;
    },
  };
  const membership = { COMMUNITY_TENANT_ID: "iron-acre", memberId: hash, memberRef: (email) => db.collection("community_memberships").doc(hash(email)) };
  async function load(path) {
    const source = await readFile(new URL(path, import.meta.url), "utf8");
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const module = { exports: {} };
    const fakeRequire = (name) => {
      if (name === "next-auth/next") return { getServerSession: async () => actor ? { user: { email: actor } } : null };
      if (name.includes("auth/[...nextauth]")) return { authOptions: {} };
      if (name.endsWith("/lib/firestoreClient")) return { __esModule: true, default: db };
      if (name.endsWith("/lib/community-membership")) return membership;
      if (name.endsWith("/lib/reward-score")) return { calculateRewards, londonDay };
      if (name.endsWith("/lib/trusted-admin")) return { isTrustedAdmin, isAdminUser };
      if (name.endsWith("/lib/notifications/push")) return { sendPushIfOptedIn: async () => ({ sent: 0 }) };
      if (name.endsWith("/lib/require-trusted-admin")) return { requireTrustedAdmin: async (_req, res) => {
        if (!actor) { res.status(401).json({ error: "Unauthorized" }); return false; }
        if (!isTrustedAdmin(actor)) { res.status(403).json({ error: "Forbidden" }); return false; }
        return actor;
      } };
      return realRequire(name);
    };
    new Function("require", "module", "exports", code)(fakeRequire, module, module.exports);
    return module.exports.default;
  }
  async function send(handler, method, body, query = {}, headers = { "content-type": "application/json" }) {
    const res = {
      code: 200, setHeader() {},
      status(code) { this.code = code; return this; },
      json(value) { this.body = value; return this; },
    };
    await handler({ method, body, query, headers }, res);
    return res;
  }
  return { docs, db, load, send, signIn: (email) => { actor = email; } };
}

test("reward days deduplicate workouts, respect UK midnight, and ignore future dates", () => {
  const score = calculateRewards([
    new Date("2026-03-28T12:00:00Z"),
    new Date("2026-03-29T00:30:00Z"),
    new Date("2026-03-29T23:30:00Z"),
    new Date("2026-03-30T12:00:00Z"),
    new Date("2026-04-02T12:00:00Z"),
  ], new Date("2026-03-30T12:00:00Z"));
  assert.equal(score.points, 3);
  assert.equal(score.monthlyPoints, 3);
  assert.equal(score.streak, 3);
  assert.equal(score.bestStreak, 3);
  assert.equal(londonDay(new Date("2026-03-29T23:30:00Z")), "2026-03-30");
  assert.equal(calculateRewards([new Date("2026-01-01T12:00:00Z")], new Date("2026-01-03T12:00:00Z")).streak, 0);
  assert.deepEqual(calculateRewards([new Date("2025-12-31T12:00:00Z")], new Date("2026-01-01T12:00:00Z")).monthlyHistory.slice(-2),
    [{ month: "2025-12", points: 1 }, { month: "2026-01", points: 0 }]);
});

test("movement graphs keep chronological results within the selected dates", () => {
  const points = [
    { date: "2026-03-04", value: 95 },
    { date: "2026-01-01", value: 80 },
    { date: "2026-02-01", value: 100 },
  ];
  assert.deepEqual(selectStrengthPoints(points, "2026-02-01", "2026-03-04"), [
    { date: "2026-02-01", value: 100 },
    { date: "2026-03-04", value: 95 },
  ]);
  assert.deepEqual(selectStrengthPoints(points, "2025-01-01", "2025-02-01"), []);
});

test("membership is requested by the member and decided only by a trusted administrator", async () => {
  const old = process.env.IRON_ACRE_ADMIN_EMAILS;
  process.env.IRON_ACRE_ADMIN_EMAILS = "coach@example.test";
  try {
    const h = harness();
    const membership = await h.load("../pages/api/community/membership.ts");
    const admin = await h.load("../pages/api/admin/community-memberships.ts");
    assert.equal((await h.send(membership, "POST", {})).code, 401);
    h.signIn("member@example.test");
    assert.equal((await h.send(membership, "POST", {}, {}, { "content-type": "application/x-www-form-urlencoded" })).code, 415);
    assert.equal((await h.send(membership, "POST", { status: "approved" })).code, 400);
    assert.equal((await h.send(membership, "POST", {})).body.status, "pending");
    assert.equal((await h.send(admin, "POST", { memberId: hash("member@example.test"), status: "approved" })).code, 403);
    h.signIn("coach@example.test");
    assert.equal((await h.send(admin, "POST", { memberId: hash("member@example.test"), status: "approved" })).code, 200);
    h.signIn("member@example.test");
    assert.equal((await h.send(membership, "POST", {})).body.status, "approved");
    assert.equal(h.docs.get(`community_memberships/${hash("member@example.test")}`).reviewedBy, "coach@example.test");
  } finally {
    if (old === undefined) delete process.env.IRON_ACRE_ADMIN_EMAILS; else process.env.IRON_ACRE_ADMIN_EMAILS = old;
  }
});

test("onboarding does not grant membership or assign a gym", async () => {
  const h = harness();
  const save = await h.load("../pages/api/onboarding/save.ts");
  h.signIn("member@example.test");
  const response = await h.send(save, "POST", {
    email: "member@example.test", gym_id: "g1", user_type: "gym",
    membership_status: "gym_member", onboarding_complete: true, program_id: "p1",
    parq_status: "completed",
  });
  assert.equal(response.code, 200);
  const user = h.docs.get("users/member@example.test");
  assert.equal(user.requested_gym_id, "g1");
  assert.equal(user.gym_id, undefined);
  assert.equal(user.membership_status, undefined);
  assert.equal(user.parq_status, undefined);
  assert.equal(response.body.program_assignment, null);
});

test("chat is available without approval and isolates conversations", async () => {
  const old = process.env.IRON_ACRE_ADMIN_EMAILS;
  process.env.IRON_ACRE_ADMIN_EMAILS = "coach@example.test";
  try {
    const h = harness();
    const chat = await h.load("../pages/api/community/chat.ts");
    const inbox = await h.load("../pages/api/admin/community-chat.ts");
    const id = hash("member@example.test");
    assert.equal((await h.send(chat, "GET")).code, 401);
    h.signIn("other@example.test");
    assert.equal((await h.send(chat, "GET", undefined, { memberId: id })).code, 403);
    assert.equal((await h.send(chat, "POST", { memberId: id, text: "hello" })).code, 403);
    h.signIn("member@example.test");
    assert.deepEqual((await h.send(chat, "GET")).body.messages, []);
    assert.equal((await h.send(chat, "POST", { text: "hello coach" })).code, 201);
    assert.equal(h.docs.get(`community_memberships/${id}`).tenantId, "iron-acre");
    assert.equal(h.docs.get(`community_memberships/${id}`).status, undefined);
    assert.equal([...h.docs.keys()].filter((path) => path.startsWith("user_notifications/coach@example.test/items/")).length, 1);
    const newMemberId = hash("new@example.test");
    h.docs.set(`community_memberships/${newMemberId}`, { tenantId: "iron-acre", email: "new@example.test" });
    h.signIn("coach@example.test");
    const members = (await h.send(inbox, "GET")).body.members;
    assert.equal(members[0].id, id);
    assert.ok(members.some((member) => member.id === newMemberId));
    assert.equal((await h.send(chat, "POST", { memberId: newMemberId, text: "welcome" })).code, 201);
    const read = await h.send(chat, "GET", undefined, { memberId: id });
    assert.equal(read.body.messages[0].text, "hello coach");
    assert.equal("senderEmail" in read.body.messages[0], false);
    assert.equal((await h.send(chat, "POST", { memberId: id, text: "hello member" })).code, 201);
    assert.equal([...h.docs.keys()].filter((path) => path.startsWith("user_notifications/member@example.test/items/")).length, 1);
    h.docs.get(`community_memberships/${id}`).status = "rejected";
    assert.equal((await h.send(chat, "GET", undefined, { memberId: id })).code, 200);
    h.docs.get(`community_memberships/${id}`).tenantId = "another-tenant";
    assert.equal((await h.send(chat, "GET", undefined, { memberId: id })).code, 403);
    assert.equal((await h.send(chat, "POST", { memberId: id, text: "test" })).code, 403);
  } finally {
    if (old === undefined) delete process.env.IRON_ACRE_ADMIN_EMAILS; else process.env.IRON_ACRE_ADMIN_EMAILS = old;
  }
});

test("movement preferences are session-bound, tenant-scoped and validated", async () => {
  const h = harness();
  const settings = await h.load("../pages/api/progress/settings.ts");
  assert.equal((await h.send(settings, "GET")).code, 401);
  h.signIn("member@example.test");
  assert.deepEqual((await h.send(settings, "GET")).body.movementKeys, []);
  assert.equal((await h.send(settings, "POST", { movementKeys: ["../other"] })).code, 400);
  assert.equal((await h.send(settings, "POST", { movementKeys: ["squat", "squat"] })).code, 400);
  assert.equal((await h.send(settings, "POST", { movementKeys: ["squat"] })).code, 200);
  const path = `community_memberships/${hash("member@example.test")}/progress_preferences/settings`;
  assert.deepEqual(h.docs.get(path).movementKeys, ["squat"]);
  assert.equal(h.docs.get(path).tenantId, "iron-acre");
  h.signIn("other@example.test");
  assert.deepEqual((await h.send(settings, "GET")).body.movementKeys, []);
  h.signIn("member@example.test");
  assert.deepEqual((await h.send(settings, "GET")).body.movementKeys, ["squat"]);
  h.docs.get(`community_memberships/${hash("member@example.test")}`).tenantId = "other";
  assert.equal((await h.send(settings, "GET")).code, 403);
  assert.equal((await h.send(settings, "POST", { movementKeys: [] })).code, 403);
});

test("rewards are available to signed-in users independently of community approval", async () => {
  const old = process.env.IRON_ACRE_ADMIN_EMAILS;
  process.env.IRON_ACRE_ADMIN_EMAILS = "coach@example.test";
  try {
    const h = harness();
    const rewards = await h.load("../pages/api/community/rewards.ts");
    const admin = await h.load("../pages/api/admin/community-memberships.ts");
    const id = hash("member@example.test");
    h.docs.set("workoutCompletions/a", { tenantId: "iron-acre", user_email: "member@example.test", completed_date: new Date() });
    h.docs.set("workoutCompletions/b", { tenantId: "other", user_email: "member@example.test", completed_date: new Date() });
    h.docs.set("workoutCompletions/c", { tenantId: "iron-acre", user_email: "other@example.test", completed_date: new Date("2020-01-01") });
    assert.equal((await h.send(rewards, "GET")).code, 401);
    assert.equal((await h.send(rewards, "POST", { action: "join", displayName: "Alex" })).code, 401);
    h.signIn("member@example.test");
    assert.equal((await h.send(rewards, "GET")).body.score.points, 1);
    assert.equal((await h.send(rewards, "POST", { action: "join", displayName: "Alex" })).code, 200);
    const boardPath = [...h.docs.keys()].find((key) => key.startsWith("community_leaderboard/"));
    assert.equal(h.docs.get(boardPath).displayName, "Alex");
    assert.equal("email" in h.docs.get(boardPath), false);
    assert.equal((await h.send(rewards, "POST", { action: "leave" })).code, 200);
    assert.equal(h.docs.has(boardPath), false);
    assert.equal((await h.send(rewards, "POST", { action: "join", displayName: "Alex" })).code, 200);
    const newPath = [...h.docs.keys()].find((key) => key.startsWith("community_leaderboard/"));
    h.signIn("coach@example.test");
    assert.deepEqual((await h.send(admin, "GET")).body.members, []);
    assert.equal((await h.send(admin, "POST", { memberId: id, status: "approved" })).code, 404);
    h.signIn("member@example.test");
    const membership = await h.load("../pages/api/community/membership.ts");
    assert.equal((await h.send(membership, "POST", {})).body.status, "pending");
    assert.equal((await h.send(rewards, "GET")).code, 200);
    h.signIn("coach@example.test");
    assert.equal((await h.send(admin, "POST", { memberId: id, status: "rejected" })).code, 200);
    assert.equal(h.docs.has(newPath), true);
    h.signIn("member@example.test");
    const result = await h.send(rewards, "GET");
    assert.equal(result.code, 200);
    assert.equal(result.body.optedIn, true);
    assert.equal(result.body.entries[0].displayName, "Alex");
    assert.equal((await h.send(rewards, "POST", { action: "leave" })).code, 200);
    assert.equal(h.docs.has(newPath), false);
    h.docs.get(`community_memberships/${id}`).tenantId = "other";
    assert.equal((await h.send(rewards, "GET")).code, 403);
    assert.equal((await h.send(rewards, "POST", { action: "join", displayName: "Alex" })).code, 403);
  } finally {
    if (old === undefined) delete process.env.IRON_ACRE_ADMIN_EMAILS; else process.env.IRON_ACRE_ADMIN_EMAILS = old;
  }
});
