# Architecture Decision Records

Short ADRs. Status is Accepted unless noted. Newest at the bottom.

---

## ADR-001 — Next.js App Router, single app, TypeScript strict

**Context:** One team, two businesses, a CRM plus a future community PWA.
**Decision:** One Next.js 16 app (App Router, Server Components, Server Actions, Turbopack). No monorepo. TypeScript `strict`. The community app (Phase 6) ships as a PWA route group inside this app.
**Consequences:** Simple deploys on Vercel; shared auth/session; must keep route groups tidy as modules grow.

## ADR-002 — Supabase for Postgres, Auth, Storage, Realtime

**Decision:** Supabase project `jcrjzmflepnvvvneahvs` (ca-central-1, Pro org Kondense AI — see ADR-018). Schema lives in `supabase/migrations/*.sql` (CLI-compatible, ordered, idempotent seeds). TS types generated into `src/lib/db/types.ts`.
**Consequences:** RLS is the tenancy boundary; every query runs under the signed-in user's JWT. No service-role key in Phase 1.

## ADR-003 — Multi-tenancy via `workspace_id` + RLS helper functions

**Decision:** Every domain table carries `workspace_id`. Policies call `app_private.is_member(ws)` / `app_private.can_write(ws)` / `app_private.is_admin(ws)` — `SECURITY DEFINER`, `search_path=''`, in a schema not exposed through the Data API. Roles: owner > admin > agent (read/write CRM) > viewer (read-only).
**Consequences:** One policy pattern for every table; helper functions avoid recursive policy evaluation on `workspace_members`. Tested by `supabase/tests/rls_isolation.sql` (hosted) and `tests/rls` (local).

## ADR-004 — Cache Components disabled in Phase 1

**Context:** Next.js 16.4's `create-next-app` enables `cacheComponents` + `partialPrefetching`. With them on, every session/cookie read must sit behind `<Suspense>` or `use cache: private`, and routes are validated for instant navigation.
**Decision:** Turn both off. Every page in this app is authenticated and per-request (RLS-scoped data), so a prerendered static shell buys little and the constraints add risk.
**Consequences:** Classic dynamic rendering. Revisit before Next.js 17, which makes Cache Components the default (migration guide: `node_modules/next/dist/docs/01-app/02-guides/migrating-to-cache-components.md`).

## ADR-005 — Tailwind v4 + vendored shadcn/ui on `radix-ui`

**Decision:** Tailwind v4 (Turbopack loader). shadcn/ui components are copied into `src/components/ui` (the registry host was unreachable from the build environment, and shadcn is copy-in source by design). `components.json` is present so `pnpm dlx shadcn add` works later.
**Consequences:** We own the component code; updates are manual diffs.

## ADR-006 — Theming through CSS variables from `workspaces.brand`

**Decision:** Brand tokens (primary, primary-deep, accent, accent-text, danger, ink, surface, display/body font) live in `workspaces.brand` jsonb, are validated with Zod (hex colors only, whitelisted fonts), and are written as CSS variables on the workspace layout. All four font families load via `next/font`. Accent colors are fills with black text; `accent-text` is for colored text on white (WCAG AA, unit-tested).
**Consequences:** Switching workspace re-skins the whole app with no rebuild; admins can edit branding safely.

## ADR-007 — Auth: magic link + Google OAuth + invites; password only for tests

**Decision:** Supabase Auth with PKCE (`@supabase/ssr`). Invites are rows in `invites` (email-bound or single-use link) accepted through `SECURITY DEFINER` RPCs — no admin API, no secret env var in production. Pending invites for a verified email are auto-accepted on sign-in. Email+password sign-in exists only for automated tests: enabled by `ENABLE_TEST_PASSWORD_LOGIN=true` and hard-disabled when `VERCEL_ENV=production`.
**Consequences:** Production needs only the two public Supabase values. Google sign-in requires configuring the Google provider in Supabase (credential owned by Sam).

## ADR-008 — Dedupe on normalized email/phone keys maintained in the database

**Decision:** `contacts.email_keys` / `phone_keys` (text[]) are derived by trigger from the `emails`/`phones` jsonb (lowercased emails, E.164-style US phones) and GIN-indexed. The CSV importer and manual create use the same normalization (shared TS + SQL, unit-tested for parity).
**Consequences:** Fast duplicate lookup at import time; GHL contacts dedupe cleanly.

## ADR-009 — Stage changes logged by a database trigger

**Decision:** An `AFTER UPDATE OF stage_id` trigger on `deals` writes `deal_stage_history` and a `stage_change` activity, and keeps `status` in sync with won/lost stages.
**Consequences:** History is complete no matter which code path moves a deal (kanban, drawer, future GHL sync).

## ADR-010 — Global search with pg_trgm over a maintained `search_text`

**Decision:** Each searchable table keeps a `search_text` column (trigger-maintained) with a trigram GIN index; `public.global_search(ws, q)` unions results ranked by similarity. RLS still applies (SECURITY INVOKER).
**Consequences:** Works for partial names, emails, phones and addresses; good enough to ~1M rows per workspace.

## ADR-011 — Local Supabase stack for e2e; hosted project via MCP for migrations

**Context:** The build environment cannot reach `*.supabase.co` directly; the Supabase MCP connector can.
**Decision:** Migrations, seed and the SQL RLS suite are applied to the hosted project through the connector. Playwright and the Vitest RLS suite run against a local Supabase stack (Supabase CLI, Docker Hub images) built from the same migrations.
**Consequences:** Hosted DB never holds e2e users. If full network access is enabled later, the same suites can target the hosted project via env vars.

## ADR-012 — TypeScript 5.9 and ESLint 9 (not TS 7 / ESLint 10)

**Decision:** Keep the versions `create-next-app@16.4` selects. TS 7 (native) and ESLint 10 are newer than Next's tested toolchain.
**Consequences:** Revisit when `eslint-config-next` and Next's type-check step support them.

## ADR-013 — Progressive enhancement + hydration guard for forms

**Context:** Clicking a form before React hydrates submits it natively (GET with the field values in the URL).
**Decision:** Auth forms use `<form action={serverAction}>` (`useActionState`) so they work before JavaScript loads. Other forms keep controlled state but disable their submit button until hydrated (`useHydrated()`); `<html data-hydrated>` is set for tests.
**Consequences:** No accidental GET submits on slow phones; e2e waits on a deterministic signal.

## ADR-014 — Vercel functions in `yul1`

**Decision:** `vercel.json` pins functions to `yul1` (Montréal), next to Supabase `ca-central-1`. Every page is server-rendered with several RLS-scoped queries, so round-trip latency to the database dominates. (Was `sfo1` next to `us-west-1` until ADR-018.)
**Consequences:** Same-region database round trips instead of a cross-region hop from the default `iad1`. Revisit if the database region changes.

## ADR-015 — CSV import rules

**Decision:** Rows are re-validated on the server (the client preview is advisory). A row with an unparseable email or phone fails and goes to the error report rather than being imported without it. Duplicates match on normalized email, phone or GoHighLevel contact ID; "skip" leaves the match untouched, "update" fills values and unions emails/phones/tags but never clears DNC or email opt-out. Duplicates inside one file are skipped and reported. Companies are matched by name (case-insensitive) or created. Imports run in 250-row chunks and record counts + up to 2,000 errors on `imports`.
**Consequences:** Imports are honest and repeatable; re-importing the same GHL export is idempotent with "skip".

## ADR-016 — Invite model and owner bootstrap

**Decision:** Invites are email-bound (accepted automatically when that verified email signs in) or single-use links. Only owners can invite owners — except while a workspace has no owner yet, when an admin may invite the owner (how Sam gets owner rights). Owners can't be demoted/removed by admins, and the last owner can't leave.
**Consequences:** No service-role key needed; Sam's ownership is established by an invite Keanu creates once Sam's emails are confirmed.

## ADR-017 — Hosted RLS verification through the connector

**Context:** The Supabase connector pauses `DELETE`/`TRUNCATE` statements for manual confirmation.
**Decision:** `supabase/tests/rls_isolation.sql` is a `pg_temp` function whose fixtures live in an always-rolled-back subtransaction. The hosted run (`node scripts/rls-hosted-sql.mjs`) omits the one `@destructive` assertion; that policy is verified locally, and a checksum of every function, policy, column and constraint proves the local and hosted schemas are identical.
**Consequences:** RLS is proven on the hosted project with zero residue and no confirmation prompts.

## ADR-018 — Supabase moved to Pro org Kondense AI (ca-central-1)

**Decision:** Supabase moved to Pro org Kondense AI, project `jcrjzmflepnvvvneahvs` (ca-central-1); functions moved to `yul1`; old project `tpurdmhizhcuxvawxmkk` retired.
**Consequences:** `.env.example`, CI and the docs point at the new project URL and publishable key; migrations are unchanged. Vercel's two `NEXT_PUBLIC_SUPABASE_*` env vars and the new project's Auth URL configuration must match. The Phase 1 hosted RLS run (ADR-017) was executed on the retired project — re-run `node scripts/rls-hosted-sql.mjs` against the new one.

## Notes

- **Big Shoulders Display** is now published on Google Fonts as **Big Shoulders** with an optical-size axis (the display cut is its large-size end). We load `Big_Shoulders` with `axes: ["opsz"]`; the brand token key stays `big-shoulders-display`.

---

# Phase 2A — Deal Engine (Track A, Housing4All)

## ADR-019 — Deal Finder listings, dedupe keys and source precedence

**Context:** The same building reaches Sam many times (two marketplaces, repeat alerts, price drops, his own CSVs). Every number must keep its source.
**Decision:**

- Listings live in their own inbox table (`h4a_listings`), separate from Properties. "Promote" copies the sourced fields into a Property (new, or an existing one for the same building) and creates the Deal.
- Dedupe keys are computed by one pure module (`src/features/h4a/listing/normalize.ts`): `apn:<digits>`, `addr:<street>|<ZIP5>` and `addr:<street>|<city>`. The street is normalized (suffixes and directions abbreviated, unit/suite dropped — we track whole buildings). Two listings are the same building when their APNs match, or their keys overlap and their APNs don't conflict. The database stores the keys, matches by array overlap (GIN index) and serializes ingestion per workspace (advisory lock), so two copies of an alert arriving together can't create duplicates.
- Merge is field by field. Manual entries and county records outrank alert emails, CSV rows and pasted emails; a lower-ranked source never overwrites a higher-ranked value — it's recorded as "kept". Address, city, ZIP and APN only change through manual/county. A repeat with the same value from the same kind of source refreshes the date; a different source repeating a value keeps the original provenance.
- Listings, history, emails and alerts are written only through `SECURITY DEFINER` functions (no insert/update/delete policies), so history can't be skipped or forged. Every function checks membership/role itself.

**Consequences:** No duplicates; complete history ("Updated from LoopNet alert: price $4,950,000 → $4,800,000"). A listing with no ZIP and no city only matches others with the same bare street line (it lands in Needs review anyway).

## ADR-020 — Email parser registry

**Decision:** One pipeline for forwarded emails and "Paste an email": HTML → readable text (`htmlparser2`), unwrap Gmail/Outlook/Apple Mail forwards, pick the parser for the **original** sender, fall back to a generic reader, validate every field with the shared Zod schema (an unreadable value is dropped and noted, never fatal), then rate confidence: high (address + city/ZIP + price + units), medium, low. Anything below high lands in **Needs review** with the email shown beside the parsed fields. The generic reader is never high.
Registry: one parser per sender format (`src/features/h4a/email/parsers/`). Phase 2A ships two **placeholder** formats written against made-up fixtures (a LoopNet-style digest and a Crexi-style HTML alert), labeled as such in code, notes and tests. Phase 2B adds/replaces parsers from Sam's real samples — a parser + its fixture + a test, nothing else changes. The Gmail forwarding-confirmation email is recognized and its code shown.
Safety: links are recorded, never fetched. HTML is stored through an allow-list sanitizer (no scripts, styles, images or attributes beyond safe links) and only shown inside a sandboxed frame whose content policy blocks every network request. No AI parsing in 2A.
**Consequences:** Until 2B, real alert emails will mostly go through the generic reader → Needs review. That's intended: honest, and nothing is guessed silently.

## ADR-021 — Scoring: one pure module, stored with the buy-box version

**Decision:** `src/features/h4a/scoring/score.ts` is the single scoring implementation. Only criteria the buy box sets count; weights location 25, units 20, price per unit 20, price 15, type 10, year built 10; score = points passed ÷ points set, 0–100. Missing data is "unknown" and earns nothing. Bounds are inclusive. An empty buy box gives no score (not 0). Each criterion produces one plain line ("Price/unit $206,250, over your $200,000 max.").
Scores are stored on the listing with the breakdown and the buy-box `version` they used. A trigger bumps the version whenever a criterion changes; a save computed against an older version is ignored. Saving the buy box re-scores every open listing (synchronously, ADR-023); pages also re-score any never-scored or stale listing on open (self-healing, writers only).
Alerts: an in-app alert when a **new or updated** listing (from an ingest) scores at or above the workspace threshold (default 70) — one per listing, ever. Buy-box edits re-score but never alert.
**Consequences:** The breakdown shown is exactly what produced the stored score. Sorting/filtering by score is a plain index scan.

## ADR-022 — Inbound email: Resend, the forwarding address, and no service-role key

**Context:** Forwarded alerts must reach the right workspace with no user session. ADR-007 keeps production free of a service-role key.
**Decision:**

- Resend inbound. The `email.received` webhook is metadata only; the body comes from `GET https://api.resend.com/emails/receiving/{email_id}` with `RESEND_API_KEY` (shapes match the official `resend` SDK types).
- `POST /api/inbound/email` verifies the Svix signature whenever `RESEND_WEBHOOK_SECRET` is set, and refuses every request when it isn't set on a production runtime (Vercel production **and previews**, which share the production database, plus `next start`). Requests over 256 KB are refused.
- Each workspace gets a forwarding address `deals.<20 random base32 chars>@<INBOUND_EMAIL_DOMAIN>`. Only the SHA-256 of the token is stored; the full address is shown once to the admin who creates it; replacing it revokes the old one.
- The webhook and the job call token-gated `SECURITY DEFINER` functions (`h4a_inbound_*`) with the publishable key. The token is the same capability as the address itself: it reaches only that workspace, only through those functions (emails, listings from that email, scores for listings that email touched). `anon` still has no table access (tested). 500 emails per workspace per hour.
- Idempotent per Resend email id (retries don't duplicate). Unknown recipients and other event types get 200 so Resend doesn't retry them.

**Consequences:** No new powerful secret in Vercel. Anyone who learns the address can submit listings — as with any email-in inbox — so they land as New/Needs review, never promoted, and the admin can rotate the address. The token travels in the Inngest event payload, so the Inngest account is as sensitive as the inbox (today Keanu's, moving to Sam — `docs/ACCOUNTS.md`). Exact setup steps: `docs/ACCOUNTS.md`.

## ADR-023 — Inngest for forwarded email; user actions stay synchronous

**Decision:** Forwarded emails run in the Inngest function `h4a-process-inbound-email` (fetch body → store sanitized → parse → dedupe → score → alert; 4 retries; one at a time per workspace). The webhook records the email first, then sends the event; when Inngest isn't configured (local dev without the dev server, e2e, CI) the same code runs inline. `/api/inngest` serves the functions (signed by `INNGEST_SIGNING_KEY` in production).
**Synchronous by decision:** manual entry, CSV upload (200-row chunks), Paste an email, buy-box re-scoring, verify/dismiss/promote. The person is waiting for the result (the paste tool and CSV error report need it immediately), and these run under the user's own session so RLS and role checks apply — an Inngest function has no user session and we don't use a service-role key. Sizes are bounded (CSV ≤ 10,000 rows in chunks; re-scoring pages 1,000 listings and saves in batches of 500).
**Consequences:** Revisit re-scoring in a background job if a workspace passes ~20,000 open listings.

## ADR-024 — County records: interface now, data source in 2B

**Context:** Verification needs owner name, APN, units, year built and last sale from official San Diego County data — free, documented and allowed by our rules (no scraping).
**Findings:**

1. SanGIS / County parcel layers (ArcGIS services, e.g. `gis-public.sandiegocounty.gov` Parcels, `webmaps.sandiego.gov` PARCELS_ALL) carry APN, situs address and, in the member version, owner data — but those layers state they are **not authorized for release to the general public** and are for SanGIS JPA members only. Year built / unit counts aren't confirmed in the public layers.
2. The Assessor's online parcel lookup and the Recorder's grantor/grantee index are websites, not APIs — reading them by program would be scraping. Not allowed.
3. The Assessor/Recorder offers official data products for purchase (e.g. assessment-roll extracts) — terms and fields to be confirmed with the County; a business decision for Sam.
4. Licensed APIs (Phase 3 decision): ATTOM, PropertyRadar, RentCast, Regrid (parcels with owner names) — documented, paid, keys under Sam's account.

**Decision:** Ship `CountyRecordsAdapter` (`lookup({apn, address}) → found | not_found | not_connected | error`, plus a field-by-field mismatch helper) with a `NotConnectedCountyAdapter`, shown as "County lookup: Not connected". Verification works by hand now: "Mark verified" / "Mark mismatch" require a note and where it was checked, saved with user and date.

**For 2B (needs Sam):** pick one — (a) a licensed API from item 4 (fastest; also feeds Phase 3), (b) an Assessor roll purchase loaded as periodic CSV imports, or (c) SanGIS membership/data request if the County grants it. Each plugs into the same interface; listings then show the county value with its source and fetched-at date.

## ADR-025 — CI runs the database and browser tests

**Decision:** A second CI job starts the local Supabase stack (all migrations in order), runs `pnpm test:rls` (Phase 1 isolation + SQL suite, AZH suite, Deal Engine suite, inbound webhook end-to-end, demo seed check) and the Playwright e2e (desktop + 390px). It's separate from the fast job so lint/typecheck/unit/build still report first. Everything targets the throwaway local stack; the suites refuse non-local databases.

## ADR-026 — Property analysis: inputs stored, results computed; licensed data behind an adapter

**Decision (3A):**

- An underwriting scenario stores only its **inputs** and where each came from (`h4a_underwriting.inputs` / `input_sources`). Every result (NOI, cap rate, DSCR, cash-on-cash, break-even…) is computed by one pure module, `src/features/h4a/underwriting/math.ts`, used by the page, the PDF and the AI fact list — so the three can't disagree, and a formula fix applies to every saved scenario.
- Nothing is assumed. Price comes from the promoted listing (never the last sale price), units and sq ft from the property, each with its original source. Rents, vacancy, expenses and the loan start blank; a result that needs a blank input shows "Needs input". Optional add-ons (other income, single expense lines, closing costs) count as $0 when blank and the formula says so.
- Property tax is a **rate of the price** because California reassesses at sale (Prop 13); a rate under 1% raises a red flag.
- Red flags are rules of thumb kept as constants (`FLAG_RULES`), worded as "check", not "wrong".
- Comps are entered by hand (or later by the data service) and every comp requires a source label and an as-of date.

**Ownership / mortgage / foreclosure / tax data:** `PropertyDataAdapter` with a `NotConnectedPropertyData` implementation, shown as "Not connected" on the analysis page. **Sam chooses the provider**; the account is created under his email and the key goes in Vercel env (never the database). Candidates, to compare on a current quote and the terms of use:

| Provider      | What it's known for                                                                 | Questions for the quote                                  |
| ------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------- |
| ATTOM         | National property, ownership, mortgage, foreclosure, tax and AVM data via REST API  | Price per call / plan, San Diego coverage, display terms |
| RentCast      | Rent estimates and comps, property records, listings; self-serve API plans          | Owner/mortgage depth, rent-comp coverage in 92104 etc.   |
| PropertyRadar | California-rooted owner, equity, mortgage and foreclosure data; API on higher plans | API plan price, export/display terms, contact data rules |

Prices aren't written here because they change; get a current quote before choosing. Whichever is picked plugs into the adapter (and can also back `CountyRecordsAdapter`, ADR-024) without other changes.

## ADR-027 — AI summary: fact list in, every sentence checked before it's shown

**Decision:** The AI summary (Anthropic, model `claude-opus-5-5`, effort `low`, structured output) receives only a numbered **fact list** built from the saved scenario — each fact is an id, a label, the value exactly as the page shows it, and its source. No names, addresses or contact details are sent. The model returns sentences, each with the fact ids it used. Before anything is shown, `checkSummary()` drops any sentence that cites no fact or an unknown fact, or **states a number that isn't in one of the facts it cites**. If nothing survives, nothing is shown. Summaries aren't stored; each generation is written to `audit_log` (model, sentence count, dropped count).

**Connection:** "Not connected" until `ANTHROPIC_API_KEY` (an API key on Sam's Anthropic account, logged in `docs/ACCOUNTS.md`) is set in Vercel. Requests use the server-side refusal fallback (`fallbacks: "default"`), so a safety-classifier decline is retried on a fallback model instead of failing; a final refusal shows a plain message. Cost is usage-based and only incurred when someone clicks "Summarize".

## ADR-028 — Outreach: one gate module, checked at send time; newsletters per workspace; nothing sends until switched on

**Decision (4A):**

- Every outbound message goes through `src/features/outreach/compliance.ts` — pure functions that return _all_ failing gates, not just the first. The server re-runs them for every recipient at the moment of sending; a preview result is never trusted.
  - **Email (CAN-SPAM):** not DNC, has a valid address, not opted out (`contacts.email_opt_out`), not on the do-not-send list, and the workspace has a sender name, From address and physical mailing address. The footer (sender, address, why they're receiving it, unsubscribe link) is added by the renderer and can't be removed.
  - **Text (TCPA):** not DNC; a number that isn't a landline (unknown type warns); no STOP on _any_ of the contact's numbers; consent on file with its date — **written** consent for marketing, express is enough for informational; inside the texting window in the workspace time zone (default 8am–9pm Pacific; can be narrowed, never widened — enforced by a check constraint).
  - Inbound keywords: STOP/STOPALL/UNSUBSCRIBE/CANCEL/END/QUIT/REVOKE/OPT OUT → stop; START/UNSTOP → start; HELP/INFO → help. Whole-message match only.
- **Do-not-send list** (`outreach_suppressions`) is separate from the contact record, keyed by normalized email / +1 phone, so an unsubscribe or STOP survives contact edits, merges and re-imports. Writers can add; only admins can remove (with a confirmation that the person asked to be contacted again).
- **Newsletters are per workspace** (Sam: separate Housing4All and AZH newsletters, same content). "Copy to workspace" duplicates a draft into another workspace the user can write to; each sends to its own contacts with its own sender details. Content locks once sending starts; status only moves draft → sending → sent (trigger).
- **Send log:** `newsletter_sends` keeps one row per recipient — sent, failed, or blocked with the gate codes. Rows can't be deleted and only delivery fields can be updated (column grants). A sent row writes an `email` activity on the contact (trigger), so every send is on the timeline.
- **Unsubscribe:** a random per-recipient token. `GET /unsubscribe/{token}` only shows the page (link scanners pre-fetch links); the button and RFC 8058 one-click `POST /api/unsubscribe/{token}` call a SECURITY DEFINER function that adds the address to the do-not-send list, opts the contact out, logs it once, and reveals only the workspace name and a masked email.
- **Sending is off by default:** needs `OUTREACH_EMAIL=on` and `RESEND_API_KEY`, and is refused on Vercel previews regardless (they share the production database). Until then the UI shows "Not connected" and the Send button explains why. 4A sends in one server action in batches of 100, capped at 5,000 contacts; a background job (Inngest) replaces that if lists grow.
- Texting has no provider yet (GHL LC Phone vs Twilio is decided with Phase 5); the gates are built and shown on each contact.

## ADR-029 — GoHighLevel: one-time read-only import, token in Vault, contacts through the CSV engine

**Context:** Sam is leaving GoHighLevel (Housing4All in ~2 months, AZH in 3–4). Two-way sync would be built for a system about to be switched off.

**Decision (5A):**

- **Import, don't sync.** A re-runnable, read-only import per workspace: contacts, then opportunities. Nothing is written to GHL.
- **Token:** a sub-account _Private Integration_ token with `contacts.readonly` + `opportunities.readonly`, created by Sam and pasted into Settings → Integrations → GoHighLevel by an owner/admin. It is tested against GHL before saving and stored only in **Supabase Vault** (`vault.secrets`, encrypted), never in a column. `integrations.config` keeps just the location id/label. SECURITY DEFINER functions let owners/admins store, read (server-side, for the import) and delete it; nobody else, including other workspaces' admins and anon. Trade-off: an admin's session can read the token back through `ghl_connection()` — acceptable because only owners/admins (who pasted it) can, and keeping it out of the browser otherwise.
- **Contacts reuse the CSV import engine.** Each GHL page is turned into rows shaped like GHL's own CSV export and passed to `importChunk`, so API and CSV imports share validation, dedupe (GHL id / email / phone), merge rules (fill blanks, union tags, compliance flags only tighten) and the import report.
- **Compliance:** GHL all-channel DND → DNC; Email DND → email opt-out; SMS DND (or all-channel) → the do-not-send list. **SMS consent is never inferred** — GHL has no consent record — so every imported contact starts at "No SMS consent".
- **Opportunities → deals** through a stage-mapping screen (same-name stage by default, else the first open stage; "Don't import" per stage). Won → the pipeline's won stage, lost/abandoned → lost. `ghl_links (workspace, object, ghl_id) → local_id` makes re-runs skip already-imported opportunities; `deals` is not altered.
- **API shapes** come from GHL's official SDK (`@gohighlevel/api-client` 3.1.1) because the docs host isn't reachable from the build environment: `GET /contacts/` (startAfterId/startAfter paging), `GET /opportunities/pipelines`, `GET /opportunities/search`, header `Version: 2021-07-28`. Rate limits (429) are waited out client-side. `GHL_API_BASE` (tests only, ignored on Vercel) points e2e at a local mock.

## ADR-030 — Housing4All Network: members are a separate population, not workspace members

**Decision (6A):**

- Network members get their own Supabase login but are stored in `network_members`, **never** in `workspace_members`. Every CRM table's RLS is keyed on `member_workspace_ids()`, so a member sees no contacts, deals, properties, activities, tasks or companies by construction — no CRM policy had to change. Network tables use a separate helper, `app_private.network_workspace_ids()` (active members only), plus the existing staff helpers.
- The member app lives at `/n/<slug>` with its own shell (no CRM navigation). `network_context(slug)` returns only what it needs (name, brand, my member row) because members can't read `workspaces`. Staff can open the same app to see what members see.
- **Authorship and moderation are enforced in the database:** triggers set `author_user_id` / `author_member_id` (a member posts as themselves, staff as the business) and stop members from pinning, hiding, reassigning or changing their own type/segments/status. Triggers skip trusted code running as the table owner (the join function).
- **Joining** (`accept_network_invite`, SECURITY DEFINER): checks the invite (expiry, revoked, used, email-bound) and the user's confirmed email, links the CRM contact with that email or creates one (tag `network`, source "Housing4All Network"), logs a timeline activity and an audit entry. Invite tokens are random hex like workspace invites.
- **Privacy:** the directory shows only members who opt in, and only the contact details they choose to publish (`public_email`, `public_phone`); the CRM keeps the real ones. Deal-post numbers are labelled as the poster's own, never as verified data.
- **Broadcasts reuse Outreach:** a newsletter audience flag "Only Network members" (contacts linked to active members), so the Phase 4A compliance gates apply unchanged.
- **PWA:** manifest, icons (rendered with `next/og` in the workspace brand) and the service worker are public; the worker is network-first and caches nothing private.

## ADR-031 — AI receptionist: Twilio rings people first, ElevenLabs answers the rest, the CRM gets every call

**Decision (7A):**

- **Twilio owns the phone number and the ringing; ElevenLabs only talks.** Twilio's voice webhook rings the default route for `ring_seconds` during business hours, then hands unanswered (or after-hours) calls to the ElevenLabs agent over SIP (`RECEPTIONIST_AI_SIP_URI`). If that address isn't set or can't be reached, the caller gets a bilingual voicemail — a call is never dropped.
- **Webhooks are doubly authenticated:** a per-workspace token in the URL (only its SHA-256 is stored; checked inside `receptionist_record_call` / `receptionist_config`, which run as anon and can touch only that workspace) **and** the provider's signature (Twilio `X-Twilio-Signature` HMAC-SHA1; ElevenLabs `t=…,v0=…` HMAC-SHA256, 30-minute window). Unsigned requests are refused on any production runtime. No service-role key.
- **One row per call, filled in as events arrive** (Twilio outcome, ElevenLabs transcript/summary, keyed by Twilio's call SID when the AI answered). Outcomes only move forward, so a late "missed" never overwrites "answered".
- **Routing after the call** is by keywords in what the caller said (accent-insensitive, whole words, per language), falling back to the default route. The route decides who gets the follow-up task — kept simple and testable rather than letting the AI pick a person.
- **CRM:** callers are matched by normalized phone; unknown numbers become contacts (tag `receptionist`, source "AI receptionist", name from the agent's data collection when given). Each call is one `call` activity on the timeline (updated as details arrive). Missed calls, voicemails and AI-taken calls create one "Call back …" task due in 4 hours for the route's person (only if they're still a member).
- **Recording consent (California, all-party):** default greetings disclose recording; the agent's first message must too.

## ADR-032 — Automatic GoHighLevel import: one-way, change-detected, runs under an admin's session

**Context (5B):** Sam keeps GoHighLevel for a few more months (Housing4All ~2, AZH 3–4) before cancelling it (ADR-029). Re-running the one-time import by hand means new GHL leads and deal moves are missed in between. Two-way sync was rejected again on 2026-11-02: GHL is being switched off and the platform is the system of record.

**Decision:**

- **One way, read-only.** Same Private Integration token and scopes as 5A (`contacts.readonly`, `opportunities.readonly`); nothing is ever written to GHL.
- **Only what GHL changed.** Each run reads GHL and compares every contact/opportunity with the fingerprint stored at the last run (`ghl_sync_state`, a SHA-256 of exactly the fields the import reads). Unchanged records are not touched, so edits made in the app are not overwritten every few hours by an unchanged GHL copy. Changed contacts go through the same CSV import engine (merge rules, dedupe, compliance flags only tighten, SMS DND → do-not-send list). A new opportunity becomes a deal; a linked deal moves only when GHL moved or changed it. Deals created by the one-time import get a baseline on the first run (no surprise moves).
- **No service-role key and no new secrets.** Runs execute under a signed-in owner/admin's session, so RLS covers every write: **Import now** on the GoHighLevel page, and a background run that the app shell starts (Next.js `after()` in a server action) when an owner/admin has the app open and a run is due (hourly / 6-hourly / daily). A database lock (`ghl_sync_claim`, 10-minute expiry) prevents overlapping runs; `ghl_sync_finish` records the result and writes `audit_log`. Trade-off: if nobody with admin rights opens the app, nothing imports until someone does — acceptable because the data is only needed when someone is working. A true cron (Vercel Cron + a server key) can be added later without changing the import logic.
- **Stage map:** the map chosen in the last manual opportunity import is saved and reused; before that, stages match by name (else the pipeline's first open stage).
- **Time budget:** a run stops starting new pages after 2 minutes and the next run continues (unchanged records are skipped quickly).

## ADR-033 — Prospect lists are computed from existing data, not stored

**Context (4B):** Sam wants to know which brokers send the best deals and which owners have held a long time. Both answers already exist in the workspace: every listing carries its broker's details, and every property its last sale date (with source).

**Decision:** compute both lists on request under the user's session (RLS), with no new tables. Brokers are grouped by normalized email, else phone, else name + company, and ranked by listings, buy-box matches (score ≥ 70, the alert threshold), volume, pipeline and closed deals. Long-hold owners are properties with a last sale date at least N years ago (default 15), showing the date's source and the owner's compliance flags. A broker can be added to People as a contact with role Broker through the normal duplicate-checked contact action. Nothing is sent from these pages.

**Consequences:** always current, no sync to maintain, no live database change. Reads up to 10,000 recent listings and 2,000 properties per page view, which is plenty for one brokerage; a materialized view can replace it if volumes grow.

## ADR-034 — RentCast property data: fetched on request, blanks only, behind a monthly request cap

**Context (3B):** Sam picked RentCast (Oct 28) for ownership, tax and sale data plus value / rent estimates. Every request is billable, and the app must never present a number without its source.

**Decision:**

- **Read-only client** (`src/features/h4a/property-data/rentcast.ts`): `GET /properties`, `/avm/value`, `/avm/rent/long-term` with the `X-Api-Key` header. RentCast's docs host isn't reachable from the build environment, so the shapes come from RentCast's public reference as quoted by open-source clients; **every field is optional** and a missing one stays blank.
- **Key in Supabase Vault** per workspace (`data_api_key:<ws>`), stored by owners/admins (`data_api_save_key`), never in a column. Saving makes no request.
- **Cost guard:** `data_api_claim` hands out the key for ONE request only while this calendar month's requests (Pacific time; answers and "no record" count, errors don't) are below the owner-set limit (default 40). Requests happen only when someone clicks Fetch on the analysis page; nothing runs in the background.
- **Provenance:** every answer is kept raw in `property_data_pulls` (who, when, what); the panel shows "Source: RentCast · fetched …". A property record **fills only blank property fields**, each stamped `RentCast property record` in `field_sources`, so manual and verified values are never overwritten (and long-hold owners light up from the sale date).
- Estimates are shown, never written into the underwriting inputs automatically.

**Consequences:** no surprise bills; the app works unchanged without a key ("Not connected"). Swapping providers later means a new client behind the same panel and tables.

## ADR-035 — Booking page: stored in the app, no calendar account, nothing sent

**Context (4C):** module 6 needs leads to book a time with Sam. A Google Calendar connection (OAuth app review, a paid Workspace in some setups) and confirmation emails or texts (Resend/Twilio) are both on hold: "build everything but not the things that charge yet".

**Decision:**

- **Public page** `/b/[slug]` (Housing4All workspaces only), **off by default**. Owners/admins set the host, meeting length, gap, minimum notice, how far ahead, time zone and weekly hours on **Calendar**.
- **Open slots are computed in Postgres** (`app_private.booking_open_slots`). This is the only authority: weekly hours in the page's time zone (DST-safe), minus anything booked or blocked (plus the gap), minus the notice window. `booking_public_book` re-checks the exact slot under a per-workspace advisory lock, so two people can't take the same time. It also enforces limits: 3 per visitor per hour (salted daily IP hash, never the raw IP), 50 per workspace per day, and at most 2 upcoming bookings per person. A hidden honeypot field catches bots.
- **CRM:** each booking matches the contact by email/phone keys or creates one (tag `booked-call`), logs a `meeting` activity and gives the host a task due at the meeting time. Staff mark bookings done / no-show / canceled (logged on the contact) and **block time** for things outside the app.
- **Nothing is sent.** The lead downloads an `.ics` file from the confirmation page. Sam can subscribe to a **private read-only iCalendar feed** (`/api/calendar/<token>.ics`; only the token's SHA-256 is stored; making a new link turns the old one off). That puts bookings on his Google/Apple Calendar with no account connected.

**Consequences:** bookings don't see Sam's other calendar events. He blocks time by hand until a Google Calendar connection exists. Google refreshes subscribed feeds every few hours. Confirmation and reminder messages come with the messaging work, behind the compliance gates.

## ADR-036 — Texting: one-to-one only, gates enforced by the database, off until switched on

**Context (4D):** module 6 needs texting, and CLAUDE.md rule 4 allows outbound messages only behind the compliance gates. Twilio charges per text. US business texting also requires A2P 10DLC brand and campaign registration, which has fees. Instruction: build it, but don't turn on anything that charges.

**Decision:**

- **One-to-one only.** A person writes and sends every text from a contact's page. There are no sequences, no bulk sends and no automation.
- **Off by default, three locks.** Sending needs:
  1. Twilio credentials in env (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`; never in the database);
  2. a sending number or Messaging Service saved by an owner/admin;
  3. **Texting on**.
     Until then, the contact page and the AZH hub say exactly which step is missing.
- **Gates twice.**
  - The app runs `checkSms` (`informational` purpose) to explain any block in plain words. Blocked attempts are logged with their reasons.
  - The database is the authority. `sms_messages_guard` refuses to queue a text unless texting is on and:
    - the contact is not DNC and has SMS consent on file (with date);
    - the number belongs to the contact and is not a landline;
    - the number is not on the STOP list;
    - it is inside texting hours (`app_private.sms_in_window`, 8am–9pm at most, Settings → Outreach);
    - the daily caps aren't hit (10 per contact, 300 per workspace).
  - Twilio is called only after the queued row exists.
- **Inbound** (`/api/sms/inbound/<token>`, Twilio signature required):
  - each text matches or creates the contact, lands on the timeline and gives the owner a task to reply;
  - STOP-type words add the number to the suppression list at once, and START removes it (consent on file still applies);
  - HELP gets the admin-set reply;
  - Twilio's retries don't duplicate.
- **Delivery status** (`/api/sms/status`, signature required) is keyed by Twilio's message ID and only moves a message forward.

**Consequences:**

- Turning texting on is a settings change plus env vars; no code change is needed.
- A2P 10DLC registration and the number purchase are Sam's decisions (they cost money).
- Marketing texts (which need written consent) are not built. They would reuse the same gates with purpose `marketing`.

## ADR-037 — Messages inbox reads the text log; "needs reply" is computed, not stored

**Context:** the Phase 4 reply inbox and AZH module 16 both need one place for every text conversation. Texts already live in `sms_messages` (ADR-036).

**Decision:** `/w/[slug]/messages` (both businesses) groups the latest 2,000 texts per contact, newest first (`src/features/outreach/inbox.ts`, unit-tested). A conversation **needs a reply** when inbound texts arrived after our last text that actually went out. Blocked or failed attempts don't count, and STOP/START/HELP never need a reply. Opening a conversation shows the same Texts card as the contact page, so every send passes the same gates. No migration, no read/unread state.

**Consequences:** nothing to keep in sync. Answering a text clears "needs reply". If Sam wants "mark as done without replying", that needs a small table later. While texting is off the page says so, and it fills up once texting is on.

## ADR-038 — Reports are counted live by one invoker function

**Context (Phase 9 reporting):** Sam needs a quick view of how both businesses are doing. Every number has to come from real records, and nothing new should be stored that could drift.

**Decision:** `public.report_summary(workspace, days)` returns one JSON summary for 30, 90 or 365 days:

- weekly counts (contacts, deals, calls, texts, meetings, listings, requests, bookings);
- open deals and value per stage;
- won/lost and the top lost reasons;
- tasks, listings, alerts, bookings, AZH requests by office and estimates.

It is **SECURITY INVOKER**, so row-level security decides what is counted. It also refuses non-members outright. `/w/[slug]/reports` shows it with stat tiles and single-series weekly charts (tooltips plus a table view), and AZH sees its own measures. There are no new tables.

**Consequences:** numbers are always current. The query cost grows with data, but it is bounded to one workspace and at most 365 days. If it ever gets slow, a nightly rollup table can sit behind the same function.

## ADR-039 — Follow-up sequences: steps come due for a person, nothing sends by itself

**Context (4E):** Phase 4 lists "outreach sequences behind compliance gates". Email sending (Resend) and texting (Twilio) aren't connected, and automated sends are the riskiest kind for TCPA and CAN-SPAM.

**Decision:**

- A sequence is up to 20 steps (email or text), each **due N days after the previous one**. Messages use `{first_name}`, `{last_name}`, `{full_name}`, `{company}` and `{my_name}`, and missing values are flagged before sending.
- Due steps appear under **Outreach → Sequences → Due now** and on the contact's page. A person completes each one:
  - **text** steps go through the gated texting path (ADR-036). A block is recorded and the enrollment doesn't advance;
  - **email** steps open in the person's own mail app (`mailto:`) and are then marked sent. Do-not-contact and unsubscribed contacts are refused, and the email is logged on the timeline;
  - **skip** and **stop** are always available.
- Database triggers end active enrollments the moment a contact is marked do-not-contact or texts STOP. Only writers build or enroll, viewers read, and the caller authors every record (`supabase/tests/h4a_sequences_rls.sql`).

**Consequences:** works today at no cost and can't send anything unattended. Automatic sending can be added later behind the same gates, once Resend and Twilio are live and Sam opts in. It would be a background job completing due steps.

## ADR-040 — Community photos: private bucket, own-folder uploads, paths checked by the database

**Context:** Network (Housing4All) and Community (AZH) posts needed photos (deals, job sites). The Phase 6A plan left them out.

**Decision:**

- Up to **4 photos per post** in a **private** `network-photos` bucket: JPG, PNG or WebP, 5 MB each.
- **Upload:** files go straight from the browser to storage at `<workspace>/<uploader>/<uuid>.<ext>`. Storage policies let the team and active community members upload **only into their own folder** in a community they belong to.
- **Post check:** `network_posts.photo_paths` is checked by a trigger. Every new path must be in the poster's own folder in this workspace, exist in storage, and be a photo file, with at most 4. Existing photos may stay when a post is edited.
- **Viewing:** the team and the community's members can view photos; other workspaces and anon cannot. Pages show short-lived (1 hour) signed links.

**Consequences:** no public image URLs. A deleted post or a failed post can leave an unused file in storage, which is harmless and can be swept later like AZH intake photos (AZH-014). Push notifications for new posts remain a separate item.

## ADR-041 — Community push notifications: opt-in per device, team posts only, off until keys exist

**Context:** the Phase 6A plan left push notifications out (they need a VAPID key pair). Members asked to hear about new deals and events without checking the app.

**Decision:**

- **Opt-in:** members (and staff) opt in per device with **Notify me about new posts and events** in the member app. The browser's push subscription is stored in `network_push_subscriptions`, and only its owner can see it.
- **What notifies:** only **team** posts and events, never members' posts, so nobody can notify the whole community. Notifications go out after the response (`after()`) through `web-push` with the VAPID keys from env (`NETWORK_PUSH_PUBLIC_KEY`, `NETWORK_PUSH_PRIVATE_KEY`, `NETWORK_PUSH_SUBJECT`). The device list comes from `network_push_targets`, which is team-only, skips removed members and the poster, and is capped at 5,000. Devices the push service reports gone (404/410) are dropped.
- **Content:** a notification shows the community name and the post title or "New event: …", with no private data. Tapping it opens the post in the app.
- **Off until keys exist:** with no keys, the button is hidden and the team page says "not connected". The key pair is free (`npx web-push generate-vapid-keys`) and goes into Vercel.

**Consequences:** on iPhone it works once the app is installed to the home screen (Apple's rule). A failed notification never undoes a post.

## ADR-042 — Automatic comps: suggested from data already in the workspace, added by a person

**Context:** comps were entered by hand (ADR-026). The Phase 3A plan left automatic comps for later. Buying a comps feed costs money, and scraping is ruled out. The workspace already holds three kinds of comparable data, each with its source.

**Decision:**

- The analysis page suggests comps, computed on request under the user's session (RLS). Nothing is stored, no migration is needed, and **no outside request is made**. Suggestions come from three places:
  - **Sales on file:** another property's last sale price and date. It is suggested only if the price has a source in `field_sources`. The comp's label is "Last sale on file · {that source}" and its as-of is that source's fetched date.
  - **Comps on other properties:** used as saved, with the same source, link and as-of. Their distance was measured from a different property, so it is dropped.
  - **RentCast comparables** inside the value and rent estimates already fetched for this property. They are listings, so a sale comparable is labeled "list price, not a recorded sale" and has no sale date.
- **Ranking** is one pure module, `src/features/h4a/comps/suggest.ts` (unit-tested):
  - **Filters:** within 3 mi when both sides have coordinates, otherwise the same ZIP, then the same city. 2–4-unit properties are compared with 2–4 units, and 5+ units with 5+ (between 1/4x and 4x). Building types must be compatible. Sales must be from the last 3 years and rents from the last 2.
  - **Score:** a match score out of 100 (location 40, size 30, recency 30), shown on each suggestion.
  - **Skipped:** the property itself, addresses already saved as its comps, and duplicates. Only one suggestion is kept per address and kind, in order of preference: a sale on file, then a saved comp, then RentCast.
- **A person adds them.** Each suggestion has **Add**, and there is an **Add all** button. The browser sends only suggestion keys. The server recomputes the suggestions and saves exactly those rows, so a saved comp always has its source's own numbers. Viewers see suggestions but can't add them. Each add is audited as `comp.create` with `suggested: true`.

**Consequences:** free and always current, and the suggestions get better as Sam's data grows: imported properties with sale dates, verified records, RentCast pulls. Each page view reads at most 2,000 recorded sales and 2,000 saved comps from the workspace. A paid comps feed could be added later as a fourth origin behind the same panel.

## ADR-043 — Spanish message templates: a Spanish version per step, chosen by the contact's language; Spanish opt-out words

**Context:** many of Sam's owners and tenants prefer Spanish (`contacts.language` has been `en`/`es` since Phase 1). Follow-up sequences (ADR-039) had English text only, and inbound texting (ADR-036) recognized only English keywords. Someone who texts ALTO must be opted out just like someone who texts STOP.

**Decision:**

- **Steps:** each sequence step can have a Spanish version (`outreach_sequence_steps.subject_es`, `body_es`), with the same 1,600-character limit for texts. A Spanish subject needs a Spanish message. With no Spanish subject, the English one is used.
- **Choosing a version:** one pure function, `stepForLanguage` (`src/features/outreach/sequences.ts`), unit-tested:
  - a contact with language `es` gets the Spanish version when the step has one;
  - otherwise English is shown with a "Prefers Spanish, but this step has no Spanish version" note;
  - the person can switch before sending.
    The merge fields are the same in both languages. The chosen language is recorded on the email activity (`metadata.language`). Every gate stays as it was, and nothing sends by itself.
- **Inbound keywords:** `public.sms_receive` is replaced with the same signature, and `classifyInboundSms` mirrors it. The whole message, trimmed and case-insensitive, is matched:
  - **ALTO, PARA, PARAR, DETENER, CANCELAR, BAJA** opt out like STOP;
  - **INICIAR, REANUDAR** work like START;
  - **AYUDA** works like HELP.

  A sentence that only starts with one of these words ("Para mañana está bien") stays an ordinary text.

- **Spanish HELP reply:** owners and admins can set `sms_settings.help_reply_es`. AYUDA gets it, falling back to the English reply when none is set, including on Twilio retries. This answers the person who texted, as HELP already does.

**Consequences:** migration `20261112010000_h4a_spanish_templates` is additive (new columns and a replaced function, no drops). Twilio's own opt-out confirmation covers English words only until Sam adds the Spanish words in Twilio's Advanced Opt-Out (`docs/ACCOUNTS.md`). Newsletters and the booking page are still English only, and can reuse the same pattern later.

## ADR-044 — Spanish booking page: language from the browser or the visitor's pick; new contacts remember it

**Context:** Sam's booking page (ADR-035) was English only. Many of his leads prefer Spanish, and follow-ups now have Spanish versions chosen by `contacts.language` (ADR-043).

**Decision:**

- **Language:** `/b/[slug]` and its confirmation page pick Spanish or English:
  - `?lang=es|en` first, when the visitor used the **English / Español** switch;
  - otherwise the browser's Accept-Language header (by q value);
  - otherwise English.

  One pure module (`src/features/h4a/booking/i18n.ts`, unit-tested) holds both languages' text and the Spanish for every message the booking checks can return. Dates use `es-US` (12-hour clock).

- **What's translated:** the app's own text (labels, day and time names, errors, the confirmation and the calendar file's description). The owner's title, intro and location show as typed.
- **New contacts remember it:** the page calls a new 8-argument `booking_public_book(…, p_language)`. It books through the unchanged 7-argument function (same checks, limits and lock). When the language is `es`, it marks the contact Spanish **only if this booking just created it**, so a contact the team already knows keeps the language they set. An unknown language is refused.

**Consequences:** additive migration `20261113010000_h4a_spanish_booking` (a new overload, nothing dropped). Spanish leads who book get Spanish follow-ups without anyone re-tagging them. A Spanish version of the owner's own text would need new settings columns, and can come later if Sam wants it.

## ADR-045 — Spanish newsletters: one issue, two versions, chosen per recipient

**Context:** newsletters (ADR-028) were English only. Sequences, booking and texting now handle Spanish (ADR-043/044), and `contacts.language` says who prefers it.

**Decision:**

- **Two versions:** a newsletter can carry a Spanish version (`subject_es`, `preheader_es`, `body_es`). A Spanish subject and message go together, and a Spanish preview line needs a message (checked by the form and the database).
- **Who gets which:** at send time each recipient gets the version for their `contacts.language`: Spanish when they prefer Spanish and the issue has one, otherwise English. One pure function, `newsletterVersion` (`src/features/outreach/render.ts`), decides, and it is unit-tested. The audience is the same and every gate is checked the same; only the words change.
- **CAN-SPAM in both languages:**
  - the footer's fixed words and the default "why you're receiving this" line are translated;
  - the mailing address and the one-click unsubscribe stay in every email;
  - Spanish emails link to `/unsubscribe/<token>?lang=es`, so the unsubscribe page and its confirmation show in Spanish. Without the link parameter, the page follows the browser's language.
- **Logged:** `newsletter_sends.language` records which version each recipient was sent. It is set at insert and can't be edited.
- **Editor:** the editor shows how many sendable contacts prefer Spanish, and the preview has an English / Español switch.

**Consequences:** additive migration `20261114010000_h4a_spanish_newsletters`. Nothing sends until Resend is connected, as before. If an issue has no Spanish version, Spanish speakers get English and the audience check says so.

## ADR-046 — Crexi email reader: verified on real emails; no address means no listing

**Context:** the Crexi reader (ADR-020) was a placeholder built from a made-up email. Michael shared four real Crexi listing emails ("You've shared …") from Sam's account. On those emails the placeholder misread numbers as addresses: "27,026" sq ft became address "27", city "026", at **high** confidence.

**Decision:**

- **Verified reader:** a new `crexiParser` (`src/features/h4a/email/parsers/crexi.ts`, same key `crexi-new-listing`, `formatStatus: "verified"`). It reads Crexi's real layout:
  - the "Property Details" label/value block: asking price, units, year built, cap rate, square footage, lot size in acres × 43,560, APN, property type and price per unit;
  - the first name under "Listing Contacts" as the broker. Other contacts go in a note, and Crexi's footer is never read as a broker.
- **Address only from a street line:** the address comes only from the subject ("You've shared 1145 4th Ave, Chula Vista, CA 91911") or a header line that starts with a street number. It is never taken from the numeric detail fields. When the city is missing, it comes from a "|" segment that is exactly a San Diego County city ("Just Listed | 37 Units | Escondido").
- **No address, no listing:** Crexi sometimes leaves the address out entirely (2 of the 4 samples). Then no listing is created, and the email gets a note with the title, units, price and APN, asking a person to add it by hand. (ADR-051 adds "Add this listing" for these emails.)
  - A new optional `EmailParser.explainEmpty()` returns that note.
  - Returning a note stops the generic fallback from guessing at the same email.
- **No tracking links:** Crexi's links are all `email.notifications.crexi.com` tracking redirects tied to Sam's account, so `listing_url` stays empty and a note points to the original email.
- **Fixtures:** the real emails are not in the repo. `fixtures/crexi-emails.ts` reproduces the four layouts with made-up values, in both renderings the HTML reader produces ("Label | Value" on one line, or the label and value on separate lines).

**Results on the four real emails:**

| Email                           | Before (placeholder)           | After                                                           |
| ------------------------------- | ------------------------------ | --------------------------------------------------------------- |
| 1145 4th Ave, Chula Vista       | correct                        | correct, plus lot size and broker                               |
| 345 East Park Avenue, Escondido | "345 East Park", no city       | full street and Escondido, high confidence, lot size and broker |
| Vista Shores (81 units)         | address "27", city "026", high | no listing, plus a note to add by hand                          |
| Clearbrook Terrace (41 units)   | address "37", city "417"       | no listing, plus a note to add by hand                          |

- **Gmail forwards (added after the first live test):** a forward from Gmail arrives with a plain-text copy, and the app reads that copy. Its layout differs: details are "Label Value" on one line, links are "<https://…>" lines, and images are "[image: …]". The reader removes the link and image markers and matches the known Crexi labels at the start of a line. The forwarder's signature comes after Crexi's footer, so it is never read. Fixture: `CREXI_GMAIL_FORWARD`.

**Consequences:** no migration. LoopNet is still a placeholder until real LoopNet samples arrive. Crexi's saved-search digest emails, which may hold several listings, haven't been seen yet; if their layout differs, they fall to the generic reader with a review flag until a sample is added.

## ADR-047 — Training section: YouTube Unlisted videos, embedded, with "Mark as watched"

**Context:** Sam's team needs short how-to videos inside the app (docs/TRAINING-VIDEOS.md). Videos get re-recorded whenever a feature changes, so swapping one in can't need a developer. Keanu's rule: build everything free.

**Decision:**

- **Hosting:** each video is uploaded to Sam's YouTube channel as **Unlisted** and embedded. The app stores only the 11-character video id, never the file, so there's no storage or streaming cost and Sam owns the channel.
- **Embed:** `youtube-nocookie.com` (privacy-enhanced; no YouTube cookies until play), lazy-loaded, with a descriptive iframe title.
- **Tables** (migration `20261206010000_h4a_training.sql`):
  - `training_videos`: section, title, youtube_id (checked `^[A-Za-z0-9_-]{11}$`), length, audience (`everyone` | `admins`), written steps, order.
    - Members read.
    - Videos marked `admins` are visible only to owners and admins, enforced by RLS, not just hidden in the UI.
    - Only owners and admins add, change or remove videos.
  - `training_views`: one row per person per video.
    - People mark and unmark only their own, and only on videos they can see.
    - Owners and admins read everyone's, which is how Sam sees who trained.
- **Pasting a link:** owners and admins paste any YouTube link (watch, youtu.be, shorts, embed, live, or a bare id). `parseYouTubeId` extracts the id, and anything else gets a plain-English error.
- **Sections:** a fixed list per company in `src/features/training/training.ts`, each starting with _Getting started_. A video saved under a section later removed from the list still shows, at the end.
- **Menu:** Training is in the Admin group for both companies. Every role can open it.
- **Audit:** adding, changing and removing a video write `audit_log`. Watched marks don't, because the `training_views` row is itself the record and viewers can't write the audit log.

**Consequences:** RLS suite `supabase/tests/h4a_training_rls.sql` (20 checks). Live update: `docs/db-updates/2026-12-training.sql` plus `-verify.sql`. YouTube's own watch analytics stay in Sam's YouTube Studio; "Mark as watched" is a self-report, not proof of viewing.

## ADR-048 — AI receptionist: the AI's call leg folds into its parent call

**Context:** when nobody picks up, Twilio dials the ElevenLabs agent over SIP. That is a child call with its own CallSid. ElevenLabs' post-call webhook reports that child SID (`metadata.phone_call.call_sid`), so `receptionist_record_call` made a second `receptionist_calls` row and a second "Call back…" task for one call.

The report's caller name was also lost. The parser only read `analysis.data_collection_results.caller_name.value`, and production saved `caller_name = null` while ElevenLabs showed "Michael Test". The raw production payload wasn't available when this was fixed.

**Decision:**

- **Learn the child SID from Twilio.** On the after-ai step, Twilio's `<Dial>` result includes `DialCallSid`, the AI leg's SID. The parent row stores it in a new `receptionist_calls.ai_call_sid` column.
- **Mark the AI's report as an AI leg.** The ElevenLabs webhook sends `ai_leg: true` for phone calls. `receptionist_record_call` then finds the parent:
  1. by `ai_call_sid`;
  2. otherwise, by the same caller and line within 3 minutes, on a parent that has no transcript yet. The parent row is always written first, when the call starts.
- **Fold in a report that arrived early.** If the report came before the after-ai step and made its own row, the after-ai step merges that row into the parent. The leg row and its activity are removed, and its task too, if still open. Result: one row and one task per call.
- **Keep the parent's numbers.** The AI leg's length never replaces the whole call's length. When the name and summary arrive after the task was created, the still-open task's title ("Call back Michael Test") and notes are updated.
- **Read the caller name from any payload shape.** `extractCallerName` reads the name:
  - from an object keyed by id, a list, or the `*_list` variant;
  - keyed by `caller_name`, a display name like "Caller Name", or other name ids;
  - with the value as a string, a number, or nested.
- **Log the id list when no name is found.** The log carries field ids only, never values, so the real shape can be confirmed.
- **No settings change.** Nothing in Twilio, ElevenLabs or the env changes; the TwiML is unchanged.

**Consequences:** migration `20261217010000_h4a_receptionist_ai_leg_merge.sql`, which is additive: one nullable column, one partial index, and the function replaced. The SQL suite `supabase/tests/h4a_receptionist_merge.sql` covers every arrival order (13 checks). Live update: `docs/db-updates/2026-12-receptionist-ai-leg-merge.sql` plus `-verify.sql`.

Rows duplicated before this fix stay as they are. Merging them is a separate, one-off cleanup.

## ADR-049 — AI receptionist: the caller's contact takes the name the AI learns

**Context:** `receptionist_record_call` matches the caller to a contact by phone number, or creates one, as soon as the call starts. At that point only Twilio has reported in, so a new caller's contact was named "Caller". ADR-048 put the AI's caller name on the call and the task, but the contact kept the placeholder.

**Decision:** once a call has a caller name, `receptionist_record_call` renames the contact. Only the receptionist's own placeholder is renamed; it must have all of these:

- first name "Caller";
- no last name;
- source "AI receptionist";
- tag "receptionist";
- not deleted.

A contact a person created or named is never touched. The name is split on the first space into first and last name, the same way new contacts are named.

**Consequences:**

- Migration `20261218010000_h4a_receptionist_contact_name.sql` replaces the function only, with no schema change.
- The merge suite adds two checks: the placeholder is renamed, and a contact a person named keeps its name.
- The e2e production-sequence test checks the contact's name.
- Live update: `docs/db-updates/2026-12-receptionist-contact-name.sql` plus `-verify.sql`. It refuses to run before the ADR-048 update.

## ADR-050 — Booking page: optional SMS opt-in, recorded as express consent

**Context:** a lead who books a call is a warm lead Sam will want to text. The booking page collected a phone number but no consent, so the compliance gate (`contacts.sms_consent`) stayed at `none`, and the lead could only be texted after consent was collected some other way.

**Decision:** the booking page shows an optional, unticked "Text messages (optional)" box under the phone field.

- **Shown only when both policy links are set.** An owner or admin adds a privacy policy link and an SMS terms link in Calendar → Booking page settings. Both must be full `https://` links. With either missing, the box is hidden and the database refuses consent, so no lead agrees to terms that aren't published. The links come from settings because the policies live on Sam's website, a separate project.
- **The sentence is built on the server**, in English or Spanish, naming the business. It covers the purpose, the varying frequency, message and data rates, STOP and HELP, and says consent isn't required to book. The browser sends only ticked or not.
- **Consent needs a phone number.** Ticking the box without one shows "Add a phone number to get text messages".
- **What is recorded** (new 10-argument `booking_public_book`):
  - the booking stores `sms_consent` and the exact sentence the lead saw;
  - the contact moves from `none` to `express`, with the time and source "Booking page (/b/{slug})";
  - a note on the contact's timeline records the agreement.
- **Stronger consent is never downgraded.** A contact already at `express` or `written` keeps it. A STOP in `outreach_suppressions` stays in force: ticking the box never lifts it.
- **Only the public page can record consent.** A check constraint ties `bookings.sms_consent` to `source = 'booking_page'`, and staff can't update the consent columns.
- **Sends nothing.** No text or email goes out on booking. Outbound texts still go through the Phase 4 gates (STOP, quiet hours, DNC).

**Consequences:**

- Migration `20261220010000_h4a_booking_sms_optin.sql`, additive only: two link columns on `booking_settings`, two consent columns on `bookings`, `booking_public_sms_optin(slug)` and the new overload. The 7- and 8-argument functions are unchanged.
- SQL suite `supabase/tests/h4a_booking_sms_optin_rls.sql` (22 checks) with its wrapper; the e2e booking spec covers the hidden box, the settings, the phone error, the recorded consent, the calendar badge and 390px.
- Live update: `docs/db-updates/2026-12-booking-sms-optin.sql` plus `-verify.sql`. It refuses to run before the ADR-049 update.
- The box stays hidden in production until Sam's real privacy policy and SMS terms links are entered.

## ADR-051 — Crexi emails without an address: "Add this listing"

**Context:** Crexi's "You've shared …" emails often leave out the street address (ADR-046's "no address, no listing"). The first real forward to Housing4All, a 41-unit building at $13.25M, came in this way. The email stated price, units, cap rate, year built, square footage, lot size, APN and broker, but the only way to use it was to retype every number in **Add a listing**. Those numbers were then labelled "Entered by" instead of coming from Crexi. The county lookup that could turn the APN into an address isn't connected (ADR-024), and there's no free source for it.

**Decision:** the email page shows an **Add this listing** card when the email is in a known format but left the address out.

- **The parser offers the facts, never an address.** A new optional `EmailParser.partial()` returns what the email states, without an address, plus the property's name. Crexi implements it with the same field reader as `parse()`. `parsePartial(email)` returns nothing when the email already has a full listing, isn't a known format, or is a Gmail confirmation.
- **The person types the street address, city and ZIP.** The card shows the facts it will copy and asks them to check the address first.
- **Every value keeps its true source.** The server action makes two writes through the existing functions, with no schema change:
  1. the typed address as a manual entry ("Entered by" them; dedupe applies, so a building already in Deal Finder is reused);
  2. the email's other facts onto that listing, sourced to the email ("Crexi alert", or "(pasted)") and linked to it, then scored against the buy box.
- **The email is updated:** it is marked parsed with one listing, its notes record that the address was typed in, and the card disappears.
- Owners, admins and agents (anyone who can add listings) see the card; viewers don't.

**Consequences:** no migration. Unit tests cover `parsePartial` (both no-address layouts, the Gmail forward, and the emails it must refuse). An e2e test covers the card: the required address, the sources on each field, the email's new state, and 390px. The production email from Nov 13 can be added from its page once this is live.

## ADR-052 — Receptionist: one line and one AI agent per business

**Context:** the AI receptionist (Phase 7A) served Housing4All only. Its page sat behind the real-estate check, and the AI agent's SIP address was one app-wide setting (`RECEPTIONIST_AI_SIP_URI`). AZH Builders wants its own line. Calls are already filed per workspace by the token in each webhook URL, and the tables carry `workspace_id` with RLS. Two things were shared: the agent address, and the ElevenLabs webhook secret. ElevenLabs lets each agent override the post-call webhook (Settings → Security), and each webhook has its own signing secret.

**Decision:**

- **Receptionist in both menus.** The page works for any business type, and AZH's menu has it.
- **Each business can have its own agent.** A new optional column, `receptionist_settings.ai_sip_uri`, is set by owners and admins in Setup. Only `sip:` and `sips:` addresses are allowed. Unanswered calls go to the workspace's own agent, else to the app-wide one, else to voicemail. Housing4All keeps working unchanged with the env value.
- **Several ElevenLabs webhook secrets.** `ELEVENLABS_WEBHOOK_SECRET` takes a comma-separated list, and a post-call request is accepted if it matches any of them. AZH's agent posts to AZH's own token URL with its own secret, so its calls are filed in AZH.
- **Forwarded calls show the number that was called.** Forwarding now uses the business number the caller dialled as the caller ID, falling back to `TWILIO_CALLER_ID`. AZH staff then see AZH's number, not Housing4All's.
- **Costs:** none new. It uses AZH's existing +1 915-336-0730 and the ElevenLabs Free plan's 15 shared minutes a month. A paid ElevenLabs plan is only needed if the calls outgrow that.

**Consequences:**

- Migration `20261221010000_azh_receptionist_ai_agent.sql`, additive: one nullable column with a check, and `receptionist_config` returns it.
- SQL suite `supabase/tests/azh_receptionist_agent_rls.sql` (11 checks) with its wrapper.
- An e2e test: AZH's menu, its own agent, a call routed to it, a post-call signed with AZH's own secret, and the call filed in AZH and not Housing4All.
- Setup steps are in `docs/ACCOUNTS.md`.
- Live update: `docs/db-updates/2026-12-azh-receptionist-agent.sql` plus `-verify.sql`.

## ADR-053 — A second ElevenLabs webhook secret in its own variable

**Context:** ADR-052 made `ELEVENLABS_WEBHOOK_SECRET` a comma-separated list. But that variable is Sensitive in Vercel, so its current value (Housing4All's webhook secret) can't be read back to append AZH's. Re-entering it would mean recreating Housing4All's working webhook.

**Decision:** the app also reads `ELEVENLABS_WEBHOOK_SECRET_2` and accepts a post-call request signed with any secret from either variable. AZH's webhook secret goes there; Housing4All's variable is left untouched. The comma-separated form still works.

**Consequences:** one more optional env var; no database change. The e2e suite now signs AZH's post-call with the second variable.

## ADR-054 — Receptionist: a call that switches to Spanish is Spanish

**Context:** AZH's first test call started in English. The caller asked "¿Puedes hablar español?" and the agent switched to Spanish, but the call was saved as English. ElevenLabs' `main_language` is the language the call started in, and the app's fallback word check never matched "español": it compares text with accents removed, but its word list held the accented spelling.

**Decision:** a new `callLanguage(reported, callerText, agentText)` decides the language. A call is Spanish if ElevenLabs says Spanish, or if the caller or the agent clearly spoke Spanish: the word "español", or two different common Spanish words. A single Spanish-looking word, such as a place name like "Casa de Oro", isn't enough. Otherwise ElevenLabs' language is used, then the old guess. The word list is now accent-free.

**Consequences:** routing by language and the Calls list now treat these calls as Spanish, so Spanish speakers are easy to spot for callbacks. No database change. Calls already saved keep their language.

## ADR-055 — Receptionist: forwarded lines go straight to the AI

**Context:** Sam's real numbers will ring people first at the phone company (Ooma's ring group for AZH 619-202-0679; a T-Mobile "forward if no answer after ~10 seconds" for Housing4All 619-843-1663) and only then forward to the Twilio receptionist numbers. If the app also rang a person first, callers would hear a second round of ringing, and if a route's forward-to number were the office line itself, the call could loop back.

**Decision:** a new per-business setting `receptionist_settings.ring_first` (default on, so nothing changes until someone flips it). The receptionist page shows it as "The phone company rings our staff first — the AI answers right away". The voice webhook decides with `shouldRingFirst()`:

- no forward-to number → AI (as before);
- the forward-to number is the caller's number or the number the call was forwarded from (Twilio `ForwardedFrom`) → AI, never dial it (loop guard);
- AI receptionist turned off → ring people (as before);
- the setting is off, or Twilio says the call was forwarded → AI right away;
- otherwise → ring people while open, as before.

Each call is filed under the right business by the webhook link configured on the Twilio number that was dialed (one link per workspace, ADR-052), so forwarding doesn't change which business a call belongs to.

**Consequences:** one additive column (migration 20261222010000); `receptionist_config()` returns it. Today neither live line has a forward-to number, so calls already go straight to the AI; this setting keeps it that way once routes are added.

## ADR-056 — Receptionist morning summary

**Context:** Sam decided on 11/17 that each business gets a morning summary of yesterday's calls that no person picked up, replacing GoHighLevel's missed-call text-back. The app has no server master key (ADR-007, ADR-022), so a scheduled job can't simply read every workspace.

**Decision:**

- A new table `receptionist_digest_settings` per business: on/off (off by default), up to 5 phone numbers and 5 email addresses, and what to do on a day with no missed calls (skip, or send "no missed calls"). Owners and admins change it; members can read it.
- An Inngest job runs at 7:30 AM Pacific. It reads `RECEPTIONIST_DIGEST_KEYS`, one key per business. An admin makes each key on Receptionist → Setup → Morning summary; only its SHA-256 is stored. With a key, the job can do two things for that business only:
  - claim one day's summary with `receptionist_digest_claim`, which hands out each day once and allows a retry after a failure or a stuck run;
  - record the result with `receptionist_digest_finish`.
- The summary lists calls the AI answered, voicemails and missed calls between midnight and midnight in the business's time zone. Each call shows the time, caller name and number, the AI summary, a "possibly urgent" keyword flag (English and Spanish), and whether a callback task was made.
- Texts go out through the business's texting settings (its messaging service or number). Email is a second channel that turns on only when `RESEND_API_KEY` and `RECEPTIONIST_DIGEST_EMAIL_FROM` are set.
- Nothing is ever sent from a Vercel preview, because previews share the production database.
- "Send a test now" sends yesterday's summary, marked [TEST], to the saved recipients under the admin's own session. It doesn't count as the day's real summary.

**Consequences:** one new table and three functions (migration 20261223010000). To switch it on: make a key for each business, put both keys in Vercel, add the recipients and tick "Send". Recipients are data, never code: no phone numbers are in the code or migrations. Each text costs about a cent.

## ADR-057 — Receptionist: the AI books calls on the booking page

**Context:** Sam wants callers to be able to book a call with the team while they're talking to the AI receptionist. The app already has its own booking page (`/b/<slug>`), with hours, notice, meeting length, conflicts, rate limits, contact matching and a task for the host. Google Calendar sync comes later.

**Decision:**

- Two ElevenLabs "webhook" tools call `POST /api/receptionist/tools/<token>/availability` and `/book`. Each request is checked twice:
  - the business's receptionist token in the URL (only its SHA-256 is stored, the same as the call webhooks);
  - the `RECEPTIONIST_TOOL_SECRET` header.
    Unset secret ⇒ "not connected".
- The database functions `receptionist_ai_slots` and `receptionist_ai_book` answer only when both are on:
  - the new per-business switch `receptionist_settings.ai_booking` (off by default);
  - that business's booking page.
- Booking goes through `booking_public_book`, so every booking-page rule applies. The booking's note says the AI made it, a Spanish-speaking caller's new contact is marked Spanish, and there's an audit entry.
- Answers are short instructions the agent can say. A refusal returns `ok: false` with what to say instead, never an internal error.
- Only Housing4All has a booking page, so AZH's agent gets "take a message".

**Consequences:**

- One additive column and two functions (migration 20261224010000).
- One new free env var.
- The ElevenLabs agent setup is a manual step: `docs/RECEPTIONIST-AGENT-TOOLS.md`.
- The mid-call transfer tool (next) uses the same endpoint and secret.

## ADR-058 — Receptionist: the AI transfers a caller to a person

**Context:** Callers sometimes need a person right away. The AI answers on a SIP leg that Twilio dialed from the caller's call, so only Twilio can move the caller. AZH's office manager left on 12/17, so nobody is named to take transfers yet.

**Decision:**

- A third agent tool, `POST /api/receptionist/tools/<token>/transfer`, with the same two checks as the booking tools (token in the URL, `RECEPTIONIST_TOOL_SECRET` header).
- Per-business switch `receptionist_settings.ai_transfer` (off by default) and a transfer number `transfer_to`. If the caller names a department (route) that has a number, the call goes there instead.
- `receptionist_ai_transfer_start` finds the live call: by the AI leg's SID, else the caller's newest unfinished call from the last hour. It never sends a call back to the caller or to the line itself, and it records the AI leg's SID so the AI's report still lands on the same call (ADR-048).
- Business hours are checked in the app with the same rule as ringing people first. After hours the AI takes a message.
- The app claims the transfer first (`receptionist_transfer_update` → `calling`, once per call), then replaces the live call's TwiML through Twilio's REST API: a short "One moment" line, then a 20-second `<Dial>` to the person. If Twilio refuses, the transfer is marked `failed` and the AI takes a message.
- Twilio's result (`after-transfer` step):
  - answered → `answered`, and the callback task is closed (a trigger also closes one made later);
  - not answered → `no_answer`, and the caller hears that someone will call back. The task stays open.
- The call log shows who the call went to and whether they picked up.

**Consequences:**

- Additive: two settings columns, three call columns, two functions, one trigger (migration 20261225010000). No new env var; it uses the Twilio credentials texting already has.
- Twilio charges the usual per-minute rate for the transferred leg.
- It stays off until Sam names who takes transfers (`WAITING-ON-SAM.md` W4), and the tool is added to each ElevenLabs agent (`docs/RECEPTIONIST-AGENT-TOOLS.md`).

## ADR-059 — Deal alerts by text, opt-in per person

**Context:** Contract module 3 promises instant alerts by text and email. Alerts already show in the app, and the owner email is built but off behind `H4A_ALERT_EMAILS`. Texting (Phase 4) has Twilio, a registered sender ("Sams 4 All" A2P brand), STOP handling and quiet-hours rules. A large CSV import can create dozens of alerts at once.

**Decision:**

- Each person opts in for themselves on the Alerts page: their own mobile number, a consent tick (stamped `consent_at` by a trigger whenever texts are turned on or the number changes), and quiet hours 9 PM–8 AM Pacific (on by default). Nobody, not even an admin, can see or change someone else's setting (`h4a_alert_text_prefs`, own-row RLS).
- One text per person per batch: a single match is described with a link to it; several become "N new matches: top 3 … +N more" with a link to Alerts. Always ends "Reply STOP to opt out." and never runs past two segments.
- Sent from the workspace's texting number (Settings → Texting). Only alerts made in the last 15 minutes count, only current members are texted, and at most 20 texts per person per day.
- Quiet hours: the text is held back and logged as `skipped`; the alert is still in the app. Held texts are not sent later.
- Every send, failure and skip is logged in `h4a_alert_texts` (people see their own; admins see all). Logging only works for someone who opted in, at the number they gave.
- Works from every intake path: paste, manual entry, CSV import (signed-in, `h4a_alert_text_targets` / `h4a_alert_text_log`) and forwarded email (workspace token, `h4a_inbound_alert_text_*`).
- Off unless `H4A_ALERT_TEXTS=on`, Twilio is connected and a texting number is set. Never sends from Vercel previews (they share the production database). A failed text never fails the import.

**Consequences:**

- Additive: two tables, one trigger, six functions (migration 20261226010000).
- Twilio charges per text (about $0.01 each with carrier fees). The 20/day cap bounds it.
- These are texts to Sam's own team about their own leads, with recorded consent and STOP, not outbound marketing.

## ADR-060 — Printed letters: mail merge in the browser, nothing stored or mailed by the app

**Context:** Direct mail is a core channel for multifamily owners (Housing4All) and homeowners (AZH). A mail vendor costs money and is Sam's choice (CONTRACT-STATUS X2). The team needs letters it can print and post today.

**Decision:**

- **Outreach → Letters**: write one letter (merge fields `{first_name}`, `{last_name}`, `{full_name}`, `{company}`, `{my_name}`), pick the audience the same way as newsletters (tags, roles, Network/Community members), and print.
- **Print letters** opens a print-ready document, one letter per page: return address from Outreach settings, date, the person's mailing address, the letter, and the sign-off. **Print address labels** makes Avery 5160 sheets (30 per page) for the same people.
- **Skipped, with the reason:** contacts marked do-not-contact, and contacts without a usable mailing address (a street plus a ZIP, or a city and state). The list links to each person so the address can be fixed.
- **No database change.** The draft is kept in the browser that wrote it (localStorage). Each print is recorded in the audit log (`letters.printed` / `letters.labels_printed`, with the count and audience). Up to 500 letters per print.
- Built in pure functions (`src/features/outreach/letters.ts`): every value is HTML-escaped, so a contact's name or address can't inject markup.

**Consequences:** free, works for both businesses now, and needs no account. Saved letter templates come with the templates library. A mail vendor (Lob, PostGrid, etc.) could later take the same rendered letters, once Sam picks one and approves the cost.

## ADR-061 — LinkedIn drafts: write and copy in the app, send on LinkedIn

**Context:** Sam reaches owners, brokers and GCs on LinkedIn. LinkedIn's API doesn't allow sending messages for this use, and automating or scraping LinkedIn is against its terms (and our no-scraping rule).

**Decision:**

- A **LinkedIn** card on each contact: a starter **connection note** or **message** for the business (Housing4All or AZH), filled in for this person with the same merge fields as sequences, editable.
- A live character count against LinkedIn's limits (300 for a connection note, 8,000 for a message). Over the limit, Copy and Log are disabled.
- **Copy** puts it on the clipboard. **Find on LinkedIn** opens LinkedIn's own people search for the name and company in a new tab. The app never signs in to, reads or sends anything on LinkedIn.
- **I sent it: log it** adds "LinkedIn message sent: …" to the contact's timeline (a note with `metadata.channel = linkedin`) and the audit log.
- Hidden for do-not-contact contacts (the server refuses too) and for viewers. No database change.

**Consequences:** free and allowed by LinkedIn. Saved custom drafts come with the templates library.

## ADR-062 — Outreach templates library, with an optional "AI improve"

**Context:** Sam and Vianney reuse the same wording for owner emails, texts, letters and LinkedIn notes. GoHighLevel keeps these as snippets; leaving GHL needs a home for them. Sam also asked for help polishing wording.

**Decision:**

- New table `outreach_templates` (migration `20261227010000`): name, channel (email, text, letter, LinkedIn), subject (email only), body with merge fields. Length limits match each channel (text 1,600, LinkedIn 8,000). Members read; owners, admins and agents add and edit, signed with their user id. A template's channel and workspace can't change.
- **Never removed, only archived** (`archived_at`): archived templates leave the pickers but stay listed, so past wording stays traceable. No delete permission is granted.
- **Outreach → Templates** lists, adds, edits, archives and restores. **Start from a template** pickers in Letters and on each contact's LinkedIn card (filled in for that person).
- **AI improve** (Claude Opus 5.5, structured output, low effort, server-side fallback if a request is declined) suggests better wording. It sends only the template's text, never contact details, and the person decides whether to use the suggestion. A suggestion that drops or invents a merge field, or doesn't fit the channel, is not shown. Writers only; each use is audit-logged (`template.ai_suggested`).
- **Off until connected:** the button shows only when `ANTHROPIC_API_KEY` is set (the same key as AI deal summaries, ADR-027); otherwise the card says "Not connected". Templates work without it.

**Consequences:** free except AI improve, which bills Sam's Anthropic account per use (a few cents at most per suggestion) once he adds the key. Sequences and newsletters keep their own text for now; a template picker there is a small follow-up.

**Follow-up (12/21):** **Start from a template** is also on each sequence step (email or text templates that fit the step) and on newsletters. Newsletters are the same for everyone, so only email templates with no merge fields are offered there. Picking one copies the wording in; the sequence or newsletter keeps its own copy, so editing the template later doesn't change it.

## ADR-063 — Text broadcast, built switched off

**Context:** GoHighLevel lets Sam text a group at once. Leaving GHL needs the same, but a group text is marketing under the TCPA: it needs written consent, opt-out, quiet hours and do-not-contact checks. Rule 4 of CLAUDE.md keeps sending behind those gates.

**Decision:**

- **Outreach → Text broadcast**: write one text, pick the audience (tags, roles, Network/Community members), **Check who gets it**, then **Send to N** after confirming. Sending happens only when a person clicks Send; nothing is scheduled.
- **Who gets it:** only contacts with **written** texting consent, a mobile number, no STOP, not do-not-contact, and only inside texting hours. People sharing a number are texted once. The check shows who is skipped and why.
- **Opt-out:** "Reply STOP to opt out." is added unless the message already mentions STOP. The words are the same for everyone (only `{my_name}` is filled in), within 1,600 characters.
- **Same path as one-to-one texts:** the delivery code was moved into one shared helper (`server/sms-deliver.ts`) used by both. Each text is queued through the database guard, which re-checks every gate and the daily limits (300 per workspace, 10 per contact). Then Twilio is called and the result is recorded, and the text goes on the contact's timeline. A broadcast sends at most 100 texts and stops at the first daily-limit refusal. It is refused if the audience changed since the check. An audit entry (`sms.broadcast`) records the counts.
- **Off by default:** the page says "Off" until `H4A_TEXT_BROADCAST=on` is set. Texting (Twilio + the workspace's texting switch) must also be on. No database change.

**Consequences:** ready for when Sam approves group texting. Each text costs Twilio's per-message rate on Sam's account. Contacts need written consent recorded first, so imported GHL contacts without it are skipped.

## ADR-064 — GoHighLevel exit: notes come across too

**Context:** Before Sam leaves GoHighLevel, everything he relies on there must be in the app. A check of the import (work item 9) found tags (on every contact) and pipeline stages (through the stage-mapping screen) already come across. Contact **notes** did not, because GHL keeps them behind a separate call per contact.

**Decision:** a third import step, **3. Notes**, on Settings → Integrations → GoHighLevel.

- It reads each GHL contact's notes (`GET /contacts/{id}/notes`, covered by the existing `contacts.readonly` permission).
- It finds the contact here by GHL id, then by email or phone, and adds each note to that contact's timeline as a note, dated when it was written in GHL.
- HTML is stripped to plain text.
- Each GHL note is copied once (`metadata.ghl_note_id`), so re-running is safe. It pages 25 contacts at a time and waits out GHL's rate limit.
- No database change.

**Consequences:** contacts, tags, DND/opt-outs, opportunities, stages and notes all move over. Not moved: GHL conversations (texts/emails) and calendars, which Sam keeps in GHL until he switches messaging over (see the replacement forms work in item 9).

## ADR-065 — Web forms that replace the GoHighLevel forms

**Context:** Sam's websites use GoHighLevel forms, which stop working when GoHighLevel is cancelled (work item 9). The AZH contact form and the 48-hour project survey are already covered by the app's request form (`/r/<slug>`, ADR AZH-005/AZH-012). Two forms had no replacement: the **seller lead form** (Housing4All) and the **job application** (AZH).

**Decision:** one public form per workspace at `/f/<slug>` (plus `/f/<slug>/embed` for an iframe on Sam's own websites), switched on in Settings → Seller form / Job form.

- Housing4All workspaces get the seller form (name, phone, email, property address, units, timeline, message). Each submission matches or creates a contact (role seller, tag `web-seller-form`) and adds a callback task.
- AZH workspaces get the job application (position from a list the admin edits, years of experience, message). Each one becomes a review task. Applicants are not added to the CRM.
- New tables `web_form_settings` (off by default, admin-only changes) and `web_form_submissions` (members read, writers mark reviewed or archived, nothing can be deleted through the API).
- The public writes only through the SECURITY DEFINER function `web_form_submit()`, which re-validates everything and rate-limits: 5 an hour per visitor (salted daily IP hash, never the raw IP), 3 an hour per phone, 60 per 10 minutes per workspace. A hidden honeypot field drops bots.
- Texting consent is optional, appears on the seller form only when the booking page's privacy policy and SMS terms links are set, and the wording is built on the server from the business name. Consent only upgrades a contact from "none".
- Nothing is sent to the person who fills in the form.

**Consequences:** with this and ADR-064, every GoHighLevel form and the data import have an in-app replacement. Swapping the forms on the live websites (thehousing4all.com, azhbuilders.com) is a manual step once Sam's OK'd: paste the embed code from the settings page. Needs a database update (`docs/db-updates/2026-12-h4a-web-forms.sql`).

## ADR-066 — Google review requests: a ready-to-send message, sent by a person

**Context:** Housing4All's Google Business Profile has 3 reviews; AZH has 42 (CONTRACT-STATUS M4). AZH's project pipeline ends in a **Review** stage, and Sam's team asks happy clients for reviews by hand. Rule 4 of CLAUDE.md keeps the app from sending messages by itself.

**Decision:**

- One new optional setting, `outreach_settings.google_review_url` (migration `20261229010000`): the "Ask for reviews" link from the business's Google Business Profile. Only `https://` links of 500 characters or fewer, without spaces. Owners and admins set it in **Settings → Outreach → Google reviews**; the table's existing rules apply.
- An **Ask for a Google review** card on each contact page (writers only), with a starter message per business (Housing4All or AZH) by email or text, filled in for the person with the link. The person can edit it, **Copy** it, or open it in their own email (`mailto:`) or texts (`sms:`), then **I asked: log it** puts "Asked for a Google review" on the timeline and in the audit log (`review_request.logged`).
- The same gates as all outreach: email needs no do-not-contact, unsubscribe or do-not-send entry (the newsletter footer rules don't apply to a personal email); a text needs **written** consent, no STOP, a mobile number and texting hours, the marketing rule, to be safe. A failed check shows its reason and disables Copy, Open and Log for that channel. Hidden for do-not-contact contacts (the server refuses too).
- Without a link, the card points to Settings → Outreach.

**Consequences:** free, no account needed, nothing is sent by the app. Needs a database update (`docs/db-updates/2026-12-h4a-review-requests.sql`); until it's applied on production, saving Settings → Outreach would fail, so the PR merges only after the update.

## ADR-067 — Reviews to ask: a list built from won deals

**Context:** ADR-066 put a review request card on each contact page, but nobody would remember which clients to ask. The pipelines already say who is a happy client: AZH's Won, In Progress, Complete and Review stages, and Housing4All's Closed stage (every stage marked "won").

**Decision:** a **Reviews** tab under Outreach (`/outreach/reviews`), read-only, with no new tables:

- **To ask:** the main contact of each deal in a won stage, reached within the last 365 days, with no "Asked for a Google review" logged yet. One row per person (their latest won deal), newest first. Do-not-contact people are left out and counted; people with no email or phone are flagged. **Ask** opens the contact's review card (`/people/<id>#review`).
- **Already asked:** people with a logged review request, latest first (the last 50 shown).
- "Asked" means an activity with `metadata.channel = 'review_request'`, the one written by **I asked: log it** (ADR-066). The logic is the pure `reviewQueue()` in `src/features/outreach/review-queue.ts`.

**Consequences:** free, no database update, nothing is sent. A deal with no main contact doesn't show; add the contact on the deal to list it.

## ADR-068 — Database hardening from the Supabase advisor

**Context:** Supabase's security advisor (12/21) listed every SECURITY DEFINER function that a signed-out caller can run. Seven of them were meant for signed-in people only: `accept_network_invite`, `my_networks`, `receptionist_create_token` and the four `ghl_*` connection functions. Their migrations revoked EXECUTE from PUBLIC, but Supabase's default privileges also grant EXECUTE to `anon` on every new function in `public`, so the revoke didn't cover it. Each function already refuses a caller without a session (`auth.uid()` or the admin check), so nothing was exposed. The performance advisor also listed foreign keys without an index.

**Decision:** migration `20261230010000_h4a_db_hardening` revokes EXECUTE from `anon` on those seven functions and adds two indexes (`outreach_enrollments (workspace_id, sequence_id)`, `training_videos (created_by)`). The suite `supabase/tests/h4a_db_hardening_rls.sql` also fails if any other Housing4All SECURITY DEFINER function becomes callable without a session and isn't on its list of public entry points (forms, booking, webhooks, invites, unsubscribe). So **a new function meant for signed-in people must also `revoke execute ... from anon`**. AZH's functions (`azh_*`) and the two `azh_settings` indexes the advisor listed are left to the AZH track.

**Consequences:** no behavior change for anyone using the app. Needs a database update (`docs/db-updates/2026-12-h4a-db-hardening.sql`). Still open from the advisor, as dashboard settings for Sam/Keanu: leaked-password protection (Auth → Passwords, may need the Pro plan) and the Auth connection setting (percentage instead of a fixed 10).

## ADR-069 — Map location from the free US Census geocoder

**Context:** Suggested comps (ADR-042) measure distance in miles only when both properties have coordinates, and coordinates came only from RentCast (not connected) or by hand. The "needs Sam's OK and cost" list had nothing free for location. The US Census Bureau runs a public geocoder (geocoding.geo.census.gov): free, no account, no key, public-domain data, and it returns the county too.

**Decision:**

- `src/features/h4a/geocode/census.ts` calls `geographies/onelineaddress` (benchmark `Public_AR_Current`, layer Counties) with only the street, city, state and ZIP. Every field is read defensively; anything odd counts as no match. `CENSUS_GEOCODER_BASE` points e2e at a local mock (`e2e/census-mock.ts`).
- **Map location** card on each property: coordinates with their source chip, an **Open in Google Maps** link (a plain link, no key), and **Find on map (free)** for writers. The Properties list shows **Find on map (free, 25 at a time)** when properties have an address but no coordinates.
- What a match may change (`censusPatch`): coordinates when they're blank or came from the Census before; ZIP and county only when blank. Entered, imported and RentCast values are never overwritten. Each filled field is stamped `US Census Geocoder (matched "…")`, and the lookup is written to the audit log (`property.located`).
- A match outside San Diego County (FIPS 06073) is saved with a warning. An address with no match is remembered in `field_sources.geocode_miss`, so the bulk button moves on; editing the address clears it.

**Consequences:** free and on now, with no database update. Distance-based comps work for any property with a clean address. The Census geocoder can be slow or briefly down; the app says so and nothing changes. Map display (Mapbox) stays not connected.

## ADR-070 — HUD Fair Market Rents as a free rent reference

**Context:** Deal analysis needs a sanity check on rent assumptions. RentCast's rent estimate costs money per request (ADR-042, W14). HUD publishes Fair Market Rents, by ZIP code (Small Area FMRs) in metros like San Diego, through a free API at huduser.gov that only needs a free account token.

**Decision:** a read-only **HUD fair market rent** card on the analysis page (`src/features/h4a/components/analysis/hud-rent-card.tsx`, logic in `src/features/h4a/rents/hud.ts`). It maps the property's county to HUD's entity id (San Diego and the five neighboring counties), calls `GET /fmr/data/{entity}` with `Authorization: Bearer HUD_API_TOKEN`, and shows Studio to 4-bedroom rents for the property's ZIP, or the area-wide row when HUD has no ZIP rows. The source line names HUD, the fiscal year and the ZIP. Answers are cached for a day. It never fills an analysis input: FMR is a 40th-percentile **gross** rent (rent plus utilities) used for Section 8 limits, so it is a reference, not an estimate of market rent.

- Off until `HUD_API_TOKEN` (20+ characters) is set in the hosting settings; the card then says **Not connected** with how to get the token. `HUD_API_BASE` exists for tests only (e2e uses `e2e/hud-mock.ts`).
- The token is a server environment variable, not per workspace: it's free, read-only public data, so it doesn't need Vault.

**Consequences:** free, no database update. Sam creates the HUD USER account (it's his account) and Keanu or Michael adds the token in Vercel.

## ADR-071 — Direct mail vendor (Lob): free test-mode proofs now, real mailing switched off

**Context:** ADR-060 prints letters for hand mailing. A mail vendor (CONTRACT-STATUS X2, WAITING-ON-SAM W18) costs money per piece and is Sam's choice. Lob has a free test mode: a `test_` API key renders the letter exactly as it would print, as a PDF proof, and nothing is printed, mailed or charged.

**Decision:** a Lob adapter (`src/features/outreach/mail-vendor.ts`) and a **Make a mail proof** button on Outreach → Letters (owners and admins):

- The mode comes from `LOB_API_KEY`: unset = **Not connected**; `test_…` = proofs allowed; `live_…` is **refused** unless `H4A_DIRECT_MAIL_LIVE=on` as well, and even then the app only makes proofs. Sending real letters in bulk is not built: it waits for Sam to pick the vendor and approve the per-piece cost, and comes with its own review.
- The proof is the first ready letter from the mail merge, rendered server-side with the same `renderLettersDocument` as printing. Lob prints the addresses on an added blank first page (`address_placement: insert_blank_page`), so the letter design doesn't need an address window. The recipient needs a street, city, 2-letter state and ZIP; the return address in Outreach settings must read "street, city, ST ZIP".
- Do-not-contact people are refused. Each proof is audited (`letters.mail_proof`, with Lob's letter id). Nothing is stored.
- The key is a server environment variable, set by Keanu or Michael in Vercel.

**Consequences:** free (Lob test keys cost nothing), no database update. Swapping Lob for PostGrid or another vendor means a second adapter with the same three steps: config, request, create.

## ADR-072 — Check a Deal Finder listing against its property record (RentCast)

**Context:** ADR-024 left county verification "Not connected": there's no free, allowed San Diego County API. RentCast (already connected for property data, ADR-042) returns the property record built from county assessor data: APN, units, year built, owner of record and last sale. RentCast has a free developer plan, so Sam can turn this on at no cost.

**Decision:** on a Deal Finder listing, the verification card shows **Check the property record (1 request)** once RentCast is connected:

- One RentCast property-record request for the listing's address. The listing's APN (matched by digits), units and year built are compared with the record, field by field, with a verdict: matches, differs, or nothing to compare. Owner of record and last sale are shown for context, with the source and fetch time.
- **Nothing on the listing changes.** A person still clicks Mark verified or Mark mismatch. "RentCast property record (from county assessor data)" is now one of the sources they can pick.
- Every request counts against the same monthly limit as property data. Migration `20261231010000_h4a_listing_record_check` lets a `property_data_pulls` row belong to a listing (`listing_id`) instead of a property: exactly one of the two, the listing in the same workspace, cascade on delete. The suite is `supabase/tests/h4a_listing_record_check_rls.sql`.
- Without RentCast, the card says **Record check: Not connected** with a link to Settings → Integrations.

**Consequences:** free with RentCast's developer plan. Needs a database update (`docs/db-updates/2026-12-h4a-listing-record-check.sql`). The `CountyRecordsAdapter` interface (ADR-024) stays for an official county source later (an assessor roll purchase or SanGIS access).

## ADR-073 — Add the owner of record to People or Companies

**Context:** a RentCast property record (ADR-042) names the owner of record and their mailing address, but the analysis page only displayed it. To reach an owner, someone had to retype them into People and link them to the property by hand. The prospects list (H5) ranks long-hold owners only when the property has a linked owner.

**Decision:** under **Public record** on the analysis page, a writer sees **Add owner to People** (a person) or **Add owner to Companies** (a trust, LLC, partnership, estate…) when the record names an owner and the property has none linked yet.

- The owner comes from the **latest saved record** on the server, never from the browser, so it makes **no new RentCast request** and works even after RentCast is disconnected.
- RentCast's own owner type ("Individual" / "Organization") decides person or entity; without it, words like LLC, Trust or Partners do. All-caps names are tidied ("JOHN SMITH" → "John Smith"); "SMITH, JOHN" is read as last, first.
- An existing contact or company with the same name (case-insensitive) is reused, not duplicated. A new one gets the mailing address, role Owner (for people), source "RentCast property record", and a note naming the record and its fetch date, plus any co-owners on title.
- The property's owner field gets a field source "RentCast property record" with the record's fetch time. An owner that's already set is never replaced. The action writes `property.owner_linked` to the audit log.
- No phone or email is added (the record has none), and no message is sent. Outreach still goes through the existing compliance gates.

**Consequences:** no database change. Free with RentCast's developer plan.

## ADR-074 — Census neighborhood figures on deal analysis

**Context:** underwriting a multifamily deal needs a feel for the area: what renters pay, what they earn, how many homes are rented and how many sit empty. The Census American Community Survey publishes exactly this by ZIP, free, from an official source. It is not a listing site, so the no-scraping rule doesn't apply.

**Decision:** a **Neighborhood (Census)** card on the analysis page, next to the HUD rent card, shows for the property's ZIP: median gross rent, median household income, renter-occupied share, vacancy rate, median home value and population.

- One request to `api.census.gov` for the ACS 5-year estimates by ZIP Code Tabulation Area, cached for a day. The newest release is asked for first (`ACS_YEAR`, default 2024); if it isn't published yet, the year before is used. The card always shows which years it covers.
- Works with **no key**. `CENSUS_API_KEY` (free) only raises the daily limit. The Census's "no estimate" values show as "—".
- The card says these are area-wide figures, not the property's, and never fills an underwriting input.
- e2e talks to a local mock (`e2e/acs-mock.ts`) through `ACS_API_BASE`.

**Consequences:** free, on by default, no database change.

**Update (12/22):** the same card also shows on each Deal Finder listing with a ZIP (right column, under Broker), for screening before a listing becomes a property.

## ADR-075 — Market interest rates (FRED) on deal analysis

**Context:** the interest rate in a scenario drives debt service, DSCR and cash-on-cash, and it is typed in by hand. Checking it means looking up today's benchmarks somewhere else.

**Decision:** a **Market rates** card on the analysis page shows the newest 10-year Treasury (`DGS10`), 30-year fixed mortgage average (`MORTGAGE30US`, Freddie Mac weekly) and SOFR, each with its date, from FRED, the St. Louis Fed's free data service.

- Off until `FRED_API_KEY` (free, Sam's account) is set: the card says **Not connected**.
- Three requests, cached for six hours. FRED's "." (no value that day) is skipped for the newest real figure. One series failing doesn't hide the others.
- Labelled as market benchmarks, not a loan quote. It never fills the interest-rate input.
- e2e talks to a local mock (`e2e/fred-mock.ts`) through `FRED_API_BASE`.

## ADR-076 — Add owners from saved records for many properties at once

**Context:** ADR-073 links the owner of record one property at a time from the analysis page. After fetching records for a portfolio, that means opening every property.

**Decision:** the **Properties** list shows writers "N properties have an owner on their RentCast record but no owner linked" with **Add owners to People (25 at a time)**.

- Uses the same steps as ADR-073 for each property: the latest saved record (no new RentCast request), reuse of a contact or company with the same name, no overwriting of an owner already set, a field source and an audit entry per property.
- Properties are handled one after another, so two properties owned by the same person share one contact.
- Names are now matched as "First Last" even when the record writes "LAST, FIRST", and abbreviations (LLC, LP, III…) stay in capitals when an all-caps name is tidied.
- The toast reports linked, new, skipped and how many are left.

**Consequences:** free, no database change.

## ADR-077 — Area and market references in the deal-analysis PDF

**Context:** the analysis page shows HUD fair market rents (ADR-070), Census neighborhood figures (ADR-074) and market rates (ADR-075). A PDF shared with a partner or lender carried none of them.

**Decision:** the PDF adds an **Area and market references** section after Comps, built by the pure `referenceRows()`:

- HUD fair market rents by bedroom count, Census median rent, income, renter share and vacancy for the ZIP, and the 10-year Treasury, 30-year mortgage average and SOFR.
- Each row carries its source and date (FY, survey years or observation date), plus "whole ZIP, not this property" or "market benchmark, not a loan quote" where it applies.
- A line under the section says none of these figures is used in the calculation.
- Each source is optional. One that's off (no token or key) or down is left out, and the section disappears when none is available. Figures come from the same day-cached requests as the page.

**Consequences:** free, no database change, no new setting.

## ADR-078 — Red flag: rents well above the neighborhood

**Context:** optimistic rents are the most common way a deal looks better than it is. The Census median gross rent for the ZIP (ADR-074) is free, keyless and already on the page, but nothing compared it with the rents entered.

**Decision:** a new warning, `rent_above_area`, fires when the average scheduled rent per unit (gross scheduled rent ÷ 12 ÷ units) is more than **50%** (`FLAG_RULES.areaRentPremiumPct`) above the ZIP's ACS median gross rent.

- The wording names both figures, the ZIP and the survey years.
- It says to check the rent roll, because the median covers the whole ZIP and newer or larger units can earn more. That's why the threshold is generous.
- The flag context gets `areaMedianRent`, `areaZip` and `areaYear` from `areaFlagContext()` (server-only), which uses the same day-cached ACS request as the neighborhood card.
- It's wired everywhere flags are computed: the analysis page, the Analyze list (one request per distinct ZIP), the PDF and the AI summary. All four agree.
- Any failure, a missing ZIP or no median means no flag. Never a guess.

**Consequences:** free, no database change, no setting.

## ADR-079 — Automated WCAG scan (axe-core) of the main Housing4All screens

**Context:** CLAUDE.md rule 8 requires WCAG AA, but nothing checked it automatically.

**Decision:** `e2e/a11y-scan.spec.ts` runs axe-core (`@axe-core/playwright`, a free dev dependency) with the WCAG 2.0/2.1 A and AA tags on eight screens: Today, Deal Finder, Properties, a property, deal analysis, Analyze, People and Pipeline. Any violation fails the test, which lists each rule and the offending HTML. The first run found three issues, all fixed:

- **Search button and workspace switcher:** their `aria-label`s didn't contain the visible text (WCAG 2.5.3). The visible text is now the accessible name. The search button gains `aria-keyshortcuts`; the switcher gets a screen-reader-only "Switch workspace:" prefix and a hidden logo.
- **Score badge:** a plain `span` carried an `aria-label`, which isn't allowed (WCAG 4.1.2). It now uses screen-reader-only text, and the visible number and band are hidden from screen readers.
- **Pipeline board:** keyboard users couldn't reach the sideways-scrolling board (WCAG 2.1.1). It's now a focusable, labeled region.

**Consequences:** new Housing4All screens should be added to the scan list. AZH screens are left to the AZH track (COLLABORATION.md).

**Update (12/22):** the scan now covers all 27 signed-in Housing4All screens, including settings, plus the public pages: sign-in, and the booking page and seller form when they're switched on. No new violations were found. A second scan, `e2e/a11y-scan-mobile.spec.ts`, checks eight main screens at phone width (the 390px project), where labels and menus change.

## ADR-080 — Receptionist: AI minutes meter for the shared voice plan

**Context:** both businesses' AI agents run on one ElevenLabs account, on the free plan (15 call minutes a month, `docs/ACCOUNTS.md`). When the minutes run out, the AI stops answering, and nobody would know until a caller hit a dead line.

**Decision:** the Receptionist page shows "About N of 15 minutes used", with a bar, a badge (Plenty left, Running low from 80%, Used up at 100%) and the reset date. It adds up the length of every AI-answered call this plan period, in every non-demo business the viewer can see. Row-level security limits that to the viewer's own businesses, so an owner or admin of both sees the shared total, with this business's share broken out. A demo workspace only ever counts itself. No database change. Two optional variables: `ELEVENLABS_MONTHLY_MINUTES` (default 15) and `ELEVENLABS_RESET_DAY` (1–28, default 1, Pacific time).

**Consequences:** the count comes from the app's call lengths, which can include a few seconds of ringing on forwarded calls, so the page says "about". It is an early warning, not a bill. A larger plan costs money and needs Keanu's OK; after an upgrade, set `ELEVENLABS_MONTHLY_MINUTES` to the new plan's minutes.

## ADR-081 — Receptionist: a seller's call becomes a New Deal

**Context:** Sam wants every caller who might sell to end up in the pipeline, not only in the call log. The AI already learns the caller's name; it can also learn whether they're a seller, and the property's address and units.

**Decision:** a new switch, `receptionist_settings.ai_leads` (off by default, owners and admins only, shown for real estate businesses only). The ElevenLabs post-call webhook reads five optional data-collection fields (`caller_type`, `property_address`, `property_city`, `property_zip`, `property_units`; English or Spanish answers). When the caller is a seller and the address has a street number, `receptionist_call_lead(token, call_id, lead)` (security definer, token-checked like the other webhook functions):

- reuses the property when the same address (and ZIP, when both have one) is on file, else creates it with the caller as owner;
- joins that property's open deal, else creates "Seller call: <address>" in the first open stage of the default acquisition pipeline, with units, source "AI receptionist", the call summary as notes, and the follow-up task's owner as the deal's owner;
- adds the caller to the deal as "Seller", links the call (`receptionist_calls.deal_id`) and writes the audit log.

The property's address and units are labeled in `field_sources` as "Told to the AI receptionist by the caller", so nothing reads as verified (accuracy rule). Nothing is sent to anyone.

**Consequences:** additive migration `20270101010000_h4a_receptionist_ai_leads.sql`, SQL suite `h4a_receptionist_ai_leads_rls.sql`. It lights up only after the five fields are added to the Housing4All agent (`docs/RECEPTIONIST-AGENT-TOOLS.md`). AZH project requests from calls stay with the AZH track.

## ADR-082 — Receptionist: instant team text for a hot call

**Context:** the morning summary tells the team about yesterday's calls. An urgent call (a leak, a flood) or a seller who wants to talk can't wait until morning.

**Decision:** a new switch, `receptionist_settings.hot_alerts` (off by default, owners and admins only, both businesses). Right after the AI's post-call report is saved (and any seller lead, ADR-081), the webhook decides whether the call is hot: urgent words in the summary or what the caller said (the morning summary's `looksUrgent`, English and Spanish), or a seller lead. If so, `receptionist_hot_alert_claim(token, call_id, reason)` claims the call's alert once and returns the team's numbers: the morning summary's text recipients, which an owner or admin sets. The caller is never texted. At most 10 alerts an hour per business. The text says who called, why, a short summary and a link to the call log or the deal; `receptionist_hot_alert_finish` records sent or failed on the call and in the audit log.

It never sends from a Vercel preview (they share the production database), and says **Not connected** until Twilio is set up.

**Consequences:** additive migration `20270102010000_h4a_receptionist_hot_alerts.sql`, SQL suite `h4a_receptionist_hot_alerts_rls.sql`. Texts go only to staff numbers someone typed in, so the TCPA, STOP and quiet-hours rules for contacts don't apply. Who should get them is still Sam's call (the same open question as the morning summary's recipients).
