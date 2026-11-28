# EnAIble

EnAIble is a separate Next.js application in this monorepo. Its foundation
uses NextAuth Google OAuth, the shared GCP Firestore project, organisation
membership and a tenant-scoped dashboard. It also hosts a tenant-scoped email
API and MCP tool endpoint. It also includes a workout agent; a general-purpose
agent platform and invoice processing are not yet implemented.

## Local development

1. In Google Cloud Console, configure an OAuth web client and add
   `http://localhost:3003/api/auth/callback/google` as an authorized redirect
   URI. Add `https://<enaible-domain>/api/auth/callback/google` for production.
   The GCP project must have Firestore enabled, and the service account must
   have permission to access the Firestore database.
2. Copy `.env.example` to `.env.local`. Set the EnAIble OAuth client values,
   the same GCP Firestore project and service-account credentials used by
   SiteBuilder, and separate random secrets of at least 32 characters for
   `ENAIBLE_NEXTAUTH_SECRET` and `ENAIBLE_SESSION_SECRET`. To enable email
   delivery, also configure the SMTP values and a verified `EMAIL_FROM`
   address. Set the server-only `GEMINI_API_KEY` to enable workout generation.
3. From the repository root, install the monorepo dependencies and run
   `npm run enaible:dev`.
4. Open `http://localhost:3003`.

Keep the GCP service-account private key and OAuth client secret server-side.
Do not commit `.env.local` or credential files. No Firebase client
configuration or Firebase Authentication is used. Browser Firestore access is
denied by the root rules; authenticated server APIs use the shared GCP
Firestore project and derive tenant membership from persisted records.

NextAuth user profiles are stored in `enaible_users/{uid}` and the minimal
Google account link is stored in `enaible_accounts`; OAuth access and refresh
tokens are not persisted. Existing profile documents in the legacy `users`
collection are copied to `enaible_users` on first Google sign-in where needed
to preserve the existing user ID and tenant memberships. Organisation
memberships are stored under `enaible_tenants/{tenantId}/members/{uid}`.

## Organisations and cutover

The dashboard creates and selects organisations. **Organisation settings**
renames the active organisation for owners and administrators, and lets an
owner archive it. Archiving retains data, prevents normal tenant and email-key
access, and removes it from the organisation list; restoration is not available
in the app. Archiving is refused if any `subscriptions` record exists.
Stripe billing and subscription cancellation are not yet implemented.

This version reads only `enaible_tenants`. It does not automatically move
existing `tenants` data: sign-in profiles and account links stay in
`enaible_users` and `enaible_accounts`. Existing organisations will not be
visible until copied. Before deploying this change, take a Firestore backup,
stop all old and new EnAIble writers (including API/MCP clients), and identify
the exact EnAIble tenant IDs in the old collection. From the repository root,
with server credentials configured and the correct project selected, run:

```powershell
node apps\enaible\scripts\migrate-tenant.cjs YOUR_GCP_PROJECT_ID YOUR_TENANT_ID --check
node apps\enaible\scripts\migrate-tenant.cjs YOUR_GCP_PROJECT_ID YOUR_TENANT_ID --copy
```

The script validates the root and owner membership, copies nested records
without deleting the source, refuses conflicts or document references, and
verifies copied document contents. Run once per confirmed EnAIble tenant;
do not copy unrelated applications' tenants. It can resume an interrupted copy
when destination records match. Keep writers stopped until the copy is verified
and the new version is deployed; test membership, knowledge and email access
before restoring traffic. Replace both placeholders with the actual project and
tenant IDs. The old data remains untouched. This migration has
not been run against the live database. For other record types or a conflict,
stop and review rather than overriding data.

## Email API and MCP

The shared `@pt/email-engine` package contains the SMTP sender and a
server-to-server email API client. EnAible hosts the API at
`/api/email/send` and a stateless Streamable HTTP MCP endpoint at `/api/mcp`.
Both accept the same per-organisation Bearer API key.

An organisation owner or administrator creates approved plain-text templates
and scoped API keys under **Email & MCP** in the EnAible dashboard. Saving a
template is the human approval step: agents can choose only an existing
template and supply its declared placeholder values, not arbitrary subjects,
HTML, or message bodies. Keys are limited to exact recipient domains, have a
20-attempt-per-UTC-day cap (failed SMTP attempts count), and can be revoked.
The raw key is shown once; only its hash is stored in Firestore.

Apps can call the API with `sendApprovedEmail` from
`@pt/email-engine/client` using server-side configuration:

```ts
await sendApprovedEmail({
  serviceUrl: process.env.ENAIBLE_EMAIL_SERVICE_URL!,
  apiKey: process.env.ENAIBLE_EMAIL_API_KEY!,
  templateId,
  to,
  variables,
  idempotencyKey,
});
```

External MCP clients connect to `https://<enaible-host>/api/mcp` and send
`Authorization: Bearer <organisation-api-key>`. Configure that header in the
client's server-side MCP settings; never put the key in browser code or source
control. The endpoint currently uses scoped static Bearer keys rather than
OAuth discovery, so the selected MCP client must allow a custom authorization
header. Email sends use EnAible's server-side SMTP settings and global
`EMAIL_FROM` identity.

The existing endpoint runs wherever EnAIble is deployed; it does not need a
separate Google-hosted MCP server to use GCP Firestore. Configure SMTP and
create a tenant-approved template and API key in **Email & MCP**, then use
the MCP URL and Bearer header above with a compatible client. Test with a safe
recipient before live use. The key permits sends according to the saved policy;
it is not a general-purpose MCP credential.

If you later want Google Cloud hosting, [Cloud Run](https://cloud.google.com/run/docs)
can host an HTTP service, but a Cloud Run deployment for this monorepo has not
been configured or verified. It would need a deployable service image, an
HTTPS endpoint, a least-privilege service identity for Firestore, secure secret
management, SMTP connectivity, and a compatible MCP client. Do not copy
service-account keys or MCP bearer keys into source code.

## Organisation knowledge

Select an organisation on the dashboard and open **Documents** to paste text
or import a `.txt` or text-based `.pdf` programme. PDFs are extracted in the
browser using a locally served PDF.js worker; the original file is not stored.
PDFs are limited to 5 MB, 30 pages, 20,000 extracted characters and a 30-second
extraction timeout. Password-protected, invalid and image-only PDFs are not
supported; there is no OCR. Review and edit the extracted text before saving.
Text files are limited to 80 KB. Owners and administrators can add, search and delete
up to 100 documents per organisation, each limited to 20,000 characters.
Documents are stored under `enaible_tenants/{tenantId}/knowledge` with tenant metadata.
The API derives tenant and role from the authenticated session and membership,
not the request body. Search is a basic keyword match over this bounded set;
it is not semantic or vector search. Documents are untrusted content: do not
upload credentials or sensitive personal data.

The workout agent uses an in-process MCP client and the `search_knowledge`
tool to retrieve keyword-matched excerpts. Owners and administrators can
create and revoke separate read-only keys under **Documents**. External
Streamable HTTP MCP clients that support custom headers can connect to
`https://<enaible-host>/api/mcp-knowledge` with
`Authorization: Bearer <knowledge-key>`. The key is shown once and only its
hash is stored. Its holder can search all organisation knowledge, so treat it
as a secret; do not put it in browser code or source control. The email-only
MCP key does not grant knowledge access, and the knowledge key cannot send
email or approve workouts. Revocation and archived organisations are checked
on each request; in-flight requests are not cancelled. No general rate limiting
or production abuse controls are implemented.

## Workout agent

Select an organisation and open **Workout agent**. An owner or administrator
adds its exercise names and required equipment, then enters class details to
generate a draft. Alternatively preview and confirm a JSON array of
`{"name":"Squat","equipment":""}` objects or a CSV with `name,equipment`
headers (quoted CSV fields are supported). Each file must be at most 80 KB
and contain 1–100 exercises; imports are all-or-nothing and the combined
catalogue limit is 100. The server sends these details, the catalogue, summaries of
up to 10 recently published EnAIble workouts, and matching knowledge excerpts
to Gemini 2.5 Flash. Only include information appropriate
to send to Google. Each organisation has a limit of 20 generation attempts per
UTC day, including failures.

Inputs and generated output use Zod schemas. The server rejects exercise IDs
outside the organisation's catalogue; this is a limited grounding check, not
proof that instructions, equipment availability, duration or safety are
correct. A coach must review each draft. An owner, administrator or approver
can publish it to EnAIble; publishing does not send it to the Iron Acre app.
Removing an exercise prevents approval of drafts that reference it. No existing
Iron Acre catalogue or history is copied automatically.

Each run writes tenant-scoped `enaible_agent_executions` records and
`enaible_agent_runtime_logs` events with `agentId` and `executionId`. The
agent-agnostic read API is `GET /api/agents/logs?agentId=workout-builder`;
include `executionId` to read its events. Logs contain status and stages, not
prompts or model output. Reads require a current organisation membership and
permitted role. Current list endpoints return at most 100 records without
pagination; they do not guarantee the latest records.

## Current limitations

- Google OAuth sign-in is supported; email/password login, MFA, invitations
  and organisation member management are not implemented.
- Email currently supports tenant-authored plain-text templates only. It has
  no attachments, HTML templates, unsubscribe workflow, per-recipient consent
  tracking, send-history UI or provider webhook handling.
- The email API's daily cap is per key; broader rate limiting, abuse controls,
  retention policies and production deployment configuration remain
  outstanding.
- The workout agent has no agent subscriptions, Stripe billing, configurable
  model or agent builder, exercise editing, equipment inventory/quantity
  checks, workout editing, Iron Acre history import or automated safety assessment.
  Logs have no retention policy, token/cost tracking or timeout reconciliation.
  Dashboard summary cards are placeholders. Other workflows remain unimplemented.
- Archiving prevents subsequent access but does not cancel an email or model
  or knowledge retrieval request already in flight; stop clients and let requests finish first if
  immediate cessation is required.
