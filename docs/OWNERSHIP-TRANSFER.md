# Ownership transfer to Sam

Sam owns the code and every account. During the build, some accounts run under the agency (Keanu's GitHub and Vercel, the Kondense AI Supabase organization). At **final payment** they move to Sam. This file is the checklist. No passwords or keys go in this file, ever.

**Last updated:** 2026-12-20. Account details live in `ACCOUNTS.md`.

## Before the transfer day

1. Sam picks his two business account emails (`WAITING-ON-SAM.md` W9) and fills in the slots in `ACCOUNTS.md`.
2. Sam creates a free account on each service below with the right email. He doesn't pay for anything yet.
3. Keanu or Michael books a 1-hour call with Sam to do the moves together (some steps need Sam to accept an invite while on the call).

## What moves, and how

| Account                                                                        | Today                                                           | Moves to                                          | How                                                                                                                                                              | Downtime                    |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| **GitHub** repo `Kickback13/Sam`                                               | Keanu's account (`Kickback13`)                                  | Sam's GitHub account or organization              | Repo → Settings → Transfer ownership. Make it private. Re-link the Vercel project to the moved repo (Vercel → Settings → Git).                                   | None                        |
| **Vercel** project `housing4all-platform` (sams4all.com)                       | Keanu's team "ERA Ventures"                                     | Sam's Vercel team                                 | Project → Settings → Transfer. Environment variables and the domain move with it. Commercial use needs Vercel Pro ($20/mo per member).                           | Seconds                     |
| **Supabase** project `jcrjzmflepnvvvneahvs`                                    | Organization "Kondense AI" (Pro, $25/mo)                        | Sam's Supabase organization (Pro, $25/mo)         | Project → Settings → General → Transfer project. Data, logins and storage stay as they are. Sam's org must be on Pro before the move.                            | None                        |
| **Twilio** (texting + phone numbers)                                           | Already Sam's account, Sam's card on file                       | Stays                                             | Sam confirms he can log in as owner. Remove Michael's admin user after support ends.                                                                             | None                        |
| **ElevenLabs** (both receptionist agents)                                      | To be confirmed which login owns it (`ACCOUNTS.md` open item 7) | Sam's ElevenLabs account                          | If not already Sam's: copy both agents into Sam's account, then update `RECEPTIONIST_AI_SIP_URI` and the two webhook secrets in Vercel, and re-test a call.      | A few minutes per line      |
| **Resend** (inbound alert emails, later outbound)                              | To be confirmed                                                 | Sam's Resend account                              | If not Sam's: Sam creates an account, re-adds the receiving domain and webhook, and the three `RESEND_*` / `INBOUND_EMAIL_DOMAIN` values are replaced in Vercel. | Minutes                     |
| **Inngest** (background jobs, morning summary)                                 | Keanu's account via the Vercel integration                      | Sam's Inngest account                             | Keanu removes the integration; Sam installs it on the project. The keys are replaced automatically.                                                              | Minutes                     |
| **Domains** sams4all.com, thehousing4all.com, azhbuilders.com                  | Registered at the current registrar                             | Sam (GoDaddy if he wants, `WAITING-ON-SAM.md` W8) | Confirm each domain is in Sam's name. A registrar move is separate and optional.                                                                                 | None if DNS is copied first |
| **Websites** thehousing4all.com and azhbuilders.com (separate Vercel projects) | Agency Vercel team                                              | Sam's Vercel team                                 | Same as the app project.                                                                                                                                         | Seconds                     |
| **Google** (Calendar, Business Profiles)                                       | Sam's own                                                       | Stays                                             | Remove agency managers after support ends, if Sam wants.                                                                                                         | None                        |

## In the app

1. Sam's personal Gmail is the **Owner** in both workspaces (Settings → Members).
2. After support ends, Sam decides whether Keanu and Michael stay as admins or are removed.

## After the transfer

1. Run the checks in `RUNBOOK.md` (sign in, a test call to each receptionist, a test text to Michael's number, the morning summary).
2. The 30 days of support (E4) start the day of delivery.
3. Update `ACCOUNTS.md`: each account's "Current owner" becomes Sam.
