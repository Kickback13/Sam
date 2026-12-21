import type { Metadata } from "next";

import { PageHeader } from "@/components/common/page-header";
import { aiImproveAdapter } from "@/features/outreach/ai-improve";
import { OutreachTabs } from "@/features/outreach/components/outreach-chrome";
import { TemplatesManager } from "@/features/outreach/components/templates-manager";
import { loadTemplates } from "@/features/outreach/server/queries";
import { getWorkspaceContext } from "@/server/workspace";

export const metadata: Metadata = { title: "Templates" };

export default async function TemplatesPage({ params }: PageProps<"/w/[slug]/outreach/templates">) {
  const { slug } = await params;
  const { workspace, canWrite } = await getWorkspaceContext(slug);
  const templates = await loadTemplates(workspace.id);
  return (
    <>
      <PageHeader
        title="Outreach"
        description="Templates: wording you reuse for emails, texts, letters and LinkedIn. Pick one when you write; merge fields fill in for each person. Archived templates are kept but hidden from pickers."
      />
      <OutreachTabs slug={slug} active="templates" />
      <TemplatesManager
        templates={templates}
        canWrite={canWrite}
        aiConnected={aiImproveAdapter().connected}
      />
    </>
  );
}
