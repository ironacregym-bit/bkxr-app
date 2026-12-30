# Architecture

## Repository

The repository is an npm-workspaces/Turborepo monorepo containing four
applications:

- `apps/iron-acre-web`: the public Iron Acre marketing and lead-capture site,
  including local service pages for outdoor gym training, functional strength,
  boxing, online coaching, prices/times and a seven-day starter workout.
- `apps/iron-acre-app`: the gym/member application, currently using the
  Next.js Pages Router and NextAuth.
- `apps/site-builder`: the SiteBuilder application.
- `apps/enaible`: the new, separate EnAIble platform application.

The existing stack includes Next.js, React, TypeScript 5, GCP Firestore,
and shared packages under `packages/`. Existing reusable infrastructure
includes the Firebase package and the email engine; the app styling work uses
Tailwind and existing shadcn-style primitives. EnAIble uses the same framework
and GCP Firestore project as SiteBuilder, but has its own NextAuth session and
tenant model; it does not use Firebase Authentication.

`packages/workflowmax` is a server-only WorkflowMax v2 OAuth and read client.
EnAIble's customer dashboard surfaces tasks and access-enabled agents, with a
marketplace for the workout agent and a guided WorkflowMax connection screen.
Platform administrator grants are restricted to server-configured EnAIble user
IDs who also hold manager membership in the active tenant; grant records and
audit events carry the tenant ID. Grants supplement rather than cancel Stripe
subscriptions. Agent run status is based on bounded stored records, not a live
scheduler. The invoice agent remains a separate subscribed pilot.
Dashboard analytics query tenant- and agent-filtered execution records over a
bounded UTC date range. Current tenant-owned savings assumptions produce gross
labour estimates for successful runs; they are not actual savings and are
applied retrospectively. Financial assumptions and monetary totals are
restricted to organisation owners and administrators. Queries require the
execution composite index in `firestore.indexes.json`.
EnAIble owners and administrators can connect one WorkflowMax account per
organisation using session-bound, one-time OAuth state. Provider tokens are
stored in Google Secret Manager, with tenant-bound references in Firestore.
Reads recheck persisted membership; rotating refresh tokens are serialized and
uncertain outcomes require reconnection. Remote MCP access requires a separate
WorkflowMax-read opt-in when creating the organisation MCP token. This path has
not been verified against a live provider or Secret Manager. Token cleanup,
scoped unattended automation identities and separately approved mutations
remain unimplemented.

GitHub Actions CI checks SiteBuilder and the Iron Acre public website on pull
requests to `main` and pushes to `main`. Vercel Git integration is the
intended deployment path for those two apps; each needs its own Vercel project
rooted at its `apps/` directory. CI does not contain production credentials
or perform production deployments. See `CI_CD.md` for project and release
setup.

## Reuse boundaries and conflicts

- The gym app currently uses NextAuth. Its authentication and roles are not
  reused for EnAIble because EnAIble has its own tenant membership model.
- SiteBuilder has its own NextAuth configuration, cookie names, and redirect
  policy; it does not import the gym app's auth callbacks. EnAIble follows the
  same Google OAuth and GCP service-account pattern but uses a custom adapter
  with isolated `enaible_users` and `enaible_accounts` collections and its own
  tenant authorization model.
- SiteBuilder custom domains are stored as tenant-scoped Firestore host
  mappings. The server provisions domains through the Vercel Projects API,
  requires both a per-site DNS TXT ownership challenge and Vercel verification
  before activation, and resolves custom-host mappings server-side.
  `VERCEL_ACCESS_TOKEN` (or `VERCEL_TOKEN`), `VERCEL_PROJECT_ID`, and optional
  `VERCEL_TEAM_ID` are server-only deployment settings. SiteBuilder displays
  the recommended DNS targets and ownership-verification records; customers
  still need to configure those records at their DNS provider.
  `SITEBUILDER_HOSTS_JSON` remains a compatibility path for existing domains;
  new domains do not require environment-variable edits. Domain management is
  limited to authenticated users who are persisted site owners or editors.
  Site creation and dashboard access remain restricted to persisted
  SiteBuilder/admin permissions; arbitrary sign-ups are not enabled.
- The gym app's original workout builder remains in place. EnAIble provides a
  separate workout-agent implementation using tenant-scoped catalogues,
  drafts and logs; it does not automatically import or publish gym data.
- The shared Firebase package exposes Firestore client functionality through
  its main barrel. EnAIble imports the server-only Admin SDK through a
  separate alias to access GCP Firestore; this does not enable Firebase
  Authentication. Ordinary package consumers do not eagerly initialize Admin.
- No browser Firestore usage was found in the current applications; the new
  root rules explicitly deny browser Firestore access. Existing server-side
  Firebase Admin access remains unaffected.

## Iron Acre food catalogue

The gym app's `foods` collection is a deliberately shared, global catalogue,
not a tenant-owned collection. Only a signed-in administrator can import JSON
into it. Imports
are validated and limited to 500 foods in one atomic batch, with deterministic
`catalog-` document IDs that do not overwrite existing barcode documents.
Reimporting the same codes replaces those catalogue entries; it does not
delete other foods. Catalogue entries provide kcal and grams of protein,
carbohydrate and fat per 100 g. Invalid, missing or trace values are not
converted to zero.

The downloadable starter file is a curated selection, not a verified top-500
ranking. It is adapted from [CoFID 2021](https://www.gov.uk/government/publications/composition-of-foods-integrated-dataset-cofid),
Public Health England, Crown copyright, under the
[Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
The generator excludes missing/trace nutrient values and ambiguous duplicate
source codes; consequently some common foods, including plain eggs, are absent.
Values are not current branded-product labels. To regenerate, install
`openpyxl`, download the official 2021 spreadsheet, and run
`python apps/iron-acre-app/scripts/build-cofid-catalog.py <spreadsheet.xlsx> apps/iron-acre-app/public/uk-foods-cofid-2021.json`.
An administrator must import the file; it is not seeded automatically.

Food search merges local results with UK Open Food Facts results and caches
successful searches in the server process. A search no longer writes external
products to Firestore. Products lacking kcal or complete macronutrients are
omitted rather than substituting zero or interpreting kJ as kcal. A warm
instance or intermediary may show cached results for up to an hour after an
import. This is separate from the existing barcode catalogue.

## Iron Acre coach workspace (Stage 1)

Admin routes (except `/admin/viewer`) use a shared shell in `components/coach`
with a sidebar, mobile drawer and shadcn primitives. All tools, Clients,
Library, Inbox and Community support light and dark themes: they follow the
device by default and offer a switch. Other pages remain dark-only.

Themed pages are marked with `data-ui="coach"`. `postcss-legacy-scope.js`
excludes them from the legacy global stylesheets, so those styles stay in
effect elsewhere without overriding the new tokens.

`GET /api/admin/clients` requires an admin tenant context, lists only users
with a membership in that tenant (scanning at most 500 users) and returns
recorded session and programme counts. It does not compute adherence. Legacy
completions without `tenantId` are still counted for tenant members.

The client detail page (`/admin/members/[email]`, components in
`components/coach/client`) is themed and offers programme and workout
assignment, check-in creation, progress charts and paged activity tabs. Its
read APIs are administrator-only but still query by email rather than tenant.
The workout and programme builders still use the previous layout.

## Iron Acre member experience

The member home prioritises the current workout and food diary while retaining
classes, bookings, habits, strength and notification controls. Admin navigation
offers quick actions and local tool search. The gym workout builder retains the
existing save and assignment workflows, with optional scheduling and grouped
exercise sections. Training, nutrition overview and diary, progress, booking
and More have refreshed page introductions, and the shared legacy tiles and
primary buttons use the same palette. More links to the existing check-in
route and shows the admin entry to gym staff. Shared legacy cards and buttons
and gym workout exercise panels have also been aligned with the palette.
The food diary uses warm-orange progress accents and reports failed diary
loads and writes instead of treating them as empty or successful. Diary dates
are selected using the device's local calendar date.
Check-in, onboarding, exercise library, freestyle, recipes, shopping lists,
supplements, public booking, and admin members, workouts, sessions, programs
and recipes have updated interfaces. These screens use Tailwind and existing
shadcn-style primitives alongside legacy components. Many individual member
and admin workflows still have bespoke layouts and have not been fully
redesigned or visually verified. This UI work does not add offline support.

The profile and legacy profile-update APIs accept only validated, member-editable
fields for the authenticated account. User upserts and completion-history reads
are also bound to the session identity. Legacy join-by-code and self-join
endpoints now return 410; onboarding stores gym selection as a preference and
does not assign a programme. Existing role and membership records may have been
modified through earlier insecure routes. Audit the live application's
authorization, roles and data urgently; other legacy routes remain unaudited.

Selected completion, benchmark, check-in and class reads now validate inputs
and bind the requested user to the session; trusted administrators can also
read member check-in series. Nutrition diary date and entry IDs are validated
before use in Firestore paths. These legacy collections are still keyed or
filtered by email, not tenant-scoped, and need an explicit migration. Booking
checkout return URLs use the server-configured `NEXTAUTH_URL`; checkout now
requires the signed-in booking owner. Guest booking is disabled pending a
secure guest capability design; the public timetable remains visible.
Do not treat these changes as a complete API security audit.

Workout detail, workout listing and weekly workout reads now resolve the
signed-in identity through a persisted Iron Acre membership and require a
matching `tenantId`. Private workouts are visible only to their owner,
explicit assignees or trusted staff. New workouts and their rounds and items
carry the tenant ID; editing checks the existing workout tenant. Untagged or
foreign workouts are not shown by these paths, including to staff. Existing
records are not automatically relabelled: their provenance and ownership
must be verified before an explicit migration. Recurring workout assignments
created by staff require a verified member identity and tenant-owned workout;
private workout access and the assignment are written in one transaction.
The home recurring-assignment query excludes untagged records. The AI recent
workouts tool reads only global, tenant-tagged workouts and excludes ownership
metadata. Other legacy paths and
collections, including completion and progress reads, are not yet isolated
and may still expose untagged records; do not treat this as full isolation.
The new workout queries need the indexes in `firestore.indexes.json` merged
with the live index configuration before deployment.

The shared `packages/mcp` tools provide a scoped EnAIble membership adapter
through a local stdio server and an EnAIble Streamable HTTP endpoint. A signed-in organisation owner
or administrator issues a 15-minute connection token; the API rechecks
membership for each call. Membership changes are proposals requiring separate
browser approval and reuse the existing invitation and membership services.
It does not expose general Firestore, Iron Acre workout data or bulk deletion.
Remote MCP access, browser approval and live Firestore have not been verified
against a deployed EnAIble instance. Expired MCP records currently have no
automated retention cleanup.

Gym API middleware requires a valid NextAuth JWT session by default and checks
administrator access for administrator paths and shared catalogue writes (the
middleware sees the token's role; API handlers re-read it from Firestore). The public timetable, NextAuth endpoints, signature-verified Stripe
webhook and explicitly enumerated secret-checked jobs and notification emitter
are exceptions. These exceptions retain their own handler checks. Configure
the same `NEXTAUTH_SECRET` for NextAuth and middleware in every environment.
The middleware does not replace per-record ownership or tenant checks; several
legacy routes still need those checks and data migrations.

A signed-in user is an administrator when `users/{lowercase email}.role` is
exactly `admin`, or their email is listed in the server's comma-separated
`IRON_ACRE_ADMIN_EMAILS` (the bootstrap; empty by default). The role is read
from Firestore on each server session lookup, and no API lets a user set it.
`permissions` and legacy `gym` roles grant nothing. Because earlier insecure
routes may have written roles, audit every existing `role: "admin"` record
before deploying. Google sign-in requires a verified email claim; email-link
sign-in remains available where configured. Provider access tokens are not
returned in sessions. The new community features use
the server-fixed `iron-acre` tenant and separate `community_memberships` records:
signed-in users request access and allowlisted admins approve or revoke it.
Existing `users` membership fields are not imported as proof of approval.
Community approval does **not** establish or change legacy gym billing, class
entitlements, gym assignments or programme assignments; those need a separate
audited membership migration.

Signed-in users can exchange messages with the shared coaching inbox without
staff approval. Conversations are keyed to the authenticated user; an
identity record is created on the first message, and the tenant and identity
are checked server-side, including inside the send transaction. Only
allowlisted staff can read, start or respond to conversations for identities
already recorded in this tenant, including those without an existing message.
Messages carry the tenant ID and never expose sender email to the recipient.
Message creation and generic in-app notifications are atomic; push is
best-effort and requires existing subscription configuration. The inbox polls
every 15 seconds. There is no message retention policy or delivery retry queue.

The Rewards layout is visible without signing in; access to personal scores and
the leaderboard requires a session, but not community approval. Rewards count
distinct London-calendar workout days in tenant-tagged records, with current
and best streaks and a six-month history. Legacy untagged history is deliberately
excluded until audited. The leaderboard publishes only an opted-in display name
and monthly aggregate to signed-in users under a random identifier, not private
workout records. Leaving deletes the published entry; membership approval and
rejection do not change leaderboard participation. A preference or chat
identity record can exist without a community membership request and is not
shown in the staff membership queue.
Scores are self-reported, not anti-cheat verified; leaderboard snapshots refresh
when the member opens Rewards or explicitly refreshes, so rankings can be stale.
Scoring currently reads the member's matching completion history each time and
has not been load-tested.

The Iron Acre dashboard lives at `/`; the former `/iron-acre` dashboard URL
redirects to it, while nested routes such as `/iron-acre/strength` remain.
Signed-out visitors to the home page are directed to registration.
The obsolete `/admin/users` page redirects to `/admin/members`, and the former
duplicate `/api/recipe/list` endpoint redirects to `/api/recipes/list`.
Unreferenced diagnostic email and Gemini endpoints have been removed.
The home dashboard links to rewards with the user's current streak and monthly
workout-day count. Progress supports custom date ranges and saved selections
from the tracked strength catalogue. Strength charts show recorded daily
results in the selected range, not just personal records; empty ranges stay
empty. The existing progress overview still reads legacy email-scoped check-in,
completion and strength records and is not fully tenant-migrated. Training
blocks with flexible dates, activities, coach recommendations and member or
coach assignment have not yet been implemented.

Deployments must provision the indexes described in `firestore.indexes.json`
before using chat or rewards. Inventory and merge any existing live indexes
before deploying index configuration, to avoid removing unmanaged indexes.
The new paths and indexes have not yet been verified against live Firestore.

The legacy AI-agent endpoints and workout generation/publication endpoints
require an allowlisted administrator. Generated workout structures are validated
before saving and again on publication; publication requires an explicit
administrator action and is transactional. This does not certify the clinical
or exercise safety of model output: the coach must review it. Scheduled task
endpoints deny requests when `CRON_KEY` is unset or blank. Notification event
emission requires an allowlisted administrator or the internal `CRON_KEY`.
Internal notification callers use the configured server origin and do not
follow redirects; set `NEXTAUTH_URL` and `CRON_KEY` on the server and verify
notification delivery after deployment. Existing notification and membership
data still require an authorization and tenant-isolation audit. The legacy
`USE_NOTIFY_API=1` option sends an incompatible payload and is not supported
until its integration is corrected; use the default direct notification path.

The workout viewer waits for the selected-day completion lookup before allowing
set entry or saving, and surfaces lookup failures for retry. This is a
client-side safeguard, not an idempotency guarantee: concurrent sessions can
still create duplicates. New completions still use the server's current time
rather than the date selected in the viewer, and the lookup uses the server's
day boundaries. Exercise-card notes are temporary and are not saved.
Shopping-list details distinguish loading, missing lists and request failures
from an empty list.

Push setup uses a single shared client state and requests browser permission
only after a member chooses to enable it. Existing browser subscriptions are
checked against the signed-in user's server record; matching devices are not
re-registered on every visit. Endpoint ownership is indexed by a hash and
registration is transactional, so an indexed endpoint cannot be claimed by a
different account. Legacy, unindexed browser subscriptions must be re-enabled
once and are replaced rather than silently assigned to another account. Signing
out disconnects this browser's subscription; another sign-in can enable it
again automatically when saved consent and browser support allow it, otherwise
the member can retry without another browser permission prompt if permission
remains granted. The legacy subscription document retains at most ten devices.
Invalid push endpoints are pruned without overwriting concurrent changes.

The install and notification prompts do not overlap. Install dismissal is
remembered for 14 days; notification dismissal is remembered for that member
on the device, with manual re-enablement in the notification panel. iPhone and
iPad users must add the app to their home screen and open it there for web
push. Push requires HTTPS, configured VAPID keys and browser permission.
Installation does not provide offline viewing or logging. Existing legacy
subscriptions on devices that have not yet returned are not automatically
migrated, and delivery and device-specific Safari behaviour require live
verification.

## EnAIble foundation (Phase 1)

- **Frontend:** Next.js 16 Pages Router, React 19, TypeScript, Tailwind CSS and
  local shadcn-style UI primitives in `apps/enaible`.
- **Authentication:** Google OAuth through NextAuth with JWT-backed,
  HttpOnly sessions. No Firebase Authentication or app-managed passwords are
  used. User profiles live in `enaible_users/{uid}`; only the Google account
  identifier and provider metadata needed to resolve sign-ins are stored in
  `enaible_accounts`. OAuth access and refresh tokens are not persisted.
  Server APIs resolve the NextAuth session before reading user or tenant data.
- **Tenant context:** memberships are stored at
  `enaible_tenants/{tenantId}/members/{userId}`. An active organisation cookie is
  signed server-side and is accepted only when the authenticated user still
  has a valid membership record for that tenant.
- **Authorisation:** each tenant-scoped request resolves role from Firestore
  membership data. Browser-supplied tenant identifiers are never trusted
  without a membership lookup.
- **Persistence:** privileged application access uses the shared GCP
  Firestore database through the dedicated `@pt/firebase/admin` TypeScript
  alias and GCP service-account credentials. The shared `@pt/firebase` barrel
  does not eagerly initialize the Admin SDK.
- **Firestore rules:** client SDK access is denied globally. Server APIs use
  server credentials, which bypass those rules; tenant checks therefore
  remain mandatory in every server operation.
- **Organisation members:** owners and administrators can invite, revoke and
  manage non-owner members. Invitations use a random single-use token; only a
  hash is stored. A lookup index containing `tenantId` resolves the token
  before membership exists, then a transaction rechecks the tenant, invitation,
  inviter, current membership and a freshly verified Google email before
  creating a tenant-owned membership. Managers cannot assign owner or platform
  administrator roles, or change the owner's or their own membership. Links
  expire after seven days. The creator remains the sole owner for organisations
  created through this app; ownership transfer is not implemented. Existing
  inconsistent data requires separate audit or migration.
- **Agent builder drafts:** owners and administrators can create, edit and
  delete up to 50 draft definitions under
  `enaible_tenants/{tenantId}/agent_drafts`. API calls derive the tenant from
  the session and membership, recheck access in write transactions, and use
  revision checks to avoid overwriting concurrent changes. A client-supplied
  expected-organisation value is only a mismatch guard, never a tenant selector.
  Draft audit records contain metadata, not instructions. A deterministic
  browser-side preview generates Eve configuration, instructions and a
  channel denying session requests for manual review; user text is never interpolated into
  executable source. It does not write or deploy files. Drafts are not
  registered with or executed by Eve; model selection, tools, workflows,
  publishing and customer-data processing are not implemented.
- **Email:** `packages/email-engine` is the reusable SMTP sender and
  server-to-server client. EnAible hosts a tenant-scoped email API and
  stateless Streamable HTTP MCP endpoint. Apps and agents use per-tenant API
  keys; the tenant is derived from the stored credential, never from request
  input.
- **Approved sends:** owners and administrators create plain-text templates,
  which is the explicit human approval step for automated sends. API keys are
  limited to exact recipient domains and 20 send attempts per key per UTC day.
  The server stores only a hash of each API key, validates variables against
  template placeholders, uses idempotency records, and stores email request
  records beneath the tenant with `tenantId`. SMTP credentials and `EMAIL_FROM`
  remain server-only and shared globally by the EnAible service.
- **Knowledge foundation:** owners and administrators can add, delete and
  search bounded plain-text records beneath `enaible_tenants/{tenantId}/knowledge`.
  Text-based PDF extraction happens in a browser worker; only reviewed text
  is stored. Exercise JSON/CSV imports are previewed and atomically validated
  against the tenant catalogue cap.
  The server resolves tenant membership before accessing records and verifies
  each record's tenant metadata. Search is a bounded keyword match, not vector
  search; the workout agent retrieves excerpts through an in-process MCP
  client and server. A separate stateless MCP endpoint exposes only search,
  authenticated by revocable tenant-scoped read keys. Email API keys remain
  send-only and do not authorize knowledge access.
- **Workout agent:** owners and administrators manage tenant exercise
  catalogues and run Gemini with tenant knowledge and recent published workout
  summaries; outputs are Zod-validated and exercise IDs
  checked against the catalogue before a draft is saved. Authorised people
  approve and publish drafts within EnAIble. The API rechecks exercise
  references in a transaction and rejects duplicate publication. This does
  not verify exercise safety or equipment availability.
- **Agent subscriptions:** a code-owned catalogue identifies implemented
  agents; per-tenant `enaible_agent_subscriptions/{agentId}` records connect checkout attempts
  to the agent by ID. Stripe Checkout and its billing portal handle payment
  and cancellation. The server verifies the checkout, tenant/agent metadata,
  price and live Stripe subscription status on each paid write or run; no
  webhook cache is used. Reads remain available after expiry, and owners alone
  manage billing. A server-configured exact tenant ID grants free test access
  to implemented agents. It does not cancel Stripe subscriptions.
- **Agent logs:** execution records and runtime events live under the
  tenant in `enaible_agent_executions` and `enaible_agent_runtime_logs` and
  carry `tenantId`, `agentId` and `executionId`. Their logging helpers and
  read endpoint are not tied to the workout agent. They do not contain
  prompt text or output, and do not yet have retention or cost tracking.
- **Invoice pilot:** owner/admin membership gates tenant-scoped invoice
  records, reference indexes, counters and metadata-only audit records under
  `enaible_invoice_agent_*` subcollections. Files are parsed in the browser;
  mapped values are validated server-side and require manual approval before
  inclusion in an export. Pilot writes use the exact free-test tenant ID.
  Optional, disabled-by-default Gemini Developer API extraction sends explicitly
  confirmed source text to Google, checks the output schema and literal
  evidence, and requires separate manual application, draft saving and approval.
  A transactional per-tenant daily attempt limit and metadata-only
  agent-agnostic execution logs apply. Evidence matching does not establish
  semantic correctness. Paid invoice subscriptions and mailbox processing
  are not implemented; future mailbox access is intended to use MCP.
  Only authorised owners/admins may read or delete records.
  Organisations can activate a free invoice subscription and configure a
  company name, default currency and reference-field label in a tenant-owned
  settings record. This does not grant pilot processing access or replace the
  manual approval requirement. Owners activate subscriptions; owners and
  administrators can edit setup, with membership rechecked on writes.
- **OCR prototype:** `apps/enaible-ocr` is a standalone local command for
  synthetic PDF text recognition. It is not connected to the invoice pilot
  or a production service. Private uploads, malware scanning, tenant
  isolation, monthly quotas, job handling, notification and retention are
  not implemented.
- **Eve foundation:** EnAIble pins Eve 1.6.0 and requires Node 24 or newer.
  An optional Next.js integration is off by default. The synthetic-only agent
  has synthetic demonstration tools, no default tools, and denies all
  sessions except explicitly enabled loopback development via Eve's localDev
  authenticator. The development command disables default extensions. A
  separate, disabled-by-default synthetic amounts channel checks the NextAuth
  cookie and current tenant membership, binds each session to its creator and
  tenant in Firestore, and applies per-tenant daily session and turn caps.
  The built-in channel remains closed for production sessions. The synthetic
  channel accepts only structured numbers, not free text or files. It has not
  been verified against a deployed identity provider, Firestore or live
  model. There is no customer-facing Eve execution or migration of existing
  agents yet. Eve retains workflow/session state and may emit traces; privacy,
  storage and retention must be assessed before customer data is used.
- **Code Mode prototype:** an additional opt-in synthetic channel route asks
  Eve to generate JavaScript to compose two synthetic, in-sandbox amount
  operations. The tool checks the channel identity, rechecks tenant membership
  and caps attempts at ten per tenant per UTC day. It uses Vercel Sandbox with
  deny-all network policy, bounded input, output and execution time, verifies
  the numeric result independently, and requests sandbox deletion after each
  execution. This is not a bridge to MCP or tenant data, and existing MCP
  endpoints remain unchanged. Vercel Sandbox, its resource limits, cleanup,
  costs, residency and telemetry have not been verified in a live deployment.

## SiteBuilder payments

- Each SiteBuilder site can connect its owner's Stripe Express account using
  the platform's server-side `STRIPE_SECRET_KEY`. Connected account IDs and
  product configuration are stored with that site; secret keys and card
  details are never stored in Firestore or sent to the browser.
- Only the persisted site owner can connect Stripe or change payment products.
  Checkout resolves the public slug, enabled product, price and connected
  account from Firestore; browser input cannot select a price or recipient.
- Payments use direct Stripe Checkout sessions on the site's connected
  account. The initial implementation supports one-time products in GBP, EUR
  and USD. It does not include recurring subscriptions, order fulfillment,
  refunds, or an in-app order-management screen.
- `STRIPE_SECRET_KEY` must be configured on the SiteBuilder Vercel project.
  `SITEBUILDER_STRIPE_ACCOUNT_COUNTRY` optionally chooses the Connect account
  country and defaults to `GB`. Configure `NEXTAUTH_URL` and `SITEBUILDER_URL`
  to the canonical SiteBuilder origin and use a unique
  `SITEBUILDER_NEXTAUTH_SECRET`; do not reuse the Iron Acre Gym auth secret.
  Configure `SITEBUILDER_BASE_HOST`/`SITEBUILDER_BASE_HOSTS` for allowed hosted
  domains. The connected accounts need Stripe's
  `card_payments` capability enabled before products can be published.
- The checkout return page verifies the Stripe session against the connected
  account before displaying a successful payment confirmation.

## Tenant data

The current foundation creates `enaible_tenants/{tenantId}` and its `members` subcollection.
The global `enaible_users/{userId}` profile is identity data, not tenant-owned data.
Future tenant-owned agents, workflows, screens, executions, approvals,
documents, integrations, evaluation runs and audit records must live beneath
their tenant and include a matching `tenantId` field.

Existing records under `tenants` require an explicit offline copy before this
version is deployed; see `apps/enaible/README.md`. Owners can archive tenants
without deleting data; active session and email API access checks reject them.
Restoration and self-service cleanup of subscription records are not implemented.

## Email and MCP

- Each organisation manages API keys and approved templates beneath
  `enaible_tenants/{tenantId}/emailApiKeys` and
  `enaible_tenants/{tenantId}/emailTemplates`. Key-management APIs require a current
  authenticated owner/administrator membership. External requests authenticate
  with a high-entropy Bearer key whose stored hash is verified in constant
  time; the key's encoded tenant ID is only a lookup hint and must match the
  persisted tenant and key records.
- `POST /api/email/send` and `POST /api/mcp` share the same sending service.
  MCP exposes `send_approved_email`; it cannot supply arbitrary HTML, subject,
  or message body. The email text and subject come from an owner-approved
  tenant template, while variables are restricted to its declared placeholders.
- Recipient domains are exact-match allowlists attached to each key. The
  server caps each key at 20 send attempts per UTC day, including failed SMTP
  attempts, and uses an idempotency key to prevent repeated sends; failed or
  in-progress requests cannot be retried with that same key.
- Delivery is through the existing SMTP configuration with one service-wide
  `EMAIL_FROM` address. Per-tenant sender identities, recipient consent and
  unsubscribe management, HTML templates, attachments, and an email history
  UI are not implemented.

## Known gaps

The EnAIble app currently has no executable configurable agent registry, workflow engine,
general-purpose provider abstraction, workflow approval
service, evaluation framework, general rate limiting, retention
controls, or production hosting configuration. These remain future milestones;
the email MCP endpoint and email-template approval controls are implemented
separately. The workout agent is a specific implementation, not an agent
configured by the draft builder. Stripe-backed workout subscriptions require external setup and
live verification; other agents are not implemented.
