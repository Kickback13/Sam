/**
 * Receptionist connection settings (env). All optional — missing ⇒ "Not connected".
 *
 *   TWILIO_AUTH_TOKEN           verifies Twilio's requests (from Sam's Twilio account)
 *   TWILIO_CALLER_ID            optional: number shown when forwarding (the Twilio number)
 *   ELEVENLABS_WEBHOOK_SECRET   verifies ElevenLabs' post-call webhook. Several secrets may be
 *                               given, comma-separated (one per webhook: each business's
 *                               agent can post to its own webhook, ADR-052).
 *   ELEVENLABS_WEBHOOK_SECRET_2 optional second webhook's secret (e.g. AZH's agent), so adding
 *                               one never needs the first (hidden) value re-entered (ADR-053).
 *   RECEPTIONIST_AI_SIP_URI     where Twilio hands unanswered calls to the AI agent (SIP address
 *                               from ElevenLabs), for any workspace without its own address in
 *                               Receptionist → Setup. Neither ⇒ unanswered calls go to voicemail.
 */
export type ReceptionistConfig = {
  twilio: { connected: boolean; authToken: string | null; callerId: string | null };
  elevenlabs: { connected: boolean; webhookSecrets: string[] };
  aiSipUri: string | null;
};

export function receptionistConfig(
  env: Record<string, string | undefined> = process.env,
): ReceptionistConfig {
  const authToken = env.TWILIO_AUTH_TOKEN?.trim() || null;
  const webhookSecrets = [env.ELEVENLABS_WEBHOOK_SECRET, env.ELEVENLABS_WEBHOOK_SECRET_2]
    .join(",")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    twilio: {
      connected: Boolean(authToken),
      authToken,
      callerId: env.TWILIO_CALLER_ID?.trim() || null,
    },
    elevenlabs: { connected: webhookSecrets.length > 0, webhookSecrets },
    aiSipUri: validSipUri(env.RECEPTIONIST_AI_SIP_URI),
  };
}

/** A usable SIP address ("sip:…" / "sips:…"), or null. */
export function validSipUri(value: string | null | undefined): string | null {
  const v = value?.trim() || null;
  return v && v.length <= 300 && /^sips?:[^\s<>"]+$/i.test(v) ? v : null;
}

/** The AI agent for a workspace: its own address first, else the app-wide one. */
export function aiSipFor(workspaceSip: string | null | undefined, cfg: ReceptionistConfig) {
  return validSipUri(workspaceSip) ?? cfg.aiSipUri;
}

/** The number shown when a call is forwarded: the business number that was called. */
export function forwardCallerId(calledNumber: string | null | undefined, fallback: string | null) {
  return calledNumber && /^\+[1-9]\d{7,14}$/.test(calledNumber) ? calledNumber : fallback;
}
