import { PlugZap } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { InboundEmailCard } from "@/features/h4a/components/inbound-email-card";
import { INTEGRATIONS, plannedOwner } from "@/lib/integrations";
import { createClient } from "@/lib/supabase/server";
import { liveIntegrationStatus } from "@/server/integration-status";
import { getWorkspaceContext } from "@/server/workspace";

export const metadata: Metadata = { title: "Integrations" };

const STATUS = {
  not_connected: { label: "Not connected", variant: "secondary" },
  connected: { label: "Connected", variant: "success" },
  error: { label: "Error", variant: "danger" },
} as const;

export default async function IntegrationsPage({
  params,
}: PageProps<"/w/[slug]/settings/integrations">) {
  const { slug } = await params;
  const { workspace, isAdmin } = await getWorkspaceContext(slug);
  const supabase = await createClient();
  const [{ data: rows }, { data: ws }, { data: sms }] = await Promise.all([
    supabase
      .from("integrations")
      .select("provider, status, account_email, connected_at, last_error")
      .eq("workspace_id", workspace.id),
    supabase.from("workspaces").select("owner_email").eq("id", workspace.id).single(),
    supabase.from("sms_settings").select("enabled").eq("workspace_id", workspace.id).maybeSingle(),
  ]);
  const byProvider = new Map((rows ?? []).map((r) => [r.provider, r]));

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Each card shows whether that service is really connected right now. Nothing is simulated.
        Keys live in the hosting settings or Supabase Vault, never in the database tables.
      </p>
      {workspace.businessType === "real_estate" && (
        <InboundEmailCard workspaceId={workspace.id} isAdmin={isAdmin} />
      )}
      <div className="grid gap-4 md:grid-cols-2" data-testid="integrations">
        {INTEGRATIONS.map((i) => {
          const row = byProvider.get(i.provider);
          // Keys in the hosting settings are Sam's real accounts: the Demo workspace never
          // shows them as its own connections.
          const live = workspace.isDemo
            ? { status: row?.status ?? "not_connected", detail: null }
            : liveIntegrationStatus(i.provider, row, { smsEnabled: Boolean(sms?.enabled) });
          const status = STATUS[live.status];
          return (
            <Card key={i.provider}>
              <CardContent className="space-y-3 py-4">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="flex items-center gap-2 font-sans text-base font-bold">
                    <PlugZap className="size-4 text-muted-foreground" aria-hidden />
                    {i.name}
                  </h2>
                  <Badge variant={status.variant}>{status.label}</Badge>
                </div>
                <p className="text-sm text-muted-foreground">{i.purpose}</p>
                {!workspace.isDemo && live.detail && (
                  <p
                    className="text-sm font-medium"
                    data-testid={`integration-detail-${i.provider}`}
                  >
                    {live.detail}
                  </p>
                )}
                <dl className="grid grid-cols-[110px_1fr] gap-y-1 text-sm">
                  <dt className="text-muted-foreground">Account owner</dt>
                  <dd>
                    {row?.account_email ??
                      (workspace.isDemo
                        ? plannedOwner(workspace.businessType, true)
                        : ws?.owner_email
                          ? `${ws.owner_email} (planned)`
                          : `${plannedOwner(workspace.businessType, false)} — email TBD`)}
                  </dd>
                  {live.status !== "connected" && (
                    <>
                      <dt className="text-muted-foreground">Connects in</dt>
                      <dd>Phase {i.phase}</dd>
                    </>
                  )}
                  {row?.last_error && (
                    <>
                      <dt className="text-muted-foreground">Last error</dt>
                      <dd className="text-brand-danger">{row.last_error}</dd>
                    </>
                  )}
                </dl>
                {i.provider === "gohighlevel" && isAdmin && (
                  <Link
                    href={`/w/${slug}/settings/integrations/gohighlevel`}
                    className="inline-block text-sm font-semibold underline"
                    data-testid="ghl-setup-link"
                  >
                    {row?.status === "connected"
                      ? "Import from GoHighLevel →"
                      : "Connect and import →"}
                  </Link>
                )}
                {i.provider === "twilio" && isAdmin && (
                  <Link
                    href={`/w/${slug}/settings/integrations/sms`}
                    className="mr-4 inline-block text-sm font-semibold underline"
                    data-testid="sms-setup-link"
                  >
                    Texting setup →
                  </Link>
                )}
                {i.provider === "data_api" &&
                  isAdmin &&
                  workspace.businessType === "real_estate" && (
                    <Link
                      href={`/w/${slug}/settings/integrations/property-data`}
                      className="inline-block text-sm font-semibold underline"
                      data-testid="data-api-setup-link"
                    >
                      {row?.status === "connected" ? "Manage RentCast →" : "Connect RentCast →"}
                    </Link>
                  )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
