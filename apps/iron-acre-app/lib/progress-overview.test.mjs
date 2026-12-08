import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const realRequire = createRequire(import.meta.url);
const source = await readFile(new URL("../pages/api/progress/overview.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;

function harness({ failCheckins = false, failPrograms = false } = {}) {
  const calls = [];
  let actor = null;
  const entries = [
    { date_key: "2026-01-01", e1rm_kg: 100 },
    { date_key: "2026-01-02", e1rm_kg: 95 },
  ];
  const db = {
    collection(name) {
      const filters = [];
      return {
        where(field, op, value) { filters.push([field, op, value]); return this; },
        doc(id) {
          assert.equal(name, "strength_profiles");
          assert.equal(id, "member@example.test");
          return { collection: () => ({ get: async () => ({ size: 1, docs: [{
            id: "squat", data: () => ({}), ref: { collection: () => ({
              get: async () => ({ docs: entries.map((entry) => ({ data: () => entry })) }),
            }) },
          }] }) }) };
        },
        async get() {
          calls.push({ name, filters: [...filters] });
          if (name === "check_ins" && failCheckins) throw new Error("unavailable");
          if (name === "program_assignments" && failPrograms) throw new Error("unavailable");
          if (name === "program_assignments") return { empty: true, docs: [] };
          if (name === "strength_exercises") return { docs: [{ id: "squat", data: () => ({ exercise_name: "Squat", tracked: true }) }] };
          return { docs: [] };
        },
      };
    },
  };
  const module = { exports: {} };
  const mockRequire = (name) => {
    if (name === "next-auth") return { getServerSession: async () => actor ? { user: { email: actor, role: "user" } } : null };
    if (name.includes("auth/[...nextauth]")) return { authOptions: {} };
    if (name.endsWith("firestoreClient")) return { __esModule: true, default: db };
    if (name.endsWith("/rbac")) return { hasRole: () => true };
    if (name === "@google-cloud/firestore") return { FieldPath: { documentId: () => "__name__" } };
    return realRequire(name);
  };
  new Function("require", "module", "exports", compiled)(mockRequire, module, module.exports);
  return {
    calls,
    signIn(email) { actor = email; },
    async send() {
      const res = { code: 200, headers: {},
        setHeader(key, value) { this.headers[key] = value; },
        status(code) { this.code = code; return this; },
        json(body) { this.body = body; return this; },
      };
      await module.exports.default({ method: "GET", query: {} }, res);
      return res;
    },
  };
}

test("progress uses actual movement results and constrains personal queries", async () => {
  const h = harness();
  assert.equal((await h.send()).code, 401);
  h.signIn("member@example.test");
  const res = await h.send();
  assert.equal(res.code, 200);
  assert.deepEqual(res.body.strengthCards[0].points, [
    { date: "2026-01-01", value: 100 },
    { date: "2026-01-02", value: 95 },
  ]);
  assert.equal(res.body.strengthCards[0].latest, 95);
  assert.equal(res.headers["Cache-Control"], "no-store");
  for (const call of h.calls.filter((call) => ["check_ins", "workoutCompletions"].includes(call.name))) {
    assert.ok(call.filters.length > 0, `${call.name} must not be scanned`);
  }
});

test("progress reports a query failure instead of scanning all members", async () => {
  const h = harness({ failCheckins: true });
  h.signIn("member@example.test");
  const res = await h.send();
  assert.equal(res.code, 500);
  assert.equal(h.calls.filter((call) => call.name === "check_ins").length, 1);
  assert.ok(h.calls.find((call) => call.name === "check_ins").filters.length > 0);
});

test("progress reports a program query failure instead of showing no program", async () => {
  const h = harness({ failPrograms: true });
  h.signIn("member@example.test");
  assert.equal((await h.send()).code, 500);
});
