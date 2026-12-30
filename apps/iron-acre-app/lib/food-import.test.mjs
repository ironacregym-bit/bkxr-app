import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { catalogImportSchema, foodSearchTerms } from "./food-catalog.ts";
import { isTrustedAdmin, isAdminUser } from "./trusted-admin.ts";

process.env.IRON_ACRE_ADMIN_EMAILS = "admin@example.test";

const source = await readFile(new URL("../pages/api/foods/import.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const realRequire = createRequire(import.meta.url);
const food = {
  code: "cofid-14-319", name: "Apples, eating, raw", brand: "CoFID 2021",
  calories: 51, protein: 0.6, carbs: 11.6, fat: 0.5, servingSize: "100 g",
};

function setup(session, role) {
  const documents = new Map();
  let commits = 0;
  const firestore = {
    collection(name) {
      if (name === "users") return { doc: () => ({ get: async () => ({ exists: !!role, data: () => ({ role }) }) }) };
      assert.equal(name, "foods");
      return { doc: (id) => ({ id }) };
    },
    batch() {
      const writes = [];
      return {
        set(ref, data) { writes.push([ref.id, data]); },
        async commit() { commits++; for (const [id, data] of writes) documents.set(id, data); },
      };
    },
  };
  const module = { exports: {} };
  const fakeRequire = (name) => {
    if (name === "next-auth") return { getServerSession: async () => session };
    if (name === "../auth/[...nextauth]") return { authOptions: {} };
    if (name === "../../../lib/firestoreClient") return { __esModule: true, default: firestore };
    if (name === "../../../lib/food-catalog") return { catalogImportSchema, foodSearchTerms };
    if (name === "../../../lib/trusted-admin") return { isTrustedAdmin, isAdminUser };
    return realRequire(name);
  };
  new Function("require", "module", "exports", compiled)(fakeRequire, module, module.exports);
  async function send(body, method = "POST") {
    const res = {
      code: 200, headers: {},
      setHeader(key, value) { this.headers[key] = value; },
      status(code) { this.code = code; return this; },
      json(value) { this.body = value; return this; },
    };
    await module.exports.default({ method, body }, res);
    return res;
  }
  return { send, documents, commits: () => commits };
}

test("import requires authentication and an allowlisted administrator", async () => {
  assert.equal((await setup(null, "admin").send({ foods: [food] })).code, 401);
  assert.equal((await setup({ user: { email: "member@example.test", role: "user" } }, "gym").send({ foods: [food] })).code, 403);
  assert.equal((await setup({ user: { email: "member@example.test" } }, "admin").send({ foods: [food] })).code, 403);
});

test("invalid imports do not write; repeating an import uses the same catalogue ID", async () => {
  const api = setup({ user: { email: "admin@example.test" } }, "admin");
  assert.equal((await api.send({ foods: [food, food] })).code, 400);
  assert.equal(api.commits(), 0);
  assert.equal((await api.send({ foods: [food] })).code, 200);
  assert.equal((await api.send({ foods: [food] })).code, 200);
  assert.equal(api.documents.size, 1);
  assert.equal(api.documents.get("catalog-cofid-14-319").source, "cofid-2021");
  assert.ok(api.documents.get("catalog-cofid-14-319").search_terms.includes("apple"));
  assert.equal((await api.send({}, "GET")).code, 405);
});
