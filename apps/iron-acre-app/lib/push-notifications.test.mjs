import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import * as schemas from "./push-subscription.ts";

const require = createRequire(import.meta.url);
const sources = Object.fromEntries(await Promise.all(
  ["register", "status", "unregister"].map(async (name) => {
    const source = await readFile(new URL(`../pages/api/notifications/${name}.ts`, import.meta.url), "utf8");
    return [name, ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText];
  }),
));

function setup() {
  const documents = new Map();
  let email = null;
  let writes = 0;
  const firestore = {
    collection: (collection) => ({
      doc: (id) => {
        const key = `${collection}/${id}`;
        return { key, get: async () => ({ exists: documents.has(key), data: () => documents.get(key) }) };
      },
    }),
    async runTransaction(fn) {
      return fn({
        get: (ref) => ref.get(),
        set(ref, data, options) {
          writes++;
          documents.set(ref.key, options?.merge ? { ...documents.get(ref.key), ...data } : data);
        },
        delete(ref) { writes++; documents.delete(ref.key); },
      });
    },
  };
  const handlers = {};
  for (const [name, code] of Object.entries(sources)) {
    const module = { exports: {} };
    const fakeRequire = (path) => {
      if (path === "next-auth/next") return { getServerSession: async () => email ? { user: { email } } : null };
      if (path === "../auth/[...nextauth]") return { authOptions: {} };
      if (path === "../../../lib/firestoreClient") return { __esModule: true, default: firestore };
      if (path === "../../../lib/push-subscription") return schemas;
      return require(path);
    };
    new Function("require", "module", "exports", code)(fakeRequire, module, module.exports);
    handlers[name] = module.exports.default;
  }
  async function send(name, body, method = "POST") {
    const res = {
      code: 200,
      setHeader() {},
      status(code) { this.code = code; return this; },
      json(value) { this.body = value; return this; },
    };
    await handlers[name]({ method, body }, res);
    return res;
  }
  return { send, documents, setEmail: (value) => { email = value; }, writes: () => writes };
}

const subscription = {
  endpoint: "https://push.example.test/device-one",
  expirationTime: null,
  keys: { p256dh: "key", auth: "auth" },
};

test("notification endpoints require a session and validate input", async () => {
  const api = setup();
  assert.equal((await api.send("register", { subscription })).code, 401);
  api.setEmail("first@example.test");
  assert.equal((await api.send("register", { subscription: { ...subscription, endpoint: "http://insecure.test" } })).code, 400);
  assert.equal((await api.send("status", {})).code, 400);
  assert.equal((await api.send("unregister", { endpoint: "bad" })).code, 400);
  assert.equal((await api.send("register", {}, "GET")).code, 405);
  assert.equal(api.writes(), 0);
});

test("registration is idempotent, updates changed keys, and isolates accounts", async () => {
  const api = setup();
  api.setEmail("first@example.test");
  assert.equal((await api.send("register", { subscription })).code, 200);
  const initialWrites = api.writes();
  assert.equal((await api.send("register", { subscription })).code, 200);
  assert.equal(api.writes(), initialWrites);
  let status = await api.send("status", { endpoint: subscription.endpoint, subscription });
  assert.equal(status.body.managed, true);
  assert.equal(status.body.subscription_matches, true);
  const changed = { ...subscription, keys: { ...subscription.keys, auth: "new-key" } };
  status = await api.send("status", { endpoint: subscription.endpoint, subscription: changed });
  assert.equal(status.body.subscription_matches, false);
  assert.equal((await api.send("register", { subscription: changed })).code, 200);
  assert.equal(api.documents.get("web_push_subscriptions/first@example.test").subs[0].keys.auth, "new-key");
  api.setEmail("second@example.test");
  assert.equal((await api.send("register", { subscription })).code, 409);
  assert.equal((await api.send("unregister", { endpoint: subscription.endpoint })).code, 200);
  assert.equal(api.documents.get("web_push_subscriptions/first@example.test").subs.length, 1);
  api.setEmail("first@example.test");
  assert.equal((await api.send("unregister", { endpoint: subscription.endpoint })).code, 200);
  assert.equal(api.documents.get("web_push_subscriptions/first@example.test").subs.length, 0);
});

test("registering two devices preserves both subscriptions", async () => {
  const api = setup();
  api.setEmail("first@example.test");
  await api.send("register", { subscription });
  await api.send("register", { subscription: { ...subscription, endpoint: "https://push.example.test/device-two" } });
  assert.equal(api.documents.get("web_push_subscriptions/first@example.test").subs.length, 2);
});

test("pruning expired subscriptions preserves newly added and refreshed devices", async () => {
  const source = await readFile(new URL("../lib/notifications/prune.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const expired = { ...subscription, endpoint: "https://push.example.test/expired" };
  const refreshed = { ...subscription, keys: { ...subscription.keys, auth: "refreshed" } };
  let current = [expired, refreshed, { ...subscription, endpoint: "https://push.example.test/new" }];
  const firestore = {
    collection: () => ({ doc: () => ({}) }),
    runTransaction: async (fn) => fn({
      get: async () => ({ exists: true, data: () => ({ subs: current }) }),
      set: (_ref, data) => { current = data.subs; },
    }),
  };
  const module = { exports: {} };
  new Function("require", "module", "exports", compiled)((name) => {
    if (name === "../firestoreClient") return { __esModule: true, default: firestore };
    return require(name);
  }, module, module.exports);
  await module.exports.pruneExpiredSubscriptions("first@example.test", [expired, subscription]);
  assert.deepEqual(current, [refreshed, { ...subscription, endpoint: "https://push.example.test/new" }]);
});
