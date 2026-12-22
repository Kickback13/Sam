# Contract status — Housing4All + AZH Builders

Contract signed 9/21/2026, 6-month build ending about March 2027. Checked against the repo, the live database and Vercel's Production settings. Client decisions are in `CLIENT-DECISIONS.md`; what's blocked on Sam is in `WAITING-ON-SAM.md`.

**Last updated:** 2026-12-22.

**Statuses:**

- **DONE**: built and in use, or ready to use.
- **PARTIAL**: some of it works; the gap is named.
- **NOT STARTED**: nothing built yet.
- **CHANGED**: Sam changed the scope (date given).

## Month 1

| #   | Item                         | Status         | Evidence / gap                                                                                                                                                                                                                                                                                                               |
| --- | ---------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1  | Business emails per business | NOT STARTED    | `ACCOUNTS.md`: Sam's account emails are still to be decided. Slots are ready in `ACCOUNTS.md`.                                                                                                                                                                                                                               |
| M2  | Housing4All website          | DONE (initial) | thehousing4all.com is live (separate Vercel project). Follow-up: its lead forms are `mailto:` links → app-hosted seller form (item 9).                                                                                                                                                                                       |
| M3  | AZH website                  | DONE (initial) | azhbuilders.com has been live since 9/30 (separate Vercel project), with /privacy and /terms#sms. Its GoHighLevel forms break when GoHighLevel is cancelled: the request form (`/r/<slug>`) and the job application (`/f/<slug>`, ADR-065, waiting on its database update) replace them; paste the embed code once approved. |
| M4  | Google Business Profiles     | DONE (initial) | Both cleaned up in October. AZH has 42 reviews (4.7); Housing4All has 3 reviews, so it needs more. Review requests and a Reviews to ask list are built (ADR-066/067): add each business's review link in Settings → Outreach.                                                                                                |
| M5  | GoHighLevel cleanup          | CHANGED 11/18  | No GoHighLevel connection; spreadsheet import instead (`import-wizard.tsx`). AZH's one-time import brought in 16,874 contacts and 6,844 deals.                                                                                                                                                                               |
| M6  | Local text line              | PARTIAL        | AZH: two-way texting with STOP, tested 12/17. A2P brand and campaign are approved; the senders are 941/915 numbers, not local 619 ones. Housing4All: needs its own registration (SMS terms drafted in `docs/legal/`).                                                                                                        |
| M7  | AI receptionist              | PARTIAL        | Live on both businesses' Twilio numbers (941 = Housing4All, 915 = AZH), each with its own agent, in English and Spanish; calls are logged in the app. The 12/17 duplicate-log and caller-name bugs are fixed and verified on live calls. **Not yet on Sam's real numbers** (carrier forwards: Michael).                      |

**M7 progress:**

- Forwarded calls go straight to the AI, and each call is tagged with the business it came in on: done 12/20.
- Morning summary of missed calls: built 12/20, switched off until Sam names who gets it (`WAITING-ON-SAM.md` W3).
- Calendar booking by the AI: built 12/20, switched off until the tools are added to the ElevenLabs agents (`RECEPTIONIST-AGENT-TOOLS.md`).
- Mid-call transfer to a person: built 12/20, switched off until Sam names who takes transfers (W4) and the tool is added to the ElevenLabs agents.

## Housing4All modules

| #   | Item                                     | Status               | Evidence / gap                                                                                                                                                                                                                                                                                                                                                                                                               |
| --- | ---------------------------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H1  | Deal finder + buy box                    | PARTIAL              | Buy box, forwarded alert emails (Crexi verified), paste and CSV are built. There's no direct scanning of Crexi, LoopNet, CoStar or MLS (no-scraping rule). Waiting on Sam to forward his alert emails.                                                                                                                                                                                                                       |
| H2  | County verification + comps              | PARTIAL              | Comps are suggested from workspace data. Listings can be checked against the RentCast property record (county assessor data; free plan, ADR-072). An official county source is still "Not connected" (ADR-024). Needs Sam's OK and cost.                                                                                                                                                                                     |
| H3  | Instant alerts (text + email)            | PARTIAL              | In-app alerts work. Text alerts are built (ADR-059): each person opts in on the Alerts page; off until H4A_ALERT_TEXTS=on. Email is built but off until outbound email is connected.                                                                                                                                                                                                                                         |
| H4  | Owner, mortgage, foreclosure, skip trace | PARTIAL (code only)  | The RentCast adapter is built with no key (about $75/mo, needs Sam's OK). Foreclosure and skip trace need a provider (needs Sam's OK).                                                                                                                                                                                                                                                                                       |
| H5  | People database                          | PARTIAL              | `/prospects` ranks brokers, long-hold owners and property managers. The owner of record on a RentCast property record can be added to People or Companies and linked in one click (ADR-073), or for up to 25 properties at a time from the Properties page (ADR-076). It's empty until Sam's contacts are uploaded.                                                                                                          |
| H6  | Outreach + booking                       | PARTIAL              | Newsletters, follow-up sequences, 1:1 texting, the booking page, printed letters (ADR-060), LinkedIn drafts (ADR-061), text broadcast (ADR-063, switched off) and a templates library with optional AI improve (ADR-062) are built. Sending is off. Cold email: needs warmed domains (Sam's OK + cost).                                                                                                                      |
| H7  | Deal analysis                            | DONE                 | Underwriting, red flags, scenarios and PDF. Free references beside the numbers: Census neighborhood figures (ADR-074, live with no key), HUD fair market rents (ADR-070) and market rates (ADR-075), the last two off until Sam's free keys arrive. The PDF prints them with sources (ADR-077), and a red flag warns when rents are far above the ZIP median (ADR-078). The AI summary is off until an Anthropic key exists. |
| H8  | Pipeline (GoHighLevel sync dropped)      | DONE / CHANGED 11/18 | Pipeline board with stage history and CSV contact import. No GoHighLevel sync, by Sam's decision. GoHighLevel exit: contacts, tags, opt-outs, deals, stages and notes import (ADR-064); the seller lead form moves to `/f/<slug>` (ADR-065).                                                                                                                                                                                 |
| H9  | Housing4All Network app                  | CHANGED 11/17        | Community moves to Telegram/WhatsApp. The in-app web app (`/n/[slug]`) is built and stays available.                                                                                                                                                                                                                                                                                                                         |
| H10 | AI receptionist                          | see M7               |                                                                                                                                                                                                                                                                                                                                                                                                                              |
| H11 | Website + Google profile                 | see M2, M4           |                                                                                                                                                                                                                                                                                                                                                                                                                              |
| H12 | Handover + training                      | PARTIAL              | `HANDOVER.md`, `TRAINING.md` (updated 12/21 for every feature built so far), the `RUNBOOK.md` feature-switch list, and the in-app Training section (1 Housing4All video).                                                                                                                                                                                                                                                    |

## AZH Builders modules

| #   | Item                   | Status        | Evidence / gap                                                                                                                                          |
| --- | ---------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A13 | CRM                    | DONE          | 16,874 contacts and 73 companies; both offices with ZIP routing                                                                                         |
| A14 | Project pipeline       | DONE          | 6,844 deals; estimates and PDF, schedule, budget, change orders                                                                                         |
| A15 | AZH community app      | CHANGED 11/17 | Moves to Telegram/WhatsApp. The in-app community is built and stays available.                                                                          |
| A16 | Communication hub      | PARTIAL       | Texting and the Messages inbox are live. Newsletters and text broadcast (ADR-063) are built but off. Cold email needs warmed domains (Sam's OK + cost). |
| A17 | Homeowner request form | DONE (built)  | `/r/[slug]` in English and Spanish, with photos and consent. Not embedded on azhbuilders.com yet (item 9).                                              |
| A18 | Website + Google       | see M3, M4    |                                                                                                                                                         |
| A19 | Handover + training    | PARTIAL       | 10 AZH training videos in the app; none watched yet                                                                                                     |

## End of contract

| #   | Item                  | Status                  | Evidence / gap                                                  |
| --- | --------------------- | ----------------------- | --------------------------------------------------------------- |
| E1  | Integrations finished | PARTIAL                 | See below.                                                      |
| E2  | Training delivered    | PARTIAL                 | Videos and docs exist. No sessions have been held.              |
| E3  | Ownership to Sam      | NOT STARTED (by design) | Happens at final payment. Steps are in `OWNERSHIP-TRANSFER.md`. |
| E4  | 30 days of support    | NOT STARTED             | Starts at delivery.                                             |
| E5  | sams4all.com          | DONE on Vercel          | Moving it to GoDaddy is Sam's call (`WAITING-ON-SAM.md`).       |

**E1 breakdown:**

- **Connected:** Twilio, ElevenLabs, Resend inbound, Inngest, push keys, Census ACS (free, no key needed).
- **Built, waiting on a free key from Sam:** HUD USER (W23), FRED (W24), Lob test mode (W25).
- **Not connected:** Anthropic, RentCast, county data, Google, outbound email.

## Free add-ons (Section 5.3, Sam pays third-party costs only)

| #   | Item              | Status      | Evidence / gap                                                                                                                                                        |
| --- | ----------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| X1  | AZH company lists | NOT STARTED | The target is recorded (CLIENT-DECISIONS, 10/28). It needs a data vendor (needs Sam's OK and cost).                                                                   |
| X2  | Direct mail       | PARTIAL     | Printed letters and address labels are built (ADR-060). Free Lob test-mode proofs are built, waiting on a test key (ADR-071). A mail vendor is Sam's choice and cost. |
