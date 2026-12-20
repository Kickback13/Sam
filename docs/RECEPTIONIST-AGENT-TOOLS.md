# Receptionist agent tools (ElevenLabs)

The AI receptionist can call the app during a phone call. Today there are two tools: check the open times on the business's booking page, and book one (ADR-057). Both are **off** until all three of these are done:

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
