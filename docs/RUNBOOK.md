# Runbook: running the platform day to day

For whoever maintains the app after handover (a developer, or an AI coding agent working under Sam's
accounts). Plain steps, no secrets. The accounts themselves are listed in `docs/ACCOUNTS.md`.

**Where things live**

| What                  | Where                                                                                     |
| --------------------- | ----------------------------------------------------------------------------------------- |
| Code                  | GitHub `Kickback13/Sam` (moves to Sam's account at handover)                              |
| Hosting               | Vercel project `housing4all-platform`; production = the `main` branch                     |
| Database, auth, files | Supabase project `jcrjzmflepnvvvneahvs` (Postgres + RLS, Auth, Storage, Vault)            |
| Background jobs       | Inngest (forwarded alert emails); without it, jobs run inline                             |
| Secrets               | Vercel → Environment Variables, and Supabase Vault for per-workspace tokens. Never in git |

## 1. Shipping a change

1. Branch from `main`, make the change, then run `pnpm lint && pnpm typecheck && pnpm test`. For anything touching data or screens, also run `pnpm db:start`, `pnpm test:rls` and `pnpm e2e`.
2. Open a pull request. CI runs lint, typecheck, unit tests, build, the RLS suites and the e2e tests against a local database. Vercel posts a preview link.
   - The e2e tests include two **screen sweeps** at phone width (390px): every workspace screen in both businesses (`e2e/screen-sweep-mobile.spec.ts`), and every public page plus the Network member app (`e2e/screen-sweep-public-mobile.spec.ts`). Each page must pass WCAG 2.1 AA and must not scroll sideways. A new screen or public page goes in one of these lists.
   - **Previews use the production database.** Look, but don't submit forms on a preview.
3. Merge only when CI is green. Vercel deploys `main` to production in about 2 minutes.

**Rolling back a bad deploy:** Vercel → Project → Deployments → pick the last good production deployment → **Instant Rollback**. Then revert the bad commit on GitHub so the next deploy doesn't bring it back.

## 2. Database changes (migrations)

Every live change goes through one combined SQL file that was proven on the local stack first. Since 2026-11-03 (Keanu's decision) it can be applied in either of two ways:

- **A person** pastes it into the Supabase SQL Editor.
- **A Claude Code session with the Supabase connector** runs it with `execute_sql` on project `jcrjzmflepnvvvneahvs` (housing4all-platform) **only**. The session says beforehand which update it is applying, runs the verify file on live right after, and reports the numbers.

Never apply a migration with a plain `apply_migration` call, which records a different version number, and never touch the other projects in the organization.

1. Add a new file `supabase/migrations/<UTC timestamp>_<h4a|azh>_<topic>.sql`.
   - Never edit an old migration.
   - Additive only: never drop or rename a table, column, policy or function.
   - Every new table needs `workspace_id`, RLS, policies and a test.
2. Run `pnpm db:reset` locally, then `pnpm db:types` (regenerates `src/lib/db/types.ts`; never hand-edit it), then the tests.
3. Build one combined SQL file:
   - `begin`;
   - a guard that refuses if the migration is already recorded;
   - the migration, verbatim;
   - an insert into `supabase_migrations.schema_migrations`;
   - `commit`.

   Prove it locally:
   - take the migration out, reset;
   - apply the combined file with `psql -f`;
   - run the verify file;
   - run the combined file again and confirm the guard refuses.

4. Make the verify file with `node scripts/rls-hosted-sql.mjs`. It wraps the feature's RLS suite so it creates and then removes its own test data.
5. Whoever applies it (a person, or Claude via `execute_sql`):
   - opens Supabase → SQL Editor → New query;
   - pastes the combined file and runs it (it should print the "update applied" notice);
   - then pastes and runs the verify file. It must show **failed 0, leftover_workspaces 0, leftover_users 0**.
6. Only then merge the pull request whose code needs the new schema.

## 3. Backups and restore

- Supabase Pro takes **daily backups** (Supabase → Database → Backups). Restoring replaces the whole database with that day's copy, so anything entered since is lost. Use it only for real disasters.
- **Point-in-Time Recovery** (paid add-on) restores to any second. Turn it on once Sam's live deal data matters.
- **Extra off-site copy (recommended monthly):**
  1. Supabase → Database → Connect → copy the "Session pooler" connection string.
  2. On a trusted computer: `pg_dump "<connection string>" --no-owner -Fc -f h4a-YYYY-MM.dump`.
  3. Store it somewhere private (Sam's Google Drive).

  To restore into a fresh project, run `pg_restore --no-owner -d "<new connection string>" h4a-YYYY-MM.dump`.

- **Files** (AZH photos, receipts, estimate PDFs) are in Supabase Storage and are included in project backups. They are not in `pg_dump`.
- **Single-record mistakes:** most changes are in `audit_log` (who, what, when, before/after). Look there first; usually the fix is re-entering a value, not a restore.

## 4. People and access

- **Add someone:** Settings → Members & invites → invite, then pick a role:
  - **Owner:** Sam.
  - **Admin:** full setup rights.
  - **Agent:** works deals and contacts.
  - **Viewer:** read-only.
- **Remove someone:** Settings → Members & invites → remove. Their access ends at their next page load. Their past activity stays attributed to them.
- **Network members** (outside investors) are separate from workspace members and never see the CRM. Manage them in Network → Members.

## 5. Changing a key (rotation)

Do this when someone with access leaves, or if a key may have leaked. In every case: create the new key, put it where it goes, redeploy if it is a Vercel variable (Deployments → … → Redeploy), check the feature, then delete the old key.

| Key / token                                 | Where it lives                      | How to rotate                                                                                                                                                    |
| ------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`      | Vercel env (public value)           | Supabase → Settings → API Keys → new publishable key → Vercel → redeploy → revoke the old one                                                                    |
| Supabase secret / service-role keys         | Not used by the app                 | Rotate in Supabase → Settings → API Keys if anyone ever copied one                                                                                               |
| `RESEND_API_KEY`                            | Vercel env                          | Resend → API Keys → create (Full access) → Vercel → redeploy → delete old                                                                                        |
| `RESEND_WEBHOOK_SECRET`                     | Vercel env                          | Resend → Webhooks → the `email.received` webhook → roll secret → Vercel → redeploy                                                                               |
| `INNGEST_EVENT_KEY` / `INNGEST_SIGNING_KEY` | Vercel env (set by integration)     | Inngest → rotate signing key; the Vercel integration updates the variables                                                                                       |
| `ANTHROPIC_API_KEY`                         | Vercel env                          | Anthropic Console → API Keys → create → Vercel → redeploy → disable old                                                                                          |
| `TWILIO_AUTH_TOKEN`                         | Vercel env                          | Twilio Console → Account → API keys & tokens → secondary token → Vercel → redeploy → promote it                                                                  |
| `ELEVENLABS_WEBHOOK_SECRET`                 | Vercel env                          | ElevenLabs → the agent's post-call webhook → new secret → Vercel → redeploy                                                                                      |
| GoHighLevel token                           | Supabase Vault (via the app)        | GHL → Private Integrations → new token → app: Settings → Integrations → GoHighLevel → Disconnect, then Connect with the new token                                |
| Forwarded-email address                     | App (hashed token)                  | Settings → Integrations → Forwarded alert emails → **Replace forwarding address** (the old one stops working) → update Sam's alert forwarding                    |
| Receptionist connection links               | App (hashed token)                  | Receptionist → Setup → **Make new links** (old links stop working at once) → paste into Twilio and ElevenLabs                                                    |
| `RECEPTIONIST_TOOL_SECRET`                  | Vercel env + each ElevenLabs agent  | Make a new random value → Vercel → redeploy → paste it into the header of every agent tool (booking, availability, transfer; `docs/RECEPTIONIST-AGENT-TOOLS.md`) |
| `RECEPTIONIST_DIGEST_KEYS`                  | Vercel env (only hashes in the app) | Receptionist → Setup → Morning summary → make a new key, in each business → replace both keys in Vercel (comma-separated) → redeploy                             |

### Feature switches

These Vercel variables turn finished features on. Leave them unset to keep a feature off. Each one needs a redeploy after a change, and none of them sends anything from a Vercel preview.

| Variable                   | Turns on                                                                                         | Also needs                                                                         | Who decides                                       |
| -------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------- |
| `H4A_ALERT_TEXTS=on`       | Deal alert texts to team members who opted in on the Alerts page (ADR-059)                       | Twilio + a texting number in Settings → Texting                                    | Keanu                                             |
| `H4A_ALERT_EMAILS=on`      | Deal alert emails to the owner                                                                   | `RESEND_API_KEY`, `ALERT_EMAIL_FROM`                                               | Keanu                                             |
| `H4A_TEXT_BROADCAST=on`    | Outreach → Text broadcast (ADR-063)                                                              | Twilio + Settings → Texting on; contacts with written consent                      | Sam and Keanu                                     |
| `RECEPTIONIST_TOOL_SECRET` | The AI receptionist's booking and transfer tools (ADR-057, ADR-058)                              | The tools added to each ElevenLabs agent, and the switches on Receptionist → Setup | Keanu (transfer: after Sam names who takes calls) |
| `RECEPTIONIST_DIGEST_KEYS` | The 7:30 AM morning summary of missed calls (ADR-056)                                            | Recipients and **Send the morning summary** ticked on Receptionist → Setup         | Keanu                                             |
| `ANTHROPIC_API_KEY`        | AI deal summaries and **AI improve** on templates                                                | Sam's Anthropic account (billed per use)                                           | Sam                                               |
| `HUD_API_TOKEN`            | HUD fair market rents on deal analysis (ADR-070)                                                 | Sam's free HUD USER account (`docs/ACCOUNTS.md`)                                   | Sam (free)                                        |
| `CENSUS_API_KEY`           | Optional: raises the Census limit for the neighborhood card (ADR-074). The card works without it | Sam's free Census key (`docs/ACCOUNTS.md`)                                         | Sam (free)                                        |
| `FRED_API_KEY`             | Market rates card on deal analysis (ADR-075)                                                     | Sam's free FRED account (`docs/ACCOUNTS.md`)                                       | Sam (free)                                        |
| `LOB_API_KEY` (`test_…`)   | Free mail proofs on Outreach → Letters (ADR-071)                                                 | Sam's Lob account (free test key)                                                  | Keanu                                             |

The seller form, job form and booking page are switched on inside the app instead (Settings and Calendar), not here.

## 6. When something breaks

1. **Is it everyone or one person?** Have them sign out and in again. Most single-user issues are an expired session.
2. **Vercel → Project → Logs** (filter by error) shows server errors with the page they happened on.
3. **Supabase → Logs** (API, Postgres, Auth) shows database or sign-in errors.
4. **An integration says "Not connected" or errors:**
   - check its Vercel variables are set for Production;
   - check the provider's own dashboard (Resend → Logs, Twilio → Monitor → Logs, Inngest → Runs).
5. **Bad deploy:** roll back (§1).
6. **Suspected leak or break-in:**
   - rotate the affected keys (§5);
   - remove unknown members (§4, and each dashboard's team page);
   - review `audit_log`;
   - write down what happened and when.

## 7. Monthly check (15 minutes)

- [ ] `pnpm audit --prod`: update anything high or critical.
- [ ] Supabase → Database → Backups shows recent backups; take the off-site `pg_dump` (§3).
- [ ] Settings → Members in both workspaces, plus the Vercel / Supabase / GitHub team pages: everyone still needs access.
- [ ] Costs: Vercel, Supabase, Resend, Twilio, ElevenLabs, Anthropic usage match expectations (`docs/ACCOUNTS.md`).
- [ ] Receptionist → **AI minutes this month**: if it says Running low or Used up, the voice plan is too small for the call volume (ADR-080).
- [ ] Lighthouse on the public pages (Chrome DevTools → Lighthouse → Mobile) on `/b/<slug>`, `/f/<slug>` and `/r/<slug>`. Baseline (12/29/2026, local production build, mobile throttling): performance 90–95, accessibility 100, best practices 100. SEO reads 63 on purpose: the app tells Google not to list it (`robots: noindex`), and search traffic goes to the two websites. A drop of more than 10 points is worth a look.
