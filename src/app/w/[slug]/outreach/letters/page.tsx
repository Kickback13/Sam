import type { Metadata } from "next";

import { PageHeader } from "@/components/common/page-header";
import { LettersComposer } from "@/features/outreach/components/letters-composer";
import { OutreachTabs } from "@/features/outreach/components/outreach-chrome";
import { getOutreachSettings, loadLetterContacts } from "@/features/outreach/server/queries";
import { getWorkspaceContext } from "@/server/workspace";

export const metadata: Metadata = { title: "Letters" };

export default async function LettersPage({ params }: PageProps<"/w/[slug]/outreach/letters">) {
  const { slug } = await params;
  const { workspace } = await getWorkspaceContext(slug);
  const [contacts, settings] = await Promise.all([
    loadLetterContacts(workspace.id),
    getOutreachSettings(workspace.id),
  ]);
  return (
    <>
      <PageHeader
        title="Outreach"
        description="Printed letters (mail merge): write one letter, choose who gets it, and print a personalised copy for each person, plus address labels. Contacts marked do-not-contact or without a mailing address are skipped. The app doesn't mail anything."
      />
      <OutreachTabs slug={slug} active="letters" />
      <LettersComposer
        contacts={contacts}
        senderName={settings.senderName}
        returnAddress={settings.mailingAddress}
        settingsHref={`/w/${slug}/settings/outreach`}
      />
    </>
  );
}
