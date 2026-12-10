import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { authorizationUrl, exchangeAuthorizationCode, refreshTokens, WorkflowMaxError, WorkflowMaxReadClient } from "../dist/index.js";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
const accountId = "00000000-0000-4000-8000-000000000123";
const credentials = { clientId: accountId, clientSecret: "private-secret", redirectUri: "https://example.test/api/callback" };
const tokens = { access_token: "access", refresh_token: "rotated", expires_in: 1800, token_type: "Bearer" };

test("OAuth uses the provider origin and rejects unsafe callbacks and state", () => {
  const url = new URL(authorizationUrl({ ...credentials, state: "a".repeat(43) }));
  assert.equal(url.origin, "https://oauth.workflowmax.com");
  assert.equal(url.pathname, "/oauth/authorize");
  assert.equal(url.searchParams.get("state"), "a".repeat(43));
  assert.match(url.searchParams.get("scope"), /offline_access/);
  assert.throws(() => authorizationUrl({ ...credentials, redirectUri: "https://user:pass@example.test/callback", state: "a".repeat(43) }));
  assert.throws(() => authorizationUrl({ ...credentials, redirectUri: "http://example.test/callback", state: "a".repeat(43) }));
  assert.throws(() => authorizationUrl({ ...credentials, state: "short" }));
});

test("token exchange and refresh use form POST and return rotated credentials", async () => {
  const calls = [];
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return Response.json(tokens); };
  assert.equal((await exchangeAuthorizationCode(credentials, "one-time-code")).access_token, "access");
  assert.equal((await refreshTokens(credentials, "old-refresh")).refresh_token, "rotated");
  for (const { url, init } of calls) {
    assert.equal(url.href, "https://oauth.workflowmax.com/oauth/token");
    assert.equal(init.redirect, "error");
    assert.equal(init.method, "POST");
    assert.equal(init.body.get("client_secret"), credentials.clientSecret);
  }
  assert.equal(calls[0].init.body.get("redirect_uri"), credentials.redirectUri);
  assert.equal(calls[1].init.body.get("refresh_token"), "old-refresh");
});

test("read operations use allowlisted routes and account credentials", async () => {
  const calls = [];
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return Response.json({ data: [] }); };
  const client = new WorkflowMaxReadClient({ accountId, accessToken: "private-token" });
  for (const resource of ["clients", "jobs", "leads", "quotes", "invoices", "timesheets"]) {
    await client.list({ resource, page: 2, pageSize: 20 });
    const { url, init } = calls.at(-1);
    assert.equal(url.origin, "https://api.workflowmax.com");
    assert.equal(url.pathname, `/v2/${resource}`);
    assert.equal(url.searchParams.get("page"), "2");
    assert.equal(url.searchParams.get(resource === "invoices" ? "pagesize" : "pageSize"), "20");
    assert.equal(init.headers["account-id"], accountId);
    assert.equal(init.headers.authorization, "Bearer private-token");
    assert.equal(init.redirect, "error");
  }
  await client.getById({ resource: "contacts", id: accountId });
  assert.equal(calls.at(-1).url.pathname, `/v2/clients/contacts/${accountId}`);
  assert.throws(() => client.getById({ resource: "jobs", id: "../clients" }));
  assert.throws(() => client.getById({ resource: "contacts", id: "not-a-uuid" }));
  assert.throws(() => client.list({ resource: "contacts" }));
  assert.throws(() => client.list({ resource: "clients", pageSize: 101 }));
});

test("account verification requires the provider's user and organisation response", async () => {
  const client = new WorkflowMaxReadClient({ accountId, accessToken: "private-token" });
  globalThis.fetch = async () => Response.json({ User: { UUID: accountId }, Organization: { Name: "Example" } });
  await client.verifyAccount();
  globalThis.fetch = async () => Response.json({ data: { User: { UUID: accountId }, Organization: { Name: "Example" } } });
  await client.verifyAccount();
  globalThis.fetch = async () => Response.json({ error: "not verified" });
  await assert.rejects(() => client.verifyAccount(), (error) => error instanceof WorkflowMaxError && error.code === "invalid_response");
});

test("provider, malformed response and transport failures do not expose secrets", async () => {
  globalThis.fetch = async () => new Response("sensitive provider message", { status: 429, headers: { "retry-after": "5" } });
  await assert.rejects(() => refreshTokens(credentials, "private-token"), (error) =>
    error instanceof WorkflowMaxError && error.status === 429 && error.retryAfter === "5" && !error.message.includes("sensitive"));
  globalThis.fetch = async () => Response.json({ access_token: "secret-with-no-refresh" });
  await assert.rejects(() => exchangeAuthorizationCode(credentials, "code"), (error) =>
    error instanceof WorkflowMaxError && error.code === "invalid_response" && !error.message.includes("secret"));
  globalThis.fetch = async () => { throw new Error("private-token"); };
  const client = new WorkflowMaxReadClient({ accountId, accessToken: "private-token" });
  await assert.rejects(() => client.list({ resource: "clients" }), (error) =>
    error instanceof WorkflowMaxError && error.code === "network" && !error.message.includes("private-token"));
});
