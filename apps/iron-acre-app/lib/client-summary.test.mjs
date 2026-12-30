import test from "node:test";
import assert from "node:assert/strict";
import { CLIENT_FILTERS, summariseClients } from "./client-summary.js";
import legacyScope from "../postcss-legacy-scope.js";

const DAY = 86_400_000;
const now = Date.UTC(2026, 0, 31);

test("counts recent sessions, flags missing plans and ignores non-client records", () => {
  const [client, ...rest] = summariseClients({
    users: [{ id: "Sam@x.com", data: { name: "Sam", subscription_status: "trialing" } }, { id: "hash123", data: {} }],
    completions: [
      { email: "sam@x.com", at: now - 2 * DAY },
      { email: "sam@x.com", at: now - 20 * DAY },
      { email: "sam@x.com", at: now - 40 * DAY },
    ],
    plannedEmails: new Set(),
    now,
  });
  assert.equal(rest.length, 0);
  assert.deepEqual([client.status, client.sessions7d, client.sessions30d, client.hasPlan], ["trial", 1, 2, false]);
  assert.equal(client.lastSessionAt, new Date(now - 2 * DAY).toISOString());
  assert.deepEqual(CLIENT_FILTERS.filter((f) => f.match(client)).map((f) => f.value), ["all", "trial", "unplanned"]);
});

test("legacy stylesheets are confined to pages that are not rebuilt", () => {
  const guard = ':where(:not([data-ui="coach"]))';
  assert.equal(legacyScope.scopeSelector(":root"), `:root${guard}`);
  assert.equal(legacyScope.scopeSelector("html body"), `html${guard} body`);
  assert.equal(legacyScope.scopeSelector(".card"), ':where(html:not([data-ui="coach"])) .card');
});
