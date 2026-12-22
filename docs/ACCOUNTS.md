# Accounts & Ownership

Rule: Sam owns everything. Each third-party account ultimately lives under one of Sam's emails — one for **Housing4All** and one for **AZH Builders**. Development may run on Keanu's accounts; every account is listed here with its transfer plan. Never put credentials in this file.

Sam's account emails: **TBD (question open for Sam, `WAITING-ON-SAM.md` W9)** — referred to below as `SAM_H4A_EMAIL` and `SAM_AZH_EMAIL`. Fill in once Sam picks them (business emails, not his personal Gmail):

| Slot            | Used for                                                                    | Email |
| --------------- | --------------------------------------------------------------------------- | ----- |
| `SAM_H4A_EMAIL` | GitHub, Vercel, Supabase, Resend, Inngest, Anthropic, ElevenLabs, data APIs | TBD   |
| `SAM_AZH_EMAIL` | AZH-only services (AZH Google Business Profile, AZH vendors)                | TBD   |

The move at final payment is in `OWNERSHIP-TRANSFER.md`.

Sam's **app login** (confirmed 2026-10-28): his personal Gmail — invite it as **Owner** in both the Housing4All and AZH Builders workspaces (Settings → Members). Kept out of this file on purpose while the repo isn't private.

| Service                                                | Purpose                                                                                 | Current owner                                                                                                                                               | Plan / cost                                                    | Target owner                          | Transfer plan                                                                                                                                                                                 | Phase  |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| GitHub `Kickback13/Sam`                                | Source code                                                                             | Keanu (`Kickback13`)                                                                                                                                        | Free                                                           | Sam (`SAM_H4A_EMAIL` GitHub org/user) | Settings → Transfer ownership to Sam's account/org; make private; re-link Vercel Git                                                                                                          | 1      |
| Vercel project `housing4all-platform`                  | Hosting (prod + previews)                                                               | Keanu, team **ERA Ventures**                                                                                                                                | Team plan (existing, Keanu) — $0 incremental for now           | Sam's Vercel team                     | Project → Settings → Transfer project to Sam's team (Pro $20/mo/member if commercial use requires)                                                                                            | 1      |
| Supabase project `jcrjzmflepnvvvneahvs` (ca-central-1) | DB, Auth, Storage                                                                       | Org **Kondense AI**                                                                                                                                         | **Pro** — $25/mo (org plan)                                    | Sam's Supabase org                    | Project → Settings → General → Transfer project to Sam's org                                                                                                                                  | 1      |
| Google Cloud OAuth client                              | "Sign in with Google"                                                                   | not created                                                                                                                                                 | Free                                                           | `SAM_H4A_EMAIL`                       | Create in Sam's Google Cloud project; paste client ID/secret into Supabase → Auth → Providers → Google                                                                                        | 1      |
| Email (SMTP for auth emails)                           | Magic links / invites to non-team emails                                                | Supabase built-in (team members only, rate-limited)                                                                                                         | Free                                                           | Resend under `SAM_H4A_EMAIL`          | Configure Resend SMTP in Supabase → Auth → SMTP (Resend free 3k/mo, Pro $20/mo)                                                                                                               | 1–2    |
| Resend                                                 | Inbound (forwarded alert emails, Phase 2A) · later outbound                             | Set up — `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `INBOUND_EMAIL_DOMAIN` in Vercel (Production); Integrations shows Connected                             | Free → $20/mo                                                  | `SAM_H4A_EMAIL`                       | Confirm the Resend account is under Sam; if not, Sam creates one and the three env values are replaced                                                                                        | 2      |
| Inngest                                                | Background jobs (forwarded-email processing, Phase 2A)                                  | Keanu (`kickback13`) via the Inngest Vercel integration — `INNGEST_EVENT_KEY` / `INNGEST_SIGNING_KEY` set for Production + Preview                          | Free (Hobby)                                                   | `SAM_H4A_EMAIL`                       | Transfer: Sam creates an Inngest account, Keanu removes the integration, Sam installs it on the project (keys are replaced automatically)                                                     | 2      |
| Anthropic API                                          | AI summaries with citations                                                             | not created                                                                                                                                                 | Usage-based                                                    | `SAM_H4A_EMAIL`                       | Create org under Sam; key in Vercel env                                                                                                                                                       | 2–3    |
| Data API (ATTOM / RentCast / PropertyRadar)            | Property intelligence                                                                   | not chosen                                                                                                                                                  | Paid (ADR in Phase 3)                                          | `SAM_H4A_EMAIL`                       | Sam signs up; key in Vault                                                                                                                                                                    | 3      |
| Mapbox                                                 | Maps                                                                                    | not created                                                                                                                                                 | Free tier                                                      | `SAM_H4A_EMAIL`                       | Create under Sam                                                                                                                                                                              | 3      |
| Skip-trace provider                                    | Owner contact lookup                                                                    | Sam's existing account (TBD)                                                                                                                                | Usage-based                                                    | Sam                                   | Sam supplies API access                                                                                                                                                                       | 4      |
| GoHighLevel                                            | Import of contacts + opportunities (5A one-time, 5B automatic, one-way), then cancelled | Sam (existing) — AZH active; Housing4All to be reactivated                                                                                                  | Sam's plan                                                     | Sam                                   | Sam creates a read-only Private Integration token per sub-account and pastes it in Settings → Integrations → GoHighLevel (stored in Supabase Vault); disconnect + cancel GHL after the import | 5      |
| Google Workspace (Gmail/Calendar/Business Profile)     | Calendar, email, GBP                                                                    | Sam (existing)                                                                                                                                              | Sam's plan                                                     | Sam                                   | OAuth in Phase 5                                                                                                                                                                              | 5      |
| Twilio                                                 | Texting (AZH, A2P 10DLC approved) + receptionist calls                                  | Twilio account "My first Twilio account" (`AC6a40…f515`), Sam's card on file; Michael is an admin user (no billing access). Details below                   | Pay as you go — see "Twilio + ElevenLabs: what's set up" below | Sam (account owner)                   | Already Sam's per Michael; Sam to confirm ownership and turn on auto-recharge                                                                                                                 | 4D / 7 |
| ElevenLabs                                             | Conversational AI receptionist                                                          | Set up — agent "Sams 4 All Receptionist" on SIP trunk number +1 941-219-0121; `RECEPTIONIST_AI_SIP_URI`, `ELEVENLABS_WEBHOOK_SECRET` in Vercel (Production) | Free plan ($0, 15 call minutes a month; checked Dec 20, 2026)  | `SAM_H4A_EMAIL`                       | Confirm which login owns it and the plan; move to Sam if needed                                                                                                                               | 7      |

## Domains

- `thehousing4all.com` — marketing site, **separate project, do not touch**.
- The app runs on **sams4all.com** (Vercel), decided 2026-11-17. Sam may move the domain to GoDaddy later (`WAITING-ON-SAM.md` W8).

## Phase 2A — forwarded alert emails (Resend inbound): what Sam creates

Until these are done, **Settings → Integrations → Forwarded alert emails** shows **Not connected**, and listings come in by hand, CSV upload or **Deal Finder → Paste an email** (all working now). Nothing below is done by the agency; Sam creates the accounts and pastes the values into Vercel (or shares them with Keanu through a password manager — never by email or chat).

**1. Resend account** — sign up at resend.com with `SAM_H4A_EMAIL`. Free plan is enough to start.

**2. Receiving domain** — pick one:

- **Recommended: a subdomain of thehousing4all.com** (keeps Sam's normal email untouched). In Resend → **Domains** → **Add domain** → `inbound.thehousing4all.com` → turn on **Receiving**. Resend then shows the exact DNS record; add it where thehousing4all.com's DNS is managed:

  | Type | Host / name | Value (copy from Resend)                                                     | Priority |
  | ---- | ----------- | ---------------------------------------------------------------------------- | -------- |
  | MX   | `inbound`   | the receiving host Resend shows, e.g. `inbound-smtp.us-east-1.amazonaws.com` | 10       |

  **Do not change the existing MX records on `thehousing4all.com` itself** — those deliver Sam's normal mail. Only the new `inbound` subdomain record is added. Wait for Resend to show the domain as verified.

- **No-DNS option:** use the receiving domain Resend gives every account (`<something>.resend.app`). Works immediately; the forwarding address just looks less branded.

**3. Webhook** — Resend → **Webhooks** → **Add endpoint**:

- URL: `https://housing4all-platform.vercel.app/api/inbound/email` (or the final app domain once Sam picks one)
- Event: **`email.received`** only
- Copy the **signing secret** (starts with `whsec_`).

**4. API key** — Resend → **API Keys** → create a key with **Full access** (the app needs to read received emails; a sending-only key can't). Name it `housing4all-platform`.

**5. Vercel environment variables** — project `housing4all-platform` → Settings → Environment Variables, **Production only** (leave Preview empty: previews use the production database, and without the secret the preview endpoint refuses every request):

| Name                    | Value                                                                   |
| ----------------------- | ----------------------------------------------------------------------- |
| `RESEND_API_KEY`        | the key from step 4                                                     |
| `RESEND_WEBHOOK_SECRET` | the `whsec_…` secret from step 3                                        |
| `INBOUND_EMAIL_DOMAIN`  | `inbound.thehousing4all.com` (or the `….resend.app` domain from step 2) |

Then redeploy production. The app never stores these in the database or in git.

**6. Create the forwarding address** — in the app, an owner/admin opens **Settings → Integrations → Forwarded alert emails → Create forwarding address**. It looks like `deals.<random>@inbound.thehousing4all.com`, is shown **once** (copy it), and works only for that workspace. "Replace address" revokes the old one.

**7. Forward the alerts** — in the inbox that receives the LoopNet / Crexi / broker alerts (Gmail): Settings → **Forwarding and POP/IMAP** → **Add a forwarding address** → paste the address. Gmail sends a confirmation code to it; the code appears in **Deal Finder → Emails** within a minute. Enter it in Gmail, then create a filter (e.g. from the alert senders) → **Forward it to** that address. Forwarding by hand also works.

**8. Inngest — already connected (on Keanu's account).** The Inngest Vercel integration is installed on `housing4all-platform` and sets `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY` (Production + Preview); after the merge, Inngest syncs the app at `/api/inngest` on each deploy. Each forwarded email is then processed in the background with retries. Nothing for Sam to do now; to move it to Sam's account later, see the table above. (Without Inngest the same processing runs inside the webhook request and Resend retries on failure.)

**Owner alert email (off in 2A)** — built but switched off. To turn it on later: verify a **sending** domain in Resend (e.g. `send.thehousing4all.com`, with the SPF/DKIM records Resend lists), then set `ALERT_EMAIL_FROM` (e.g. `Housing4All Alerts <alerts@send.thehousing4all.com>`) and `H4A_ALERT_EMAILS=on`. It only ever emails the workspace owner's address. No SMS.

**Newsletters (Phase 4A, off)** — built but switched off. To turn on: in Sam's Resend account verify a **sending** domain per business (e.g. `send.thehousing4all.com` for Housing4All and a subdomain of AZH's own domain for AZH, each with the SPF/DKIM records Resend lists); in the app, **Settings → Outreach** in each workspace: sender name, From address on that domain, reply-to, and the business's mailing address (required by CAN-SPAM); then set `OUTREACH_EMAIL=on` (with `RESEND_API_KEY`) in Vercel **Production only**. Previews never send. Resend's free plan covers 3,000 emails/month; paid plans start at $20/month (check current pricing before choosing).

**Costs:** Resend Free ($0; Pro $20/mo if volume grows). Inngest Hobby ($0). No other new services in 2A.

## GoHighLevel import (Phase 5A): what Sam (or Michael, as admin) does

Per workspace (AZH now; Housing4All once its GHL is reactivated):

1. In GoHighLevel, open the sub-account → **Settings → Private Integrations → Create new integration**. Name it e.g. "Platform import". Scopes: **View Contacts** (`contacts.readonly`) and **View Opportunities** (`opportunities.readonly`) — nothing else. Copy the token (shown once).
2. Copy the **Location ID** (Settings → Business Profile, or the id after `/location/` in the GHL address bar).
3. In the platform, as owner/admin: **Settings → Integrations → GoHighLevel → Connect and import**, paste both, click **Test and connect**.
4. **Import contacts**, check the import report, then map stages and **Import opportunities**.
5. Optional (Phase 5B): tick **Import automatically** and choose how often. New GHL contacts and opportunities, and deals moved in GHL, then come over on their own while an owner/admin uses the app (or press **Import now**). Same token; nothing is written to GHL.
6. When GHL is about to be cancelled, press **Import now** once more, then **Disconnect** and delete the integration in GHL.

Never send the token by email or chat; paste it straight into the app.

## Housing4All Network (Phase 6A): what's needed for real members

Members sign in with an emailed magic link or Google. Supabase's built-in email sends only to the project's team, so before inviting outside members, Sam needs **one** of:

1. **Resend SMTP in Supabase Auth (recommended):** in Sam's Resend account verify a sending domain (e.g. `send.thehousing4all.com`), create an SMTP key, then Supabase → Authentication → SMTP Settings → enable custom SMTP with Resend's host/port/user and that key, sender e.g. `Housing4All <login@send.thehousing4all.com>`. (Same Resend account as newsletters.)
2. **Google sign-in:** create the OAuth client in Sam's Google Cloud project and paste it into Supabase → Authentication → Providers → Google (members with Gmail/Google accounts can then sign in without email).

Invite links themselves are copied and sent by the team (text or email) until the app sends invite emails through Resend.

## AI receptionist (Phase 7A): what Sam sets up

1. **Twilio** (account under Sam): buy a local San Diego number (or port Sam's). In the number's **Voice configuration**: "A call comes in" → Webhook, `POST`, the _Twilio · A call comes in_ link from **Receptionist → Setup → Connection links**; "Call status changes" → the _status_ link. Put the account's **Auth Token** in Vercel as `TWILIO_AUTH_TOKEN` (Production only) and the number as `TWILIO_CALLER_ID`. **Texting (Phase 4D, optional, has costs):** also add `TWILIO_ACCOUNT_SID` (the "AC…" Account SID). US business texting needs **A2P 10DLC** brand + campaign registration in Twilio first (one-time and monthly fees; Sam decides). Then, in **Settings → Integrations → Texting**: save the sending number, create the receiving link and paste it into the number's **Messaging → "A message comes in"** (Webhook, `POST`), and switch texting on. **Spanish opt-outs (ADR-043):** the app already treats ALTO / PARA / PARAR / DETENER / CANCELAR / BAJA as STOP. In Twilio → Messaging → the Messaging Service → **Opt-Out Management** (Advanced Opt-Out), add Spanish as a language with the same words as opt-out keywords and a Spanish confirmation, so Twilio also blocks and confirms them. Twilio requires opt-in and help keywords for a new language too; see "Twilio + ElevenLabs: what's set up" below for what AZH uses.
2. **ElevenLabs** (account under Sam): create a Conversational AI agent with English and Spanish, a first message that says the call may be recorded, and a data-collection field `caller_name`. Enable its SIP/phone connection and put the SIP address in Vercel as `RECEPTIONIST_AI_SIP_URI`. Add a **post-call webhook** with the _ElevenLabs · Post-call webhook_ link and put its signing secret in Vercel as `ELEVENLABS_WEBHOOK_SECRET`.
3. In the app: **Receptionist → Setup** — turn it on, set hours, ring time, routes (who's rung first, keywords, who gets follow-ups), then call the number to test.

Costs are usage-based on both (per-minute voice + AI minutes); check current pricing on each site before choosing a plan.

## Twilio + ElevenLabs: what's set up (December 2026)

Recorded from the Twilio console, Vercel and the app on Dec 17, 2026. No secrets here: tokens and keys live only in Vercel.

**Twilio account:** "My first Twilio account", SID `AC6a40…f515` (full SID in Vercel). Sam's card is on file (per Michael). Michael's user is an admin without billing access.

**Phone numbers:**

| Number          | Used for                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------ |
| +1 941-219-0121 | Texting sender for AZH (`TWILIO_CALLER_ID`) and the AI receptionist line (ElevenLabs SIP trunk number) |
| +1 915-336-0730 | In the texting service's sender pool; planned as the AZH receptionist line (ADR-052)                   |

**Texting (A2P 10DLC), approved:**

- **Brand:** "Sams 4 All", Low Volume Standard. Its business profile carries the legal name **Azh Builders Inc**.
- **Campaign:** `CM0aca…7ca6`, Low Volume Mixed, AZH-only wording.
  - Opt-in is the AZH request form at sams4all.com/r/azh-builders.
  - Privacy: azhbuilders.com/privacy. Terms: azhbuilders.com/terms#sms.
- **Messaging Service:** "Sams 4 All texting", `MG0140…8cdb`, with both numbers in it.
  - Advanced Opt-Out is on, with AZH's STOP, HELP and START replies in English.
  - Spanish was added as a second language on Dec 18, 2026. Twilio matches whole-message keywords, any case:

    | Spanish | Keywords                                   | Reply                                                                                                                                         |
    | ------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
    | Opt-out | ALTO, PARA, PARAR, DETENER, CANCELAR, BAJA | AZH Builders: Ya no le enviaremos mensajes. Responda INICIAR para volver a suscribirse.                                                       |
    | Opt-in  | INICIAR, REANUDAR                          | AZH Builders: Se ha suscrito de nuevo a mensajes sobre su solicitud. Pueden aplicar tarifas de mensajes y datos. Responda ALTO para cancelar. |
    | Help    | INFORMACION                                | AZH Builders: Llame al (619) 202-0679 (San Diego) o (760) 691-5000 (Fallbrook). Responda ALTO para cancelar.                                  |

    These match the app's own keywords (ADR-043), so Twilio and the app agree on who is opted out. The replies have no accents on purpose, so each stays one SMS segment. AYUDA is deliberately not a Twilio keyword: the app answers AYUDA itself with the Spanish HELP reply from Settings, and a Twilio keyword would send a second reply.

  - Incoming messages go to the app's receiving link (Settings → Integrations → Texting setup).
- **App:** AZH Builders → Texting is on, sending from +1 941-219-0121. Tested Dec 16–17: send, reply and STOP all work. Spanish keywords tested Dec 18 from Michael's phone: ALTO opts out and INICIAR opts back in, each with its Spanish reply.

**AI receptionist:**

- Calls to +1 941-219-0121 ring a person first, then go to the ElevenLabs agent "Sams 4 All Receptionist" over SIP.
- The post-call webhook writes the call, summary, transcript and follow-up task to Housing4All → Receptionist (ADR-048, ADR-049).
- **ElevenLabs plan (checked Dec 20, 2026):** Free, $0, with 15 call minutes a month shared by every agent. About 38 seconds were used, by one test call. Each agent's Settings → Security → **Post-call Webhook** can override the workspace default ("Sams 4 All app post-call", HMAC, to sams4all.com).

**AZH receptionist line (ADR-052): setup steps, no new costs.** The app supports a second line with its own agent. To switch it on:

1. **ElevenLabs:** duplicate "Sams 4 All Receptionist" as an AZH agent and rewrite its prompt and first message for AZH Builders (construction, estimates, the San Diego and Fallbrook offices, "this call may be recorded"). Keep the `caller_name` data-collection field. Give it +1 915-336-0730 as its SIP trunk number.
2. **App, AZH Builders → Receptionist → Setup:** **Create connection links**, paste the AZH agent's SIP address into **AI agent address**, set hours and routes, tick **Receptionist on** and save.
3. **ElevenLabs, AZH agent → Security → Post-call Webhook:** override it with a new webhook to AZH's _ElevenLabs · Post-call webhook_ link. Add that webhook's signing secret in Vercel as a new Sensitive, Production variable `ELEVENLABS_WEBHOOK_SECRET_2` (leave `ELEVENLABS_WEBHOOK_SECRET` alone), then redeploy.
4. **Twilio, +1 915-336-0730 → Voice configuration:** "A call comes in" → AZH's _Twilio · A call comes in_ link (Webhook, POST); "Call status changes" → AZH's _status_ link.
5. Call the 915 number to test. The call lands in AZH Builders → Receptionist, never in Housing4All.

**Status (Dec 20, 2026): live.** All five steps are done. The agent "AZH Builders Receptionist" has its own post-call webhook, "AZH Builders app post-call". AZH Receptionist is on, Mon–Fri 8–5 Pacific, with no routes yet, so the AI answers every call. Twilio's 915 voice and status links point to AZH. Test call Dec 20: the AI greeted in English and switched to Spanish when asked. The call was filed once, in AZH only, with its summary, transcript, a contact and a "Call back…" task. That call was logged as English, which is fixed in ADR-054.

Minutes: both agents share the Free plan's 15 minutes a month. If the AZH line gets regular calls, a paid ElevenLabs plan will be needed; check its price before upgrading.

**Vercel env (Production):**

| Variable                      | Kind                         |
| ----------------------------- | ---------------------------- |
| `TWILIO_ACCOUNT_SID`          | secret                       |
| `TWILIO_AUTH_TOKEN`           | secret                       |
| `TWILIO_CALLER_ID`            | number                       |
| `RECEPTIONIST_AI_SIP_URI`     | address                      |
| `ELEVENLABS_WEBHOOK_SECRET`   | secret                       |
| `ELEVENLABS_WEBHOOK_SECRET_2` | secret (AZH agent's webhook) |

**Costs so far:**

| Item                  | One-time                                | Monthly                |
| --------------------- | --------------------------------------- | ---------------------- |
| Brand                 | about $4.50                             |                        |
| Campaign vetting      | $15                                     |                        |
| Campaign              |                                         | $1.50–10               |
| Two numbers           |                                         | about $1.15 each       |
| Per text and per call |                                         | usage-based            |
| Balance top-up        | after a low-balance suspension (Dec 16) |                        |
| ElevenLabs            |                                         | $0 (Free plan, 15 min) |

**Open items:**

1. **Legal name.** The Twilio profile says "Azh Builders Inc"; the contractor license and website say "A Z H Builder Inc". Sam's IRS EIN letter decides. Correct Twilio through support if needed.
2. **Auto-recharge.** On (checked Dec 20, 2026): below $10 it tops up to $30 on a Visa on file; balance $19.85, pay-as-you-go. No backup card; an expired older card can be deleted.
3. **Spanish opt-out words (ADR-043).** Done Dec 18, 2026 (see the table above).
4. **Voice compliance.** The "Voice registration" started Dec 1 for +1 941-219-0121 isn't finished. It's optional and helps calls avoid "Spam Likely" labels.
5. **Local number.** The 941 (FL) and 915 (TX) numbers may look like spam to San Diego customers. A 619 number added to the same Messaging Service is covered by the approved campaign.
6. **Housing4All texting.** It isn't covered by the approved campaign, so it needs its own brand and campaign.
7. **ElevenLabs.** Plan recorded (Free, 15 min a month). Still to record: which login owns the account.
8. **Emergency address on 915.** Twilio warns that +1 915-336-0730 has no emergency address ($75 per 911 call made from it). The line only receives calls, so the risk is low; adding Sam's office address in Twilio is free.

**Questions for Sam (next meeting):**

1. **AZH callbacks: who gets them?** AZH's receptionist has no routes, so every caller goes straight to the AI and its "Call back…" tasks are unassigned. Pick the person (or people, e.g. by job type or Spanish) whose phone rings first during business hours and who owns the callback tasks.

## Property data (Phase 3B): RentCast

1. Sam's RentCast account → **app.rentcast.io → API** → create an API key. Pick the plan Sam chose (or the free developer tier to try it).
2. In the app, as owner/admin: **Settings → Integrations → Property data (RentCast) → Connect RentCast**, paste the key, and set the **monthly request limit** to what the plan includes (the app refuses requests past it, so it can't run up overage). Saving makes no request.
3. Use it from any property's **Analyze** page: _Fetch property record_, _value estimate_, _rent estimate_ — one request each.

## Community push notifications (free, optional)

Generate a key pair once on any computer with Node: `npx web-push generate-vapid-keys`. Then, in Vercel → Project → Settings → Environment Variables (Production), add:

- `NETWORK_PUSH_PUBLIC_KEY`: the public key
- `NETWORK_PUSH_PRIVATE_KEY`: the private key (secret: never in git or chat)
- `NETWORK_PUSH_SUBJECT`: `mailto:` plus Sam's business email

Redeploy. The team page then shows "Push notifications: on" and members get the opt-in button.

## HUD USER (free): Fair Market Rents

1. Sam creates a free account at **huduser.gov → Datasets → API** (sign up with his own email), then **Create New Token**. No card, no plan.
2. Keanu or Michael adds it in Vercel as `HUD_API_TOKEN` (Production and Preview), then redeploys. The **HUD fair market rent** card on deal analysis lights up (ADR-070).

## US Census API key (free, optional): neighborhood figures

The **Neighborhood (Census)** card on deal analysis works with no key (ADR-074). A key only raises the Census's daily limit if the card ever says the Census refused.

1. Sam requests a key at **api.census.gov/data/key_signup.html** with his own email. It arrives by email; no card, no plan.
2. Keanu or Michael adds it in Vercel as `CENSUS_API_KEY` (Production and Preview), then redeploys.

## FRED (free): market interest rates

1. Sam creates a free account at **fredaccount.stlouisfed.org** with his own email, then **My Account → API Keys → Request API Key** (a 32-character key). No card, no plan.
2. Keanu or Michael adds it in Vercel as `FRED_API_KEY` (Production and Preview), then redeploys. The **Market rates** card on deal analysis lights up (ADR-075).

## Lob (direct mail): free test key now, live later with Sam's OK

1. Sam creates a Lob account at **lob.com** with his own email (no card needed for test mode). Under **Settings → API Keys**, copy the **Test** key (starts with `test_`).
2. Keanu or Michael adds it in Vercel as `LOB_API_KEY`, then redeploys. **Outreach → Letters → Make a mail proof** then makes free PDF proofs. Nothing is printed or mailed.
3. Real mailing (a `live_` key plus `H4A_DIRECT_MAIL_LIVE=on`) waits on Sam approving the per-piece cost (W18); sending real letters in bulk isn't built yet (ADR-071).
