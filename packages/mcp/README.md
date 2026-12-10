# EnAIble MCP server

The EnAIble deployment exposes a remote Streamable HTTP MCP endpoint at
`/api/mcp-organisation`. The shared package also retains a local stdio server.
Both expose **one EnAIble organisation's members**, not arbitrary Firestore
access. The remote endpoint can additionally expose read-only WorkflowMax tools
when the manager opts in while issuing the connection token. The local stdio
server does not expose WorkflowMax. The remote endpoint uses EnAIble's existing server-side Firebase Admin
setup; the local server calls the same authorised services through EnAIble APIs.
Other applications can add separate adapters later; they do not inherit access.

## Architecture and safety

An organisation owner or administrator signs in to EnAIble and selects the
organisation. The Connect Copilot page issues a random connection token valid
for 15 minutes. Only its hash is stored in Firestore. The MCP client sends
the token as a bearer credential; each request rechecks that the organisation
is active and the issuer is still an owner or administrator. The token can
remain valid until expiry even if the browser session is signed out.

`list_members` and `get_member` expose only that organisation's member view.
`create_member`, `update_member`, and `delete_member` create proposals, not
membership changes. Deletion also requires `confirm: true`. A signed-in
manager must independently open the approval link, review the exact request,
and click **Approve and apply**. An invitation creates a private, one-time
invitation link for the human to share; it does not directly create a member.
Role changes and removal use EnAIble's existing membership rules. Proposal
request IDs are UUIDs and must be reused on retry. Approvals are claimed once;
if execution cannot be confirmed, check the organisation before taking
another action. Never approve a request you did not intend.

`list_collections` and `get_firestore_schema` describe only the supported
member API view; they do **not** inspect arbitrary Firestore collections.
Iron Acre workout tools, bulk deletion, generic Firestore browsing, automatic
schema inference and cross-organisation access are not implemented. Existing
untagged records are not imported or migrated.

The browser approval is an application control, not proof against an attacker
with access to the user's signed-in browser or local machine. Protect those
sessions, review Copilot's tool permissions, and do not give an agent
unattended access to the approval browser. Expired connection and proposal
records are not automatically deleted; a retention cleanup is still needed.

## Setup

1. Deploy these changes to the existing EnAIble Vercel project. Dependencies
   are in the workspace package manifests and lockfile. EnAIble's `prebuild`
   script builds the shared MCP package automatically; no manual npm command
   in Vercel is needed. The endpoint is
   `https://YOUR-ENAIBLE-DOMAIN/api/mcp-organisation`.
2. Configure the existing EnAIble Firebase Admin,
   Google sign-in, `ENAIBLE_SESSION_SECRET` and `ENAIBLE_URL` settings. The
   latter must exactly match the browser origin (for example
   `https://YOUR-ENAIBLE-DOMAIN`, without a trailing slash) for same-origin
   checks. See
   `apps/enaible/README.md` for the existing Firebase and sign-in setup.
3. Sign in as an owner or administrator, select an active organisation, then
   open **Organisation settings → Connect Copilot**. Create a connection token.
4. Open this repository in VS Code. In `.vscode/mcp.json`, start
   `enaible-organisation`; enter the full endpoint URL and paste the token
   into the password prompt. For WorkflowMax reads, first connect WorkflowMax
   under organisation settings and check the WorkflowMax read-access option
   when creating the MCP token. This permits reading potentially sensitive
   business and financial data. Do not paste the token into chat or commit it to files.
   The deployed origin must be HTTPS.
5. In Agent Mode, ask Copilot to list members. Confirm it actually calls
   `list_members`. For changes, open the returned approval link in the
   signed-in EnAIble browser. The browser user must be the same manager who
   created the token and must still have permission.

When the token expires, stop the server, create a new token and update the
saved VS Code input before restarting. VS Code may cache password inputs; use
its MCP server input management to clear or edit the old value.

The checked-in VS Code configuration is **workspace scoped**, not global.
For the Copilot harness, VS Code recommends a personal **Copilot Global**
HTTP MCP configuration: use the endpoint above and an `Authorization` header
of `Bearer ${ENAIBLE_MCP_TOKEN}`, with the token supplied as an environment
variable on the execution host, not as a literal in the configuration.
The `.vscode/mcp.json` input prompts are editor-managed and may not be forwarded
to every Copilot harness. The Copilot desktop app needs a supported personal
MCP registration and token on its own execution host; registration and
credentials are not automatically shared across machines. The token must be
renewed after expiry. This endpoint uses bearer tokens, not MCP OAuth.

For local development, `npm run enaible:dev` builds the shared package
automatically. The stdio server can still be built and started locally with
`npm run build -w @pt/mcp` and `npm run start -w @pt/mcp` after supplying the
documented connection token and EnAIble URL in the process environment.

## Tools and examples

- “List the members of my connected EnAIble organisation.”
- “Show the supported members schema.”
- “Propose inviting `rob@example.com` as read-only.” Review the link yourself.
- “Propose changing this member to operator.” Review before applying.
- “Propose removing this member.” The tool requires `confirm: true`; approval
  in the browser is still required.
- “List the first page of clients in my connected WorkflowMax account.”
- “Get this WorkflowMax job by its ID.”

`workflowmax_list` and `workflowmax_get` are available only on the remote
organisation endpoint when the MCP token explicitly grants WorkflowMax reads.
They have not been verified against a live WorkflowMax account. They cannot
write, and an organisation owner or administrator must remain authorised.

The tool returns a pending proposal and an approval URL, not a claim that the
change succeeded. `executing` means the outcome requires checking in EnAIble;
`completed` means it was applied. A new request ID is needed for an expired
proposal. Invitations only accept verified Google accounts matching the email.

## Adding a tool

Register a Zod-validated tool in `src/tools`, use a narrow service method in
`src/firestore.ts` and the EnAIble HTTP adapter, register it in both
`src/index.ts` and `apps/enaible/pages/api/mcp-organisation.ts`, and add focused tests.
Add an EnAIble API only when it enforces persisted tenant membership and role
checks. Consequential actions must be separately approved by a human and
rechecked server-side; a model-provided `confirm` value is not approval.
Send logs to stderr only: stdout is reserved for MCP protocol messages. Never
log tokens, session cookies, invitation links or private document content.
