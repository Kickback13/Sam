import type { Metadata } from "next";

import { PageHeader } from "@/components/common/page-header";
import { LettersComposer } from "@/features/outreach/components/letters-composer";
import { OutreachTabs } from "@/features/outreach/components/outreach-chrome";
import {
  getOutreachSettings,
  loadLetterContacts,
  loadTemplates,
} from "@/features/outreach/server/queries";
import { mailVendorConfig } from "@/features/outreach/mail-vendor";
import { templatesFor } from "@/features/outreach/templates";
import { getWorkspaceContext } from "@/server/workspace";

export const metadata: Metadata = { title: "Letters" };

export default async function LettersPage({ params }: PageProps<"/w/[slug]/outreach/letters">) {
  const { slug } = await params;
  const { workspace, isAdmin } = await getWorkspaceContext(slug);
  const [contacts, settings, templates] = await Promise.all([
    loadLetterContacts(workspace.id),
    getOutreachSettings(workspace.id),
    loadTemplates(workspace.id),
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
        templates={templatesFor(templates, "letter")}
        templatesHref={`/w/${slug}/outreach/templates`}
        mailVendor={mailVendorConfig().mode}
        isAdmin={isAdmin}
      />
    </>
  );
}
