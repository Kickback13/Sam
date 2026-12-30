# Receptionist agent tools (ElevenLabs)

The AI receptionist can call the app during a phone call. There are three tools: check the open times on the business's booking page, book one (ADR-057), and transfer the caller to a person (ADR-058, Tool 3 below). The booking tools are **off** until all three of these are done:

1. **Vercel:** set `RECEPTIONIST_TOOL_SECRET` to a long random value (32+ characters), then redeploy. It's free. Until it's set, the tools answer "not connected" and the Setup page says so.
2. **The app:**
   - Calendar → Booking page settings → turn the booking page on (Housing4All only; AZH has no booking page).
   - Receptionist → Setup → tick **"The AI can book calls on our booking page"** → Save.
3. **ElevenLabs:** add the two tools below to that business's agent and update its prompt.

Each business's tools use that business's own connection token: the same token as its Twilio links (Receptionist → Setup → Connection links). If the links are remade, update the tools too.

## Tool 1 — `check_availability`

- Type: **Webhook** (server tool), method **POST**
- URL: `https://sams4all.com/api/receptionist/tools/<TOKEN>/availability`
- Header: `X-Receptionist-Tool-Secret` = the `RECEPTIONIST_TOOL_SECRET` value. Store it as an ElevenLabs **secret**, never in the prompt.
- Description: "Get the next open times to book a call with the team. Call it before offering times."
- Body parameters:
  - `from_date` (string, optional): "YYYY-MM-DD", only if the caller asks for a specific day or later.
  - `language` (string, optional): "en" or "es", the language of the call.

The response has `message` (what to do), and `slots` with `start` (an exact time to pass to `book_call`) and `label` (how to say it).

## Tool 2 — `book_call`

- Type: **Webhook**, method **POST**
- URL: `https://sams4all.com/api/receptionist/tools/<TOKEN>/book`
- Header: `X-Receptionist-Tool-Secret` (the same secret)
- Description: "Book the time the caller chose. Use a `start` value exactly as check_availability returned it."
- Body parameters:
  - `start` (string, required): the chosen slot's `start`.
  - `name` (string, required): the caller's full name.
  - `phone` (string, optional): use the dynamic variable `{{system__caller_id}}` unless the caller gives another number.
  - `email` (string, optional)
  - `note` (string, optional): one line about what the call is for.
  - `language` (string, optional): "en" or "es".
  - `call_id` (string, optional): the dynamic variable `{{system__call_sid}}`.

It answers `ok: true` with a confirmation `message`, or `ok: false` with what to say instead: the time was just taken, booking is off, or the details were invalid.

## Tool 3 — `transfer_call` (ADR-058)

Off until Receptionist → Setup → **"The AI can transfer callers to a person"** is ticked and a transfer number is saved. It works only during the receptionist's business hours, and needs the same `RECEPTIONIST_TOOL_SECRET` (no other key: it uses the Twilio login texting already has).

- Type: **Webhook**, method **POST**
- URL: `https://sams4all.com/api/receptionist/tools/<TOKEN>/transfer`
- Header: `X-Receptionist-Tool-Secret` (the same secret)
- Description: "Transfer the caller to a person on the team. Only use it when the caller asks for a person or it's urgent."
- Body parameters:
  - `caller` (string, required): the dynamic variable `{{system__caller_id}}`.
  - `call_id` (string, required): the dynamic variable `{{system__call_sid}}`.
  - `department` (string, optional): a department name the caller asked for, exactly as listed in Receptionist → Routes.
  - `language` (string, optional): "en" or "es".

On success the caller hears "One moment while I connect you" and the phone rings for about 20 seconds. If nobody picks up, the caller hears that someone will call back, and the callback task stays. If the tool answers `ok: false`, the agent says what `message` tells it (usually: take a message).

Prompt line for transfers:

> If the caller asks for a person, or the matter is urgent, first get their name and a one-line reason, then use transfer_call. If it says transfers aren't available, take a message and say someone will call back.

## Data collection — seller leads (ADR-081, Housing4All)

No tool and no secret: the AI's post-call report already reaches the app. When Receptionist → Setup → **"A seller's call becomes a New Deal in the pipeline"** is ticked, a call whose report says the caller is a seller, with a street address, becomes a deal in the first pipeline stage.

In ElevenLabs, open the Housing4All agent → **Analysis** → **Data collection**, and add these fields (type _String_, except units):

| Identifier         | Description to paste                                                                                           |
| ------------------ | -------------------------------------------------------------------------------------------------------------- |
| `caller_type`      | Who is calling, in one word: seller, buyer, broker, tenant or other. Seller = owns a property and may sell it. |
| `property_address` | The street address of the property the caller is talking about, with the number. Empty if none was given.      |
| `property_city`    | The property's city. Empty if not said.                                                                        |
| `property_zip`     | The property's 5-digit ZIP code. Empty if not said.                                                            |
| `property_units`   | (Integer) How many units the property has. Empty if not said.                                                  |

Keep the existing `caller_name` field. Add to the prompt:

> If the caller owns a property and is thinking of selling, ask for the property's street address and how many units it has, then say someone from the team will call back.

What the caller says is stored as **"Told to the AI receptionist by the caller"**, never as verified. AZH has no seller pipeline, so the switch only shows for Housing4All.

## Prompt lines to add (keep the existing first message)

Keep the first message as it is: it asks for **recording consent** (California is all-party) and says the caller is talking to a **virtual assistant**. Add:

> If the caller wants to talk with the team or set up a call, use check_availability and offer one or two of the times it returns, read from each slot's label. When they pick one, ask for their full name, confirm their phone number, then use book_call with that slot's start. Read back the confirmation. If a tool says booking isn't available, take a message instead. Never invent times.

## Test

1. Use Michael's number, (559) 349-0869, only.
2. Call the business's Twilio number, let the AI answer, ask to book a call and pick a time.
3. Check:
   - Calendar shows the booking;
   - the contact has the booking with the note "Booked by the AI receptionist during a phone call.";
   - the host has a "Booked call" task.
4. Cancel the test booking from Calendar afterwards.
5. Seller leads: call again, say you own a fourplex at a made-up address and want to sell. Within a minute the call shows **"Seller lead: open the deal"**, and Pipeline has a New Deal "Seller call: <address>". Ask Michael before deleting the test deal.
