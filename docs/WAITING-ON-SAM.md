# Waiting on Sam

Things the build can't finish without Sam: a decision, an account, a file, or OK to spend money. Each one is dated. Michael asked that these count as **client-side pauses under Section 8.1** of the contract: while an item waits here, the work that depends on it is paused, not late.

**Last updated:** 2026-12-20. When Sam answers, move the answer to `CLIENT-DECISIONS.md` with the date and delete the row here.

## Decisions and information

| #   | What we need from Sam                                                                                                                                                                                                  | Waiting since | What it unblocks                                                     |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | -------------------------------------------------------------------- |
| W1  | **Forward his Housing4All deal alert emails** (Crexi, LoopNet and the like) to the app's forwarding address, shown in Settings → Integrations.                                                                         | 2026-11-17    | H1 deal finder runs on real listings instead of paste and CSV.       |
| W2  | **His Housing4All contact spreadsheet** (an export from GoHighLevel or his phone) for the import wizard.                                                                                                               | 2026-11-18    | H5 people database, H6 outreach, H8 pipeline for Housing4All.        |
| W3  | **Who gets the morning summary** of missed calls, per business: phone numbers for texts, emails, or both.                                                                                                              | 2026-11-17    | M7 morning summary (built, switched off).                            |
| W4  | **Who takes transferred calls**, per business (AZH's office manager left on 12/17).                                                                                                                                    | 2026-12-17    | M7 mid-call transfer (built, switched off until named).              |
| W5  | **Who calls AZH callers back** during business hours, and who owns the "Call back" tasks.                                                                                                                              | 2026-12-17    | AZH receptionist routes; tasks stop being unassigned.                |
| W6  | **619-843-1663 (T-Mobile cell): forward or port?** Forwarding is free and reversible. Porting moves the number to Twilio (needs the T-Mobile account PIN and a bill; the cell stops ringing on his phone).             | 2026-12-17    | The AI receptionist on Housing4All's real number.                    |
| W7  | **Where to put the AZH request form and job application**: which pages of azhbuilders.com, and whether they replace the GoHighLevel forms there (same question for the Housing4All seller form on thehousing4all.com). | 2026-12-20    | A17 embedded on the website; GoHighLevel can be cancelled.           |
| W8  | **GoDaddy:** does he still want sams4all.com moved to GoDaddy, and when? It works on Vercel today; a move risks a short outage and is his call.                                                                        | 2026-11-17    | E5.                                                                  |
| W9  | **Business account emails**, one for Housing4All and one for AZH, so accounts can be moved under his name (slots are in `ACCOUNTS.md`).                                                                                | 2026-10-28    | M1, and the ownership transfer at the end (`OWNERSHIP-TRANSFER.md`). |
| W10 | **AZH legal name** for Twilio: "Azh Builders Inc" or "A Z H Builder Inc"? His IRS EIN letter decides.                                                                                                                  | 2026-12-17    | Correct business name on the texting registration.                   |

## Access he needs to give

| #   | Access                                                                                                          | Waiting since | What it unblocks                                                   |
| --- | --------------------------------------------------------------------------------------------------------------- | ------------- | ------------------------------------------------------------------ |
| W11 | **Google Calendar**: connect his calendar so bookings show on it and busy times are blocked.                    | 2026-11-17    | The booking page (and the AI's bookings) checks his real calendar. |
| W12 | **Google Business Profile manager access** for both businesses (add the team as Managers, not Owners).          | 2026-11-17    | Review requests and profile updates from the team.                 |
| W13 | **Housing4All GoHighLevel login** (AZH's is already shared) to export tags, notes and stages before cancelling. | 2026-10-28    | A clean Housing4All import before GoHighLevel is cancelled.        |
| W23 | **HUD USER token** (free): a huduser.gov account, then API → Create token. Send it to Keanu or Michael.         | 2026-12-21    | HUD fair market rents for each ZIP on deal analysis.               |

## Needs Sam's OK because it costs money

Nothing on this list has been signed up for. Prices are the vendor's public list price on the date shown; check again before buying.

| #   | Service                                                                                                                                         | About                           | What it unblocks                                                                  | Waiting since |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | --------------------------------------------------------------------------------- | ------------- |
| W14 | **RentCast** property data                                                                                                                      | Free plan to start; $75/mo full | H4 owner, value and rent data (the adapter is built, no key).                     | 2026-10-28    |
| W15 | **County records data** (ATTOM, PropertyRadar or similar)                                                                                       | varies, $100+/mo                | H2 county verification. There is no free source (ADR-024).                        | 2026-11-17    |
| W16 | **Skip trace** (phone and email lookup for owners)                                                                                              | per lookup                      | H4 skip trace.                                                                    | 2026-11-17    |
| W17 | **X1: AZH company lists** (about 300 companies a month, $5–50M revenue)                                                                         | vendor pricing                  | X1. Data vendor is his choice.                                                    | 2026-10-28    |
| W18 | **X2: direct mail** vendor                                                                                                                      | per piece                       | X2. Printable letters work without a vendor; free Lob proofs are built (ADR-071). | 2026-10-28    |
| W19 | **Anthropic API key** (AI summaries and the "Improve with AI" button)                                                                           | usage-based                     | AI summaries in deal analysis and message drafts.                                 | 2026-11-17    |
| W20 | **Cold email**: separate warmed-up sending domains and inboxes                                                                                  | $10–30/mo each                  | Cold email sequences (built switched off).                                        | 2026-12-20    |
| W21 | **ElevenLabs paid plan** if call volume grows (Free plan: 15 minutes a month, shared by both receptionists)                                     | from about $5/mo                | The receptionist keeps answering once the free minutes run out.                   | 2026-12-20    |
| W22 | **Twilio backup card.** Auto-recharge is on (below $10, tops up to $30) with one card. A second card avoids a suspension like the one on 12/16. | $0                              | Texting and calls don't stop if the card fails.                                   | 2026-12-20    |
