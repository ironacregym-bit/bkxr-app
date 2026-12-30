# Build status

## Completed

- [x] Existing monorepo and applications inspected; EnAIble added as a
  separate Turbo workspace.
- [x] Phase 1 foundation: Google OAuth through NextAuth, GCP Firestore-backed
  profiles, server-verified HttpOnly sessions, organisation creation and
  selection, membership-derived roles, signed active-tenant context and an
  empty-state tenant dashboard.
- [x] Default-deny Firestore client rules and GCP Firestore configuration
  added.
- [x] Initial tenant-cookie and Zod validation unit tests added.
- [x] EnAIble setup notes and architecture/convention documentation added.
- [x] Organisation-scoped plain-text knowledge records and keyword search,
  limited to owners and administrators, with schema and retrieval tests.
- [x] EnAIble workout agent with tenant exercise catalogue, Gemini generation,
  structured output and exercise-ID checks, draft approval, and prefixed
  tenant-scoped agent execution/runtime logs keyed by agent ID.
- [x] Workout exercise JSON/CSV preview and atomic import, reviewed text/PDF
  knowledge ingestion, and separately keyed read-only MCP keyword retrieval
  used by the workout agent.
- [x] Per-organisation workout-agent Stripe Checkout and billing portal,
  live entitlement checks, read-only lapsed access, and an exact-ID free
  testing grant, subject to Stripe configuration and end-to-end verification.
- [x] Owner/admin invoice pilot with local CSV/XLSX/PDF parsing, explicit
  mapping and approval, tenant-scoped draft storage, metadata audit, dashboard
  counts and approved CSV export. Optional Gemini Developer API suggestions
  require explicit disclosure, evidence review and manual approval.
- [x] Free invoice-agent subscription and tenant-specific display/setup
  preferences. These do not yet enable invoice processing beyond the
  configured pilot organisation or connect invoice processing to Eve.
- [x] EnAIble upgraded to Next.js 16 and React 19, with an experimental Eve
  foundation. It can run with an explicit loopback-only development opt-in
  and a synthetic example tool; the default production session channel is
  denied and Eve is not connected to customer data or product workflows.
- [x] Disabled-by-default synthetic Eve channel with NextAuth cookie checks,
  current organisation membership, tenant/user session ownership and daily
  per-tenant limits; not yet verified against deployed services or a live model.
- [x] Opt-in synthetic Code Mode prototype using an Eve Vercel Sandbox
  configuration. Existing MCP endpoints remain unchanged; no MCP bridge,
  customer data or consequential tools are connected. Live sandbox execution
  and deployment controls remain unverified.
- [x] Organisation creation leads to a simplified onboarding screen;
  owners/admins can see subscribed pilot invoice counts on
  the dashboard.
- [x] Firestore-backed, entitlement-filtered dashboard run charts and
  organisation-configured gross savings estimates. The new execution index
  must be provisioned and live Firestore behaviour remains unverified.
- [x] Organisation rename and non-destructive archive settings. Tenant data
  uses `enaible_tenants`; a manual offline migration is provided but has not
  been run or verified against the live database.
- [x] Owner/admin-managed organisation membership and one-time,
  email-bound Google invitations. Membership controls have focused tests
  but have not been verified against deployed Google OAuth or Firestore.
- [x] Agent builder draft UI and tenant-scoped create, edit and delete APIs.
  Drafts cannot run in Eve, and configurable tools, knowledge, model selection
  and publishing remain unimplemented.
- [x] Agent builder generates a deterministic, review-only Eve file preview
  with no default tools and a channel denying session requests. It does not deploy agents.
- [x] SiteBuilder has separate editor views, collapsible admin panels, and
  Stripe Connect onboarding with configurable one-time products and secure
  hosted checkout.
- [x] SiteBuilder has an independent NextAuth configuration with app-specific
  cookies; cross-origin auth redirects are restricted to its configured
  origin.
- [x] SiteBuilder custom-domain onboarding provisions domains through Vercel,
  requires per-site DNS ownership and Vercel verification before activation,
  and routes active hosts through tenant-scoped Firestore mappings for
  persisted site owners/editors; legacy environment mappings remain supported
  during migration.
- [x] Shared `@pt/email-engine` package, tenant-scoped approved email
  templates/API keys, API send endpoint, and EnAible Streamable HTTP MCP tool
  for app and agent callers.
- [x] Iron Acre public site has responsive navigation and local landing pages
  for outdoor gym training, functional strength, boxing, online coaching,
  prices/times and the advertised seven-day workout. Existing image references
  use verified assets, and the new routes have page metadata and sitemap entries.
- [x] GitHub Actions CI workflow added for SiteBuilder tests/type-check/build
  and the Iron Acre public website build, using a root npm lockfile.
- [x] All workspaces updated to the patched Next.js 14.2.35 release, and
  monorepo output tracing configured under the Next.js 14 experimental options.
- [x] Iron Acre shared food-catalogue JSON import and curated 500-food CoFID
  2021 starter file; import is restricted to allowlisted administrators and
  must be run manually. Search merges local and Open Food Facts results,
  avoids writing external results on each search, and excludes incomplete
  nutrient data. Nutrition-log creation avoids a redundant Firestore read.
- [x] Iron Acre member home, admin navigation and gym workout builder
  refreshed for mobile. The home prioritises workouts and nutrition; admins
  can search tools and start common actions; the builder exposes clearer
  exercise sections and optional scheduling.
- [x] Shared Iron Acre tiles and primary buttons aligned with the new palette;
  training, nutrition, progress, booking and More have refreshed introductions
  and navigation. Training and nutrition overview now show request failures
  instead of treating them as empty data. Profile surfaces are also aligned.
- [x] Shared legacy cards and buttons, workout exercise panels, check-in,
  onboarding, exercise library, freestyle, recipes, shopping lists,
  supplements, public booking and key admin management screens refreshed.
  Check-in and recipe loading and favourite failures are shown explicitly;
  member pagination supports returning to the previous page.
- [x] Workout logging waits for the existing-session lookup before entry and
  saving; failures can be retried. Shopping-list details distinguish loading,
  failure, missing and empty lists and wrap their controls on small screens.
- [x] Consolidated push setup and install prompts: permission is requested
  only on user action, existing indexed subscriptions are reused, and
  subscription registration is transactional and account-bound. Legacy
  devices need a one-time re-enablement. Signing out disconnects the device.
- [x] Food diary progress, loading indicators and notification accents use
  warm-orange styling. Diary loading, saving and removal failures are surfaced;
  selected diary dates use the device's local calendar.
- [x] Profile updates, user upserts and completion history are restricted to
  the signed-in user; profile writes reject role and membership fields.
- [x] Separate Iron Acre community membership requests, allowlisted staff review,
  private shared coach inbox, and opt-in monthly leaderboard/rewards added.
  The Rewards layout is public; personal scores and the leaderboard require
  sign-in but not community approval. Coach chat is available to signed-in
  users without approval; only trusted staff may access another user's chat.
  The new features have focused tests but have not been verified against live
  Firestore or a real push subscription.
- [x] The Iron Acre dashboard is the root page; the former `/iron-acre` home
  redirects to it, without changing nested Iron Acre routes.
- [x] Removed an unlinked broken admin users page, duplicate recipe handler
  and unreferenced email and Gemini test endpoints. Legacy users and recipe
  URLs redirect to their supported replacements.
- [x] Home displays the signed-in member's rewards streak and monthly workout
  days. Progress offers custom dates and saved movement selections; charts
  use recorded values within the chosen range.
- [x] The new `IRON_ACRE_ADMIN_EMAILS` server allowlist controls session
  administrator roles and food imports; verified Google email claims are
  required and provider access tokens are not exposed in sessions. A persisted
  `users/{email}.role` of `admin` also grants administrator access; legacy
  `gym` roles do not. Existing `admin` records need auditing.
- [x] Legacy agent endpoints, workout generation/publication and the selected
  workout/exercise creation endpoints now require an allowlisted admin.
  Workout drafts are schema-validated and publication is transactional.
  Scheduled tasks reject requests when `CRON_KEY` is missing. Notification
  emission requires a trusted administrator or the internal key.
- [x] Selected personal-data APIs validate requests and bind reads to the
  session; nutrition diary paths are validated and class checkout redirects
  use the configured origin.
- [x] Gym API middleware requires a valid NextAuth JWT by default, with
  allowlisted administrator checks and explicit public or independently
  authenticated exceptions. Booking checkout requires its signed-in owner.
- [x] Workout detail and listing paths enforce persisted tenant membership
  and private-workout ownership or assignment. New workouts, rounds and items
  are tenant-tagged; unverified legacy records are excluded on those paths.
- [x] Staff workout assignment validates member and workout tenant identities
  transactionally; home recurring assignments exclude untagged records. AI
  recent-workout context is limited to global, tenant-tagged workouts.
- [x] Daily habits show saving, success and retryable error feedback, with
  clearer labels for unfinished habits.
- [x] Coach workspace Stage 1: sidebar shell, device-following light/dark theme,
  and rebuilt Clients, Library, Inbox, Community and All tools screens. Built
  and unit-tested; not visually verified or tested against live Firestore.
- [x] Client detail rebuilt in the coach workspace (same verification limits).
- [x] EnAIble MCP foundation for one organisation, via local stdio or remote
  HTTP: member reads and separately approved membership proposals, with
  short-lived connection tokens.

## Outstanding

- [ ] Coach workspace later stages: programme/workout builder and
  remaining admin screens, then the member app (still legacy and dark-only).
  Adherence, client creation and on-demand content are not implemented.

- [ ] Complete the WorkflowMax integration: live provider and Secret Manager
  verification, secret retention cleanup, scoped unattended automation access
  and human-approved supported writes. Owner/admin OAuth connection, token
  rotation and opt-in read-only MCP are implemented but not live-verified.
- [ ] Urgently audit and remediate live gym authorization, existing role and
  membership records, and affected data. Other legacy membership and role paths
  have not been secured by the endpoint changes above.
- [ ] Complete the gym API-by-API audit and tenant migration; email-scoped
  legacy records do not provide tenant isolation. Establish external, webhook
  and cron consumers before removing any apparently unused endpoints.
- [ ] Verify the EnAIble MCP connection and approvals with a deployed app and
  real VS Code/Copilot host; add token/proposal retention cleanup and separately
  authorised adapters before exposing other apps or Firestore collections.
- [ ] Verify and migrate legacy workout records and nested records from an
  authoritative source. Untagged workouts are deliberately hidden from the
  updated paths; other legacy paths may still expose untagged data.
- [ ] Implement flexible training blocks with start/end dates, linked workouts
  and activities, coach-recommended movements, member/coach assignment and
  block-specific progress. Existing program assignments and workout-block
  records are not yet this end-to-end feature.
- [ ] Design and verify a secure guest booking capability; guest booking is
  currently disabled and signing in is required.
- [ ] Configure `IRON_ACRE_ADMIN_EMAILS`, `CRON_KEY`, `NEXTAUTH_SECRET` and `NEXTAUTH_URL` before
  release; verify administrators, notifications and push. Inventory existing
  Firestore indexes, merge and deploy required new indexes, then test the
  community flow against the deployed services.
- [ ] Audit and migrate legacy gym memberships, class entitlements and
  programme assignments. Community approval does not grant those privileges.
  Audit and migrate legacy workout history before including it in rewards.
  Leaderboard snapshots can be stale until members refresh; scoring is
  self-reported and reads all matching new completion records.
- [ ] Complete the Iron Acre mobile-first redesign of the remaining bespoke
  member and admin workflows, validate existing functionality and measure
  Firestore performance against a deployed environment.
- [ ] Implement and test account-safe offline viewing and queued workout and
  nutrition logging. The current service worker supports push only; the app
  is not yet offline-ready.
- [ ] Resolve workout completion date semantics and server-side idempotency:
  new completions currently use the server's current time, not the selected
  date, and concurrent submissions can create duplicates.
- [ ] Configure and verify `app.ironacregym.co.uk`, HTTPS and the appropriate
  NextAuth/OAuth settings. Verify the catalogue import with deployed Firestore.
- [ ] Verify push delivery and installation on real iOS and Android devices
  with production VAPID keys and HTTPS. Migrating old subscriptions requires
  members to return and re-enable them; installation is not offline support.
- [x] Install dependencies and validate tests, type checking and production
  builds for the selected apps.
- [ ] Configure EnAIble's Google OAuth client, GCP Firestore service account,
  authorized callback URL and production secrets.
- [ ] Verify organisation invitations and member administration in a deployed
  environment; add ownership transfer, MFA and recovery processes.
- [ ] Add general rate limiting, abuse protection, retention controls and
  production deployment configuration.
- [ ] Implement the configurable agent foundation (schemas, registry, provider
  abstraction, workflow and JSON screen renderer).
- [ ] Add broader model-output and retrieval evaluation and production MCP
  abuse controls.
- [ ] Configure and verify test/live Stripe agent billing and Iron Acre's
  free tenant grant. Add an executable agent builder, and any
  explicit migration or integration with existing Iron Acre workout data.
- [ ] Before production use of invoice data, verify isolation against a real
  Firestore deployment and complete privacy, retention, role, MFA, backup and
  data-protection reviews; validate Google terms and deployed Gemini behavior.
  Driver access, paid tiers and MCP mailbox monitoring remain unimplemented.
- [ ] Verify Eve authentication and ownership against deployed NextAuth,
  Firestore and Vercel; implement authorised product tools, approvals and
  retention controls before allowing customer data. Integrate invoice
  workflows and add private storage, jobs, batches and reports. The marketing
  agent is not implemented.
- [ ] Define and implement one-year default (and customer-specific) data
  retention, deletion and UK data residency for invoice use. Vercel Workflow
  payload retention varies by plan and is shorter than one year; an
  independently verified storage and lifecycle design is required.
- [ ] Continue the separate gym Tailwind/shadcn migration; do not remove legacy
  CSS until all consumers have been migrated and verified.
- [ ] Configure and verify `STRIPE_SECRET_KEY` on the SiteBuilder Vercel
  project, then complete a Stripe test-mode Connect onboarding and checkout.
- [ ] Set SiteBuilder's `NEXTAUTH_URL`, `SITEBUILDER_URL`, and unique
  `SITEBUILDER_NEXTAUTH_SECRET` in its Vercel project; authorize its Google
  OAuth callback URL and verify sign-in independently of Iron Acre Gym.
- [ ] Configure a project-scoped `VERCEL_ACCESS_TOKEN` and
  `VERCEL_PROJECT_ID` (plus `VERCEL_TEAM_ID` for team projects) in SiteBuilder
  to enable self-service custom-domain provisioning; verify DNS with a test
  customer domain before migrating existing domains.
- [ ] Connect separate Vercel projects for `apps/site-builder` and
  `apps/iron-acre-web` to GitHub for preview and production deployments; verify
  each project's environment variables and require the CI check on `main`.
- [ ] Merge the CI workflow from the current draft PR to `main` before expecting
  GitHub Actions to run; workflows are not active on the default branch yet.
- [ ] Add recurring billing, order history/fulfilment, refunds, and webhook
  handling only when those workflows are defined.
- [ ] Configure EnAible SMTP credentials and a verified sender, then test the
  email API and MCP endpoint with a safe recipient before live use.

## Architectural decisions

- EnAIble is a distinct Next.js app and does not replace the gym app.
- EnAIble has a specific workout agent; a general-purpose agent platform and
  invoice workflow remain incomplete.
- GCP Firestore access is imported from `@pt/firebase/admin` so unrelated
  consumers of the shared client Firebase barrel do not initialize Admin.
- EnAIble uses NextAuth with a custom Firestore adapter; user and provider
  records are isolated in `enaible_users` and `enaible_accounts`.
- Tenant identity is derived from a signed HttpOnly active-tenant cookie and
  revalidated against the authenticated user's Firestore membership on every
  tenant-scoped request.
- Firestore browser access is denied. Server APIs use Firebase Admin and must
  explicitly enforce tenant ownership and role permissions.
- EnAible email tools send only tenant-approved plain-text templates. API keys
  are domain-scoped, hash-stored and limited to 20 send attempts per key/UTC
  day; email delivery requires SMTP configuration and uses one global sender.

## Known limitations and validation

- Selected CI checks passed locally with Node.js 22 and npm
  10.8.2. EnAIble tests, type-check and production build pass; SiteBuilder's
  18 tests, type-check and selected app builds also passed.
- EnAIble is not in the initial deployment CI scope.
- EnAIble OAuth credentials, GCP Firestore permissions, authorized callback
  URLs and deployment have not been configured or verified.
- Authentication supports Google sign-in only. MFA, ownership transfer and
  general-purpose rate limiting are not implemented; invitation limits are
  enforced separately.
- Email has no unsubscribe or recipient-consent workflow, HTML or attachment
  support, email activity screen, or per-tenant sender identities.
- SiteBuilder payments currently cover one-time Stripe Checkout only. Payment
  receipts are verified on the return page; payment webhooks, order history,
  recurring billing, refunds and fulfillment are not implemented.
- Existing website SMTP configuration and the incomplete gym styling
  migration are outside this EnAIble foundation milestone.
- EnAIble workout generation requires `GEMINI_API_KEY` and has not been
  verified against a live Gemini provider or a deployed Firestore database.
  Exercise-ID validation does not establish safety or equipment availability.
  PDF extraction and external knowledge MCP have not been verified against a
  deployed environment; keyword retrieval is not semantic search.
- Stripe Checkout, portal configuration, payment lifecycle and the free test
  grant have not been verified against a real Stripe account or live tenant.
  Stripe outages block paid writes, and existing subscription records prevent
  organisation archiving even after cancellation.
- Invoice processing is a pilot, not a production-ready accounting app. Optional
  extraction sends explicitly confirmed text to the Gemini Developer API, not
  private Vertex AI; source matching cannot prove correctness. No external
  submission is performed. Live Gemini and Firestore paths remain unverified.
- A standalone `apps/enaible-ocr` prototype accepts synthetic PDFs only; it
  is not integrated with the invoice portal. Cloud uploads, the 1,000-invoice
  monthly allowance, OCR job handling, email, retention and paid master
  outputs are not implemented. PaddleOCR inference remains unverified because
  the model download failed. Do not use it with customer data.
- `npm audit` reports a moderate `uuid` advisory through ExcelJS (and existing
  Firebase dependencies); review and remediate dependencies before production.
- The EnAIble production dependency audit also reports high and critical
  advisories in the wider dependency tree. Investigate applicability and
  remediation before production. Live NextAuth, Eve model calls and deployed
  Vercel integration have not been verified following the framework upgrade.
