import "server-only";

import { inboundConfig } from "@/features/h4a/server/config";
import { outreachEmailConfig } from "@/features/outreach/email-provider";
import { smsProviderConfig } from "@/features/outreach/sms-provider";
import { receptionistConfig } from "@/features/receptionist/config";
import type { IntegrationProvider } from "@/lib/integrations";

export type IntegrationStatus = "not_connected" | "connected" | "error";

export type SavedIntegration = { status: IntegrationStatus } | undefined;

export type LiveStatus = {
  status: IntegrationStatus;
  /** One plain line on what is (and isn't) switched on, shown under the card's purpose. */
  detail: string | null;
};

/**
 * The status an Integrations card shows. Some services connect with a key saved in the
 * hosting settings (env), not through a form that writes the `integrations` row, so the
 * saved row alone said "Not connected" while they worked. A saved error or connection
 * always wins; otherwise the env decides. Keys themselves are never read out, only
 * whether they are present and well-formed.
 */
export function liveIntegrationStatus(
  provider: IntegrationProvider,
  saved: SavedIntegration,
  ctx: { smsEnabled: boolean },
  env: Record<string, string | undefined> = process.env,
): LiveStatus {
  if (saved?.status === "error") return { status: "error", detail: null };
  switch (provider) {
    case "twilio": {
      if (!smsProviderConfig(env).connected)
        return { status: saved?.status ?? "not_connected", detail: null };
      return {
        status: "connected",
        detail: ctx.smsEnabled
          ? "Account connected. Texting is on for this workspace."
          : "Account connected. Texting is off for this workspace (turn it on in Texting setup).",
      };
    }
    case "resend": {
      const inbound = inboundConfig(env).connected;
      const sending = outreachEmailConfig(env).enabled;
      if (!inbound && !sending) return { status: saved?.status ?? "not_connected", detail: null };
      return {
        status: "connected",
        detail: [
          inbound ? "Receiving forwarded alert emails." : "Not receiving forwarded emails yet.",
          sending ? "Newsletter sending is on." : "Newsletter sending is off.",
        ].join(" "),
      };
    }
    case "elevenlabs": {
      if (!receptionistConfig(env).elevenlabs.connected)
        return { status: saved?.status ?? "not_connected", detail: null };
      return {
        status: "connected",
        detail: "Call summaries from the AI receptionist are received.",
      };
    }
    default:
      return { status: saved?.status ?? "not_connected", detail: null };
  }
}
