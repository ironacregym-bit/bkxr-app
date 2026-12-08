// Exercise the stdio protocol against a local, synthetic EnAIble API.
import { createServer } from "node:http";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

test("MCP tools use scoped API and stage destructive actions without applying them", async () => {
  const token = "A".repeat(43);
  const requests = [];
  const http = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      requests.push({ path: req.url, method: req.method, authorization: req.headers.authorization, body });
      res.setHeader("Content-Type", "application/json");
      if (req.url === "/api/mcp/members") {
        res.end(JSON.stringify({ members: [{ userId: "member", email: "member@example.test", role: "operator" }] }));
      } else if (req.url === "/api/mcp/proposals") {
        res.end(JSON.stringify({ id: "a".repeat(64), state: "pending" }));
      } else { res.statusCode = 404; res.end("{}"); }
    });
  });
  http.listen(0, "127.0.0.1");
  await once(http, "listening");
  const origin = `http://127.0.0.1:${http.address().port}`;
  const client = new Client({ name: "test-client", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL("../dist/index.js", import.meta.url))],
    env: { ...process.env, ENAIBLE_MCP_URL: origin, ENAIBLE_MCP_TOKEN: token },
    stderr: "pipe",
  });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.ok(tools.some((tool) => tool.name === "delete_member"));
    const list = await client.callTool({ name: "list_members", arguments: {} });
    assert.equal(JSON.parse(list.content[0].text)[0].userId, "member");
    const withoutConfirmation = await client.callTool({
      name: "delete_member",
      arguments: { userId: "member", requestId: "d6756247-70dd-47bc-b961-bf15e3bb961e" },
    });
    assert.equal(withoutConfirmation.isError, true);
    assert.equal(requests.filter((request) => request.method === "POST").length, 0);
    const proposal = await client.callTool({
      name: "delete_member",
      arguments: { userId: "member", requestId: "d6756247-70dd-47bc-b961-bf15e3bb961e", confirm: true },
    });
    const result = JSON.parse(proposal.content[0].text);
    assert.equal(result.status, "pending");
    assert.equal(result.approvalUrl, `${origin}/mcp-approval/${"a".repeat(64)}`);
    const posted = requests.find((request) => request.method === "POST");
    assert.deepEqual(JSON.parse(posted.body).action, { action: "remove", userId: "member" });
    assert.ok(requests.every((request) => request.authorization === `Bearer ${token}`));
  } finally {
    await client.close();
    await new Promise((resolve) => http.close(resolve));
  }
});
