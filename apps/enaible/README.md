# EnAIble

EnAIble is a separate Next.js application in this monorepo. Its foundation
uses NextAuth Google OAuth, the shared GCP Firestore project, organisation
membership and a tenant-scoped dashboard. It also hosts a tenant-scoped email
API and MCP tool endpoint. It also includes a workout agent with an
organisation-level subscription and a limited invoice-processing pilot;
a general-purpose agent platform is not yet implemented.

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

The monorepo requires Node.js 26.x; use it for local development and select a
compatible version for the EnAIble Vercel project.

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
in the app. Archiving is refused if any legacy `subscriptions` or
`enaible_agent_subscriptions` record exists, even
after cancellation; self-service subscription-record cleanup is not available.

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

## Workspace and agent access

The dashboard links to tasks, next steps, reported agent activity, organisation
settings and the marketplace. The marketplace offers the workout builder and
shows the invoice pilot to its configured organisation only. A paid Stripe
subscription, the configured free test tenant, or a
platform administrator grant enables its runs and writes. The invoice agent is
still a separate free-subscription pilot, limited to the configured pilot tenant;
it is not generally available. Invoice runs and writes require
that subscription. Existing invoice records remain readable and deletable.

To enable the platform-admin grant screen, set server-side
`ENAIBLE_PLATFORM_ADMIN_UIDS` to a comma-separated list of exact EnAIble user
IDs. A signed-in user can find their own ID at `/api/auth/me` (`user.uid`).
These are EnAIble user IDs, not emails or organisation IDs. An allowlisted
user must also have an active owner, administrator or platform-admin membership
in the selected organisation. Select that organisation, then use **Manage
access** on the dashboard. Each change is recorded in that tenant's grant
audit collection. Revoking a grant does not cancel a paid subscription or the
separately configured free-test access. This is not a cross-tenant admin
console: administrators must be members of each organisation they manage.

Run status is based on up to 100 stored execution records, not a live scheduler;
an interrupted execution may remain marked running. General workflow and
automation management are not implemented.

### Dashboard analytics

The performance overview reads `enaible_agent_executions` under the active
tenant, filtered by tenant, agent and start time. It includes the workout
builder only while the organisation has access and the invoice agent only for
authorised managers of the subscribed pilot. It reports runs started during
the selected 7, 30 or 90 UTC calendar days, including today; outcomes are
their currently recorded status. Success rate excludes running executions.
The query fails rather than displaying partial totals if an agent has more
than 5,000 runs in the period. Execution records without a valid indexed
`startedAt` are not included. Crashed runs may remain marked running.

Owners and administrators can configure one organisation-wide estimate:
minutes saved per successful run and hourly labour cost. These settings are
stored in `enaible_dashboard_settings/savings` with `tenantId`; current
assumptions are applied retrospectively to all eligible successful runs.
Hours and money saved are estimates, not measured savings. A successful run
means a result was produced, not that it was approved. The money figure is
gross estimated labour value and does not subtract subscription, provider or
other costs. Only owners and administrators receive the hourly cost and
money figure; other authorised roles see hours and their permitted run data.

The query needs the `enaible_agent_executions` composite index in
`firestore.indexes.json`. Merge this definition with the indexes already
deployed to the target Firestore project and provision it before relying on
the dashboard; do not overwrite unrelated production indexes. The index and
dashboard have not yet been verified against a live Firestore project.

## WorkflowMax connection (read-only)

The WorkflowMax by BlueRock v2 integration is implemented but has **not** been
verified with a real WorkflowMax account, Google Secret Manager or a deployed
MCP client. Test with non-sensitive data before use. It currently allows one
WorkflowMax organisation per EnAIble organisation. Owners and administrators
can read clients, jobs, leads, quotes, invoices and timesheets, plus individual
contacts. It cannot write, approve provider changes, or run unattended
automations. There is no general contact-list endpoint in this implementation.

### Setup

1. Deploy these changes to your EnAIble Vercel project. The dependencies are in
   the workspace manifests; EnAIble's build automatically builds the shared
   packages. These changes must be pushed before Git-based deployment can see
   them. Use a single HTTPS EnAIble origin and configure `ENAIBLE_URL` to
   exactly that origin, without a trailing slash.
2. In [WorkflowMax's developer portal](https://developer.workflowmax.com),
   register an application. Set its exact redirect URI to
   `https://YOUR-ENAIBLE-DOMAIN/api/workflowmax/callback`. Save its client ID and
   client secret privately. The person connecting must have WorkflowMax's
   **Authorize 3rd Party Full Access** privilege. See the
   [provider's OAuth guide](https://support.workflowmax.com/hc/en-us/articles/28754786654233-API-authentication).
3. In Google Cloud, select a **dedicated project** for these secrets, enable
   the Secret Manager API and billing, and give the service account used by
   EnAIble a custom IAM role at that project with
   `secretmanager.secrets.create`, `secretmanager.versions.add` and
   `secretmanager.versions.access`. Project-level access applies to every
   secret in that project, which is why a dedicated project is recommended.
   The integration creates one secret per EnAIble tenant. EnAIble uses its
   existing `GOOGLE_CLIENT_EMAIL` and `GOOGLE_PRIVATE_KEY` service-account
   configuration (or application-default credentials if neither is set);
   do not create or upload a new key if the existing identity can be used.
4. In the EnAIble Vercel project's server-side environment variables, set
   `WORKFLOWMAX_CLIENT_ID`, `WORKFLOWMAX_CLIENT_SECRET`, and
   `WORKFLOWMAX_SECRET_PROJECT_ID` to the values above. Keep the existing
   Google/Firestore and EnAIble session settings. Redeploy after changing
   variables. Never prefix credentials with `NEXT_PUBLIC_` or paste them in chat.
5. In WorkflowMax, find the organisation's account ID (a UUID). The provider
   says this appears in the URL when signed in; see
   [About your account](https://support.workflowmax.com/hc/en-us/articles/24773489248665-About-your-account).
   Do not paste an access token into a third-party decoder.
6. Sign in to EnAIble as an owner or administrator and select the organisation.
   Open **Organisation settings → Connect WorkflowMax**, enter the WorkflowMax
   account ID, then click **Connect WorkflowMax**. Sign in to WorkflowMax and
   grant consent. EnAIble verifies the account via WorkflowMax before saving
   the connection. Reconnecting replaces the prior connection immediately.
7. For Copilot reads, open **Organisation settings → Connect Copilot**, check
   **Also allow this token to read the connected WorkflowMax organisation**,
   and create a 15-minute connection token. Start the remote organisation MCP
   server using `.vscode/mcp.json` as described in `packages/mcp/README.md`.
   Ask Copilot to list a small page of clients and verify that it calls
   `workflowmax_list`. Existing MCP tokens do not gain this permission.

The server stores access and rotating refresh tokens in tenant-bound Secret
Manager versions, not Firestore or browser storage. Each request checks current
EnAIble organisation membership. Refreshes are serialized; if a refresh or
save has an uncertain outcome, the connection requires a manual reconnect,
not an automatic retry. WorkflowMax refresh tokens expire after 60 days;
reconnect if necessary.

**Disconnect only stops new EnAIble reads**; it does not revoke the provider
grant, cancel in-flight calls, or remove old Secret Manager versions. Revoke
the application in WorkflowMax and have a cloud administrator remove retained
versions after verifying they are no longer in use. Expired and superseded
versions have no automated cleanup and can accumulate; establish retention
and incident procedures before production use. Provider responses are untrusted
and may contain sensitive personal or financial data.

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

Select an organisation and open **Workout agent**. An active subscription
or the configured free test grant is required to make changes, approve a
draft or generate workouts. Existing exercises, drafts and logs remain
readable without one. An owner or administrator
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

## Agent subscriptions and Stripe setup

The implemented agent catalogue is server code (`lib/agent-catalogue.ts`),
not user-editable Firestore data: currently only `workout-builder` exists.
Each organisation has at most one checkout record per agent at
`enaible_tenants/{tenantId}/enaible_agent_subscriptions/{agentId}`, with both IDs in the
record. Logs and workout records also carry their agent ID. This is a
document-reference model rather than a relational database: Firestore does not
enforce foreign keys, so server validation checks every relationship.

1. In Stripe **test mode**, create a product for the workout builder and an
   active recurring price of **GBP £5.00 every month**. Copy its `price_...`
   ID. The server checks its currency, amount and interval before Checkout.
2. Obtain a test-mode Stripe secret key (`sk_test_...`) and keep it private.
   In a local PowerShell session with Node and monorepo dependencies installed,
   set `$env:ENAIBLE_STRIPE_SECRET_KEY = "<your test secret key>"`, then run
   `node apps\enaible\scripts\create-billing-portal.cjs` from the repository
   root. Copy the printed `bpc_...` configuration ID. The script creates a
   new Stripe configuration each time, so run it once per environment. It
   enables payment-method updates and cancellation at period end, and disables
   plan and quantity changes. Never share the secret key in chat or commit it.
3. Configure the EnAIble deployment's server environment:
   `ENAIBLE_STRIPE_SECRET_KEY`, `ENAIBLE_WORKOUT_STRIPE_PRICE_ID`,
   `ENAIBLE_STRIPE_PORTAL_CONFIGURATION_ID`, and `ENAIBLE_URL` (the public
   HTTPS origin, without a path). These must all be from the same Stripe
   account and mode. Local development may use `http://localhost:3003`.
4. To grant Iron Acre Gym free testing access to all implemented agents, sign
   in, select that exact organisation, and copy its **Organisation ID** from
   Organisation settings. Set `ENAIBLE_FREE_TEST_TENANT_ID` to that exact ID
   in EnAIble's server environment, then restart or redeploy. An organisation
   name is not accepted. The grant is not enabled until this is configured.
   It bypasses EnAIble payment checks but does **not** cancel an existing
   Stripe subscription: cancel any such subscription separately to stop charges.
5. In a different organisation, have its owner open **Workout agent**, choose
   **Subscribe**, and complete Stripe test Checkout. Use a Stripe test card
   such as `4242 4242 4242 4242`, a future expiry and any test CVC. Return to
   the agent and confirm the status is active and generation is available.
   Use **Manage billing** to update the card or cancel at period end. Check a
   failed payment or completed cancellation leaves existing data readable but
   blocks changes. Do not use real card details in test mode.
6. Only after test-mode verification, create a separate live product, monthly
   price and portal configuration. Repeat step 2 with a live key and append
   `--live` to the script command. Configure the live values in the production
   environment and verify a controlled real payment and cancellation.

Only owners can open Checkout or the billing portal. Stripe is queried on
every paid-agent write or run; active and trialing subscriptions are allowed,
while past-due, unpaid, paused, cancelled and other states are read-only.
Cancellation at period end remains active until Stripe ends it. No webhook is
required for entitlement updates, but a Stripe outage blocks paid writes and
runs until Stripe is reachable; existing read APIs remain available. A
subscription change does not cancel a request already in flight.

Checkout attempts are reserved transactionally and use a Stripe idempotency
key. If a checkout could not be recorded and remains uncertain for 23 hours,
the app stops retries to avoid duplicate charges. An operator must inspect
Stripe and the tenant record before repair; do not delete the record blindly.
Existing subscription records also prevent organisation archiving, even after
cancellation; a safe administrative resolution flow is not implemented.

## Agent builder drafts

Owners and administrators can open **Agent builder** from the dashboard to
create, edit and delete up to 50 organisation-scoped drafts. Names,
descriptions and instructions are stored in Firestore; changes are guarded
against stale revisions and recorded in a metadata-only audit. The active
organisation is resolved server-side, and changing organisation in another
tab requires reloading the builder.

The builder previews deterministic `agent/agent.ts`, `agent/instructions.md`
and `agent/channels/eve.ts` files from the current form, including unsaved
changes. Copy each file for review; the builder does not create files, run
code, call an AI model or deploy an agent. The template fixes the model to
`google/gemini-2.5-flash`, disables default tools and denies session
requests until an application authenticator is deliberately configured. Eve's
health endpoint remains public. User
text is included only in the instructions file. Review instructions and all
authentication, tool and data-access choices before any deployment.

Drafts are not runnable Eve agents. Tools, knowledge, model selection,
workflows, publishing and customer-data processing are not connected. Do not
put secrets or customer data in draft fields. This feature has not been
verified against a deployed Firestore database.

## Organisation members

The organisation creator is its owner. Owners and administrators can create
one-time invitation links and manage other non-owner members from organisation
settings. Share links privately; they expire after seven days. Acceptance
requires a fresh Google sign-in with the exact invited, Google-verified email.
The link contains a secret, is shown only once and can be revoked. Opening it
in the same browser tab keeps it in session storage during Google sign-in.
Expired links remain visible until revoked. Invites issued by someone who is
no longer an owner or administrator cannot be accepted.

Administrators can grant administrator, operator, approver or read-only roles;
they cannot create another owner or change their own membership. Read-only
currently has no invoice or workout data access. Operators can read workout
drafts; approvers can also publish them. Invoice access is limited to owners
and administrators. Ownership transfer, MFA enforcement and account recovery
are not implemented. The current limit is 100 members, 100 pending invitations
and 50 invitation creations per tenant per UTC day. Ensure `ENAIBLE_URL` is
the exact browser origin, without a trailing slash. This flow has not been
verified against deployed Google OAuth and Firestore.

## Invoice processing pilot

An isolated PaddleOCR prototype is documented in `apps/enaible-ocr/README.md`.
It is for synthetic local tests only and is not connected to this pilot.

Owners can activate a free invoice-agent subscription from the dashboard.
Owners and administrators can configure the company name, default currency and
invoice reference label. These preferences affect the review screen only;
the reference label does not change validation or exported column names.
There is no subscription cancellation UI yet. Subscription and setup do not
grant access to pilot writes or customer Eve sessions.

The invoice pilot is for owner/administrator use only; there are no driver
accounts or invitations. It is not a full production invoice or accounting
system. To enable pilot writes for the exact Iron Acre test organisation, set
`ENAIBLE_FREE_TEST_TENANT_ID` as described above; paid invoice plans and
pricing are not implemented. Other organisations can read and delete their
existing records, but cannot create, edit or approve them. Users must select
their organisation and have a currently persisted owner or administrator
membership; no client-supplied tenant ID is accepted.

1. Select the organisation and open **Invoice processing pilot**. Select a
   CSV, single-sheet XLSX or text-based PDF. Files are read in the browser,
   not uploaded or saved. CSV/XLSX is limited to 2 MB, a header, 250 rows and
   40 columns; XLSX compressed and expanded entries are bounded. Formulas
   and complex cell types are rejected, not executed. PDFs use the bounded
   text extraction described above; scanned PDFs and OCR are unsupported.
2. For a spreadsheet, choose a row and map its columns to the review form.
   Repeat one row at a time; each row is treated as one invoice, not a line
   item. For a PDF, copy values from the extracted text. Enter or correct
   the driver, reference, date, currency, total and optional details. Dates
   must be `YYYY-MM-DD`; amounts must use a decimal point and no symbols or
   thousands separators. Only GBP, EUR and USD are supported.
   Optionally, when AI is enabled, review and edit the displayed text to
   remove unnecessary personal data, then explicitly confirm sending it to
   Google Gemini. For spreadsheets it starts with the selected row and headers;
   for PDFs it starts with all extracted text. Input is limited to 20,000
   characters. Review the suggestions and their quoted evidence, then choose
   whether to copy them into a new review. This does not save or approve them.
   Unsupported suggestions are omitted. An exact source match cannot establish
   that a value is the right invoice field or that it is accurate.
3. Save a draft, check it against the original and approve it explicitly.
   Drafts are editable; approved records are immutable. Duplicate driver
   and invoice-reference pairs are rejected per organisation. Deleting a
   record is available even when pilot writes are disabled, but cannot recall
   copies already exported.
4. The dashboard counts submissions by record creation time in UTC, including
   drafts, and totals approved invoices submitted in the current month by
   currency. It does not show real driver submission activity: a manager
   enters the driver name. Download the approved CSV and send it manually;
   no data is sent to DHL or another recipient by the application.

`enaible_tenants/{tenantId}/enaible_invoice_agent_invoices` stores the reviewed
fields, submitter ID and approval metadata. A tenant-scoped reference index,
counter and audit events record metadata without invoice content. Audit events
do not include CSV downloads. User-entered details and invoice records may
contain personal data; Firestore uses the configured GCP project and its
access controls and encryption at rest. Downloaded files are outside EnAIble's
control. Do not enter bank details or secrets into the free-text field.

AI extraction is disabled by default. To enable it for the configured pilot
organisation, obtain a Gemini Developer API key from Google AI Studio, set
server-only `GEMINI_API_KEY` and `ENAIBLE_INVOICE_GEMINI_ENABLED=true` in the
EnAIble deployment's environment settings, and redeploy. Never use a
`NEXT_PUBLIC_` prefix for the key.
This uses the **Gemini Developer API**, not a private Vertex AI deployment.
The selected text and generated response are processed by Google. Review
applicable Google terms, retention, location, access and data-protection
obligations and obtain necessary organisational approval before enabling it.
Do not assume zero retention or any specific training or residency policy.
The server validates input and model output with Zod, requires literal source
evidence for suggestions, limits each pilot tenant to 20 attempts per UTC day
(including failures), and records metadata-only agent execution/runtime logs.
The attempt limit is not a provider spending cap; review provider quotas and
billing separately.
Source text, prompts and model responses are not deliberately stored in
Firestore or application logs, but review hosting and provider logging and
retention independently. Provider failures or malformed output do not save
an invoice; always check every suggestion against the original.

There is no OCR, mailbox monitoring, automatic email, external
spreadsheet sync, driver portal, VAT reconciliation, line-item accounting,
retention automation, MFA or data export/deletion workflow for whole accounts.
Future mailbox monitoring is intended to use MCP and is not implemented.
Approved invoice deletion removes the live Firestore record and reference
index, not backups, previously downloaded CSVs or metadata-only audit events.
The installed ExcelJS dependency has a moderate transitive `uuid` advisory
reported by npm audit; dependency review and remediation remain outstanding.
Review appropriate access, retention, backups and data-protection obligations
before real personal data is used. Stripe billing, Firestore isolation and the
invoice pilot have not been verified against production systems.

## Eve integration: experimental foundation

The pinned Eve agent is a **synthetic-data-only foundation**, not an integration
with the invoice or workout agents. It has a `sum_amounts` example and an
opt-in Code Mode demo; there are no default shell, filesystem or web tools.
The Next.js integration is disabled
by default. Eve may persist conversation/workflow state and emit traces; review
its configured storage, telemetry, retention and model-provider terms. The
existing invoice and workout flows still use their current Gemini calls.

To run a local agent in PowerShell:

1. Install Node.js 26.x. From the repository root run `npm install`.
2. Obtain access to Vercel AI Gateway and choose a model whose data terms and
   costs are suitable. The scaffold uses `google/gemini-2.5-flash` through AI
   Gateway, not the existing Gemini Developer API key.
3. In a private local terminal, from the repository root, run:

   ```powershell
   $env:ENAIBLE_EVE_LOCAL_DEV = "true"
   npm run eve:dev --workspace @pt/enaible
   ```

4. In Eve's terminal UI, use `/login` and select a Vercel account or AI Gateway
   API key. Follow the prompts without placing credentials in source files.
   Ask: `Add 1250 and 340 pence using the example tool.` The expected result
   is 1590 pence. Only use invented data.
5. Edit `agent\instructions.md` for the agent's purpose, `agent\agent.ts` for
   model settings, and `agent\tools\sum_amounts.ts` as a typed-tool example.
   Eve reloads changes during development. Review and test each tool; tools run
   with server privileges and must not trust a model-supplied tenant ID.

`eve:dev` binds to loopback and disables Eve's default development extensions,
including self-modification. The opt-in `localDev()` authenticator is for a
single trusted developer only: other local processes can reach it. Never use it
on a shared development server or expose it through a tunnel or proxy. The
opt-in does not grant production access; the default production channel rejects
sessions. Do not use real customer data, deploy this as an accessible agent, or
treat local access as customer authentication. The Next.js Eve integration
cannot be enabled at the same time as the local-development opt-in.

To inspect or build the agent, run `npm run eve:info --workspace @pt/enaible`
or `npm run eve:build --workspace @pt/enaible`. If a corporate proxy blocks
model access or the AI Gateway catalog, use an approved network or trust
configuration; do not disable TLS verification. Model calls require working
provider credentials and network access. The scaffold has not been validated
against a live model.

Before customer integration, implement and test NextAuth-based route
and session ownership against the deployed environment. A separate experimental
`/eve/v1/enaible/` channel can be enabled with `ENAIBLE_EVE_TENANT_DEMO=true`;
it only accepts structured synthetic amounts. It validates the EnAIble NextAuth
cookie, signed active-tenant cookie and persisted owner/admin membership on each
request, checks tenant/user ownership, and caps each tenant at 20 session
creations and 20 turn attempts per UTC day. POST requests require `Origin` to
match `ENAIBLE_URL` exactly. It is off by default and has no customer UI;
the default Eve session routes remain closed in production. It is not approved
for invoice data or for public production use. Deployed identity, Firestore,
AI Gateway, session revocation, retention and telemetry still need verification.
There is no automated cleanup of demo session or quota records.

### Synthetic Code Mode prototype

Code Mode is a way for a model to compose operations in code; it is not a
replacement for the MCP protocol. This opt-in prototype uses Eve's Vercel
Sandbox for generated JavaScript with only synthetic amount operations. It
does not connect to either existing MCP endpoint or customer data. Existing
MCP clients and the workout agent's MCP knowledge search are unchanged.

The prototype requires `ENAIBLE_EVE_ENABLED=true`,
`ENAIBLE_EVE_TENANT_DEMO=true` and `ENAIBLE_EVE_CODE_MODE_DEMO=true`, plus
Vercel Sandbox and AI Gateway access. It can incur charges. The feature is
disabled by default; leave it off for shared or customer use until deployed
authentication, Firestore, sandbox execution, isolation and cleanup are
verified. Local Eve development authentication cannot use this tool.

With an authenticated owner/admin demo session, POST
`{"amountsPence":[1250,340]}` to
`/eve/v1/enaible/sessions/{id}/code-amounts` and read the existing session
events endpoint. The intended result is `{"totalPence":1590}`. Inputs are
numbers only; never use real financial or personal information.

The sandbox starts with a deny-all network policy, reasserts it before
execution and is deleted afterward. The tool bounds code, output, runtime and
daily tenant attempts, rechecks membership and independently verifies the
result. These controls are not yet verified against a live sandbox; deletion
failure is an error and may require operator cleanup. Eve can persist code,
turns and traces, and sandbox residency and retention remain unverified.
Real MCP composition needs a separately designed capability bridge,
server-side authorisation and human approval for consequential actions.

To implement a new Eve agent, define its model and disable unneeded default
tools in `agent/agent.ts`, specify its limited purpose in
`agent/instructions.md`, and add Zod-validated tools under `agent/tools/`.
Tools execute on the server: derive the tenant from verified session context,
recheck current membership and permissions inside each product tool, and never
accept a model-supplied tenant ID. Use allowlisted MCP connections and
tenant-scoped retrieval only where needed; untrusted retrieved content must not
grant permissions or bypass human approval. Test each tool and its denial
cases with synthetic data before connecting a customer workflow.

Add authorised product tools, approvals, audit and data-retention controls,
then connect the invoice workflow through trusted services. Route authentication
alone does not authorise access to an Eve session. Private uploads, background
jobs, invoice batches and reports, and the marketing agent are not implemented.

## Current limitations

- Google OAuth sign-in and organisation membership invitations are supported;
  email/password login, MFA enforcement and ownership transfer are not.
- Email currently supports tenant-authored plain-text templates only. It has
  no attachments, HTML templates, unsubscribe workflow, per-recipient consent
  tracking, send-history UI or provider webhook handling.
- The email API's daily cap is per key; broader rate limiting, abuse controls,
  retention policies and production deployment configuration remain
  outstanding.
- The workout agent has no configurable
  model or agent builder, exercise editing, equipment inventory/quantity
  checks, workout editing, Iron Acre history import or automated safety assessment.
  Logs have no retention policy, token/cost tracking or timeout reconciliation.
  Dashboard activity is based on bounded stored execution records, not live
  health monitoring. Other workflows remain unimplemented.
- Archiving prevents subsequent access but does not cancel an email or model
  or knowledge retrieval request already in flight; stop clients and let requests finish first if
  immediate cessation is required.
