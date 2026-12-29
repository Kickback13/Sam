# Security review: Housing4All + AZH Builders platform

Phase 9A review, **2026-11-02**, of `main` at `bb94373` (all phases through 7A plus the font fix).
It covers the code, the database schema and policies, and the dependencies. It does **not** cover account
settings in Vercel, Supabase, GitHub or third-party dashboards, which this review could not access. Sam's
team checks those with the list in [§5](#5-account-settings-to-check-by-hand).

The automated checks in §1 run in CI on every pull request (`tests/rls/security-invariants.test.ts`
plus the per-feature RLS suites), so a later change that breaks them fails the build.

## 1. Database (Supabase Postgres)

| Check                                                                                   | Result | Enforced by                                   |
| --------------------------------------------------------------------------------------- | ------ | --------------------------------------------- |
| Every `public` table has row-level security (RLS) **and** at least one policy           | Pass   | `security-invariants.test.ts`                 |
| Every table except `workspaces` / `profiles` has `workspace_id`                         | Pass   | `security-invariants.test.ts`                 |
| One workspace can never read or write another's rows (users, roles, every table)        | Pass   | `rls_isolation.sql` + 7 feature suites (CI)   |
| The anonymous role has no direct table privileges                                       | Pass   | `security-invariants.test.ts`                 |
| Every `SECURITY DEFINER` function pins `search_path`                                    | Pass   | `security-invariants.test.ts`                 |
| Anonymous callers can run only reviewed functions (40 on the list), each guarded inside | Pass   | allow-list in `security-invariants.test.ts`   |
| `app_private` (RLS helpers, triggers) is not exposed through the Data API               | Pass   | `supabase/config.toml` check in the same test |
| Storage buckets are private, with size limits and file-type allow-lists                 | Pass   | `security-invariants.test.ts`                 |
| Integration secrets (GoHighLevel token) live in Supabase Vault, not table columns       | Pass   | `h4a_ghl_rls.sql`                             |
| Webhook tokens are stored only as SHA-256 hashes                                        | Pass   | inbound email + receptionist suites           |

The anonymous functions fall into three groups:

- **Token-guarded webhooks:** inbound email, Twilio, ElevenLabs. A random per-workspace token, stored hashed, plus the provider's signature.
- **Link pages:** invites and unsubscribe, guarded by random tokens.
- **Public pages:** the AZH request form, the booking page, the seller web form and Network branding, which are public by design and rate-limited.
- **AI receptionist tools** (booking, open slots, transfer, morning summary): called by ElevenLabs or Inngest with a per-workspace token, stored hashed.

Those functions that need a person (GoHighLevel, receptionist setup, accepting an invite) refuse a caller who isn't signed in. I verified this by calling each one as `anon`.

### Supabase advisor review (2026-12-22)

The live project's security and performance advisors were checked read-only.

- **"Public / signed-in users can execute SECURITY DEFINER function"** (34 and 67 findings): expected. Every function named is either on the reviewed anonymous allow-list above, enforced in CI, or refuses callers without the right workspace role inside the function. Nothing to change.
- **Leaked password protection was off:** turned on 2026-12-22 (see §5); the advisor warning is gone. Minimum password length raised from 6 to 8 on 2026-12-23 (§5).
- **Performance:** about 115 "unused index" notes. That's normal while most tables hold little data; revisit after a few months of real use, not before. Two foreign keys on `azh_settings` have no index (AZH track, tiny table). The "multiple permissive policies" notes on the Network tables are intended (members and staff read through separate policies).

## 2. Application (Next.js on Vercel)

| Check                                                                                                           | Result                                                      |
| --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| The service-role (master) key is not used anywhere in app code; every query runs as the user                    | Pass                                                        |
| No secrets in tracked files or git history (API keys, private keys, JWTs, tokens)                               | Pass                                                        |
| Only `.env.example` is committed; it holds public values only                                                   | Pass                                                        |
| Server actions validate input with Zod and write `audit_log`                                                    | Pass                                                        |
| Every page and API route requires a session except an explicit public list (`src/lib/supabase/proxy.ts`)        | Pass                                                        |
| Webhooks reject unsigned requests in production (Resend, Twilio, ElevenLabs, Inngest)                           | Pass                                                        |
| Rate limits: sign-in, public AZH form + photo uploads, inbound email                                            | Pass                                                        |
| Test password sign-in is hard-disabled in production (`VERCEL_ENV=production`)                                  | Pass                                                        |
| No automatic outbound texts/emails; newsletters stay behind consent + opt-out gates and a flag                  | Pass                                                        |
| Security headers: `nosniff`, `X-Frame-Options: DENY` (except the AZH form embed), referrer + permissions policy | Pass                                                        |
| HTTPS + HSTS                                                                                                    | Pass. Vercel serves HTTPS only and adds HSTS on its domains |

## 3. Dependencies

`pnpm audit --prod` found 3 advisories. All of them come in through Inngest's OpenTelemetry instrumentation:

| Package                       | Severity                                         | Status                                                                                                   |
| ----------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `systeminformation` < 5.33.16 | High (Windows-only command injection)            | **Fixed**: pinned to 5.33.19 with a pnpm override (`pnpm-workspace.yaml`)                                |
| `glob` 9–14.0.1               | Moderate                                         | Not reachable: used only by `rimraf` inside the Google Cloud metadata detector; no user input reaches it |
| `minimatch` < 11.0.1          | Moderate (ReDoS on attacker-controlled patterns) | Not reachable: same path; patterns are fixed                                                             |

**Re-run 2026-12-24:** 7 new advisories, now fixed. `papaparse` < 5.7.1 (high: slow parsing of crafted quoted CSV) is used when people upload CSV imports; upgraded to 5.7.2. `domutils` ≤ 4.0.2 (3 high, 4 moderate: deeply nested HTML) came in through `htmlparser2` 10, which reads inbound alert emails. The app only uses the streaming `Parser`, which doesn't call the affected functions, but `htmlparser2` was upgraded to 12 (patched `domutils` 4.1.2) anyway. `pnpm audit --prod` now reports no known vulnerabilities.

**Refresh 2026-12-25 to 12-28:** every dependency brought up to date within its major version, one PR each, each with the full e2e suite passing locally and in CI: patch bumps incl. React 19.3.1 (#96), Next.js 16.5.3 (#97), Playwright 1.66.1 (#98), supabase-js 2.121.0 (#99), radix-ui 1.10.0 (#100), inngest 4.28.1 (#101), dev tools and lucide-react (#102), `@types/node` 22 to match the Node 22 runtime (#103). Both `pnpm audit --prod` and `pnpm audit` (dev tools included) report no known vulnerabilities. The `systeminformation` override is still needed (inngest still pulls in OpenTelemetry host metrics). Left on purpose, each a separate project: ESLint 10, TypeScript 7, Supabase CLI 3, web-push 4 and `@anthropic-ai/sdk` 1.x (major versions).

**Major upgrades 2026-12-28 to 12-29:** one PR each, each with the full e2e suite passing locally and in CI.

- ESLint 10 (#105): the import, jsx-a11y and react plugins (already latest) still list ESLint 9 as their peer, so `pnpm install` warns. A test file confirmed their rules still fire.
- web-push 4 (#106): ESM-only, so `push.ts` now imports `sendNotification` by name. Tested against a local push service: delivery, TTL/urgency headers and 410 pruning behave as before.
- Supabase CLI 3 (#107): local start, reset, all RLS suites and e2e pass, and `pnpm db:types` produces identical types. The commit message on main says "trial, not yet verified": that was written before these checks ran, and the PR was merged only after they passed.
- `@anthropic-ai/sdk` 1.25 (#108): sends API version 2026-10-21. None of the breaking changes apply to our code (no sampling parameters, documents or citations in turns, compaction or Admin API). Not exercised live: no Anthropic key is set in Vercel, so AI features show "Not connected".
- TypeScript 6.0 (#109): `eslint-config-next` 16.5.3 supports TypeScript only below 6.1, so 7.x waits for it.
- radix-ui 1.10.1 (#110): patch.

Both audits still report no known vulnerabilities. Left on purpose: TypeScript 7 (until `eslint-config-next` supports it) and `@types/node` above 22 (it must match the Node 22 runtime).

Re-run `pnpm audit --prod` monthly. Dependabot or Renovate, if Sam enables it on GitHub, will open update PRs automatically.

## 4. Known gaps (ranked)

1. **The repository is public.** Make it private when it moves to Sam's GitHub (`docs/HANDOVER.md`). Nothing secret is in it, but the code and docs describe the business.
2. **Accounts still under the agency:** GitHub, Vercel, Supabase org, Inngest. Transfer them per `docs/HANDOVER.md`.
3. **No Content-Security-Policy header.** Next.js inline scripts and the per-workspace brand `<style>` would need nonces, which would make every page dynamic. The other headers plus React's escaping cover the common cases. Revisit if a page ever renders user-supplied HTML (none does today).
4. **Auth emails use Supabase's built-in sender**, which is rate-limited and meant for testing. Set up Resend SMTP before outside Network members sign in (`docs/ACCOUNTS.md`).
5. **Agency access after handover.** The agency's admin logins stay until Sam removes them. Sam decides who keeps access (Settings → Members → change role or remove).

## 5. Account settings to check by hand

These need dashboard access, so Sam or Keanu does them. Tick each one at handover.

- [ ] **Supabase → Authentication → URL configuration:** Site URL and Redirect URLs list only the production domain(s) and `http://localhost:3000`.
- [x] **Supabase → Authentication → Sign In / Providers → Email:** **"Prevent use of leaked passwords"** is on (blocks passwords found in known breaches, via HaveIBeenPwned). Turned on 2026-12-22; Attack Protection shows ENABLED.
- [x] **Same page, minimum password length:** raised from 6 to 8 on 2026-12-23. Production sign-in is by email link only, so no one was affected. (The local test stack in `supabase/config.toml` stays at 6; it only runs on developer machines and in CI.)
- [ ] **Supabase → Authentication → Providers:** only Email (and Google, once set up) enabled; "Allow new users to sign up" matches the plan (invites only).
- [ ] **Supabase → Settings → API:** exposed schemas are `public` and `graphql_public` only.
- [ ] **Supabase → Database → Backups:** daily backups are on (included in the Pro plan); consider Point-in-Time Recovery when there is real deal data.
- [ ] **Supabase → Organization → Members:** only people Sam approves; MFA on for owners.
- [ ] **Vercel → Project → Settings → Environment Variables:** secrets set for Production only where possible; previews never hold live messaging keys.
- [ ] **Vercel → Team → Members:** only people Sam approves; MFA on.
- [ ] **GitHub → Settings:** repo private; branch protection on `main` (require the CI checks, no force-push); MFA required for collaborators.
- [ ] **Every third-party account** (Resend, Twilio, ElevenLabs, Inngest, Anthropic, GoHighLevel): Sam's email is the owner, MFA on, billing in Sam's name.
