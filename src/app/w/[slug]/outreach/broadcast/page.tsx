import type { Metadata } from "next";

import { PageHeader } from "@/components/common/page-header";
import { textBroadcastEnabled } from "@/features/outreach/broadcast";
import { BroadcastComposer } from "@/features/outreach/components/broadcast-composer";
import { OutreachTabs } from "@/features/outreach/components/outreach-chrome";
import { getSmsState, smsOffReason } from "@/features/outreach/server/sms-queries";
import { getWorkspaceContext } from "@/server/workspace";

export const metadata: Metadata = { title: "Text broadcast" };

export default async function BroadcastPage({ params }: PageProps<"/w/[slug]/outreach/broadcast">) {
  const { slug } = await params;
  const { workspace, canWrite } = await getWorkspaceContext(slug);
  const on = textBroadcastEnabled();
  const sms = await getSmsState(workspace.id);
  const off = !on
    ? "Not switched on. Text broadcasts stay off until Keanu and Sam approve them and H4A_TEXT_BROADCAST=on is set."
    : smsOffReason(sms);
  return (
    <>
      <PageHeader
        title="Outreach"
        description="Text broadcast: one text to a group, sent only to people with written texting consent who haven't texted STOP or been marked do-not-contact, and only during texting hours. Every text is checked again by the database and counts toward the daily limit (300 per workspace)."
      />
      <OutreachTabs slug={slug} active="broadcast" />
      {off ? (
        <p className="rounded-xl border bg-card p-4 text-sm" data-testid="broadcast-off">
          <strong>Off.</strong> {off}
        </p>
      ) : !canWrite ? (
        <p className="rounded-xl border bg-card p-4 text-sm">Viewers can&apos;t send broadcasts.</p>
      ) : (
        <BroadcastComposer />
      )}
    </>
  );
}
