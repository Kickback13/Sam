import type { Metadata } from "next";
import Link from "next/link";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  CopyBox,
  SubmissionList,
  WebFormSettingsForm,
} from "@/features/web-forms/components/web-form-admin";
import { embedSnippet, WEB_FORM_LABEL, webFormPath } from "@/features/web-forms/forms";
import { loadSubmissions, loadWebFormSettings } from "@/features/web-forms/server/queries";
import { requestOrigin } from "@/server/origin";
import { getWorkspaceContext } from "@/server/workspace";

export const metadata: Metadata = { title: "Web form" };

export default async function WebFormPage({
  params,
  searchParams,
}: PageProps<"/w/[slug]/settings/web-form">) {
  const { slug } = await params;
  const { view: rawView } = await searchParams;
  const view = rawView === "archived" ? "archived" : "open";
  const { workspace, isAdmin, canWrite } = await getWorkspaceContext(slug);
  const kind = workspace.businessType === "construction" ? "job_application" : "seller";
  const [settings, submissions, origin] = await Promise.all([
    loadWebFormSettings(workspace.id),
    loadSubmissions(workspace.id, view),
    requestOrigin(),
  ]);
  const link = `${origin}${webFormPath(slug)}`;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>{WEB_FORM_LABEL[kind]}</CardTitle>
          <CardDescription>
            {kind === "seller"
              ? "Replaces the GoHighLevel seller form. Each submission becomes a contact (tagged web-seller-form) with a callback task. Nothing is sent to the person automatically."
              : "Replaces the GoHighLevel job application. Each application becomes a review task. Applicants are not added to your contacts, and nothing is sent to them automatically."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <WebFormSettingsForm
            workspaceId={workspace.id}
            kind={kind}
            settings={settings}
            canEdit={isAdmin}
          />
          {settings.enabled && (
            <div className="space-y-3 border-t pt-4" data-testid="web-form-share">
              <CopyBox label="Public link" value={link} testId="web-form-link" />
              <CopyBox
                label="Embed code for your website"
                value={embedSnippet(origin, slug, kind)}
                testId="web-form-embed"
              />
              {kind === "seller" && (
                <p className="text-sm text-muted-foreground">
                  The texting opt-in box appears only when the privacy policy and text message terms
                  links are filled in on the booking page settings.
                </p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{kind === "seller" ? "Seller leads" : "Applications"}</CardTitle>
          <nav aria-label="Filter" className="flex gap-3 text-sm">
            <Link
              href={`/w/${slug}/settings/web-form`}
              aria-current={view === "open" ? "page" : undefined}
              className={view === "open" ? "font-semibold underline" : "text-muted-foreground"}
            >
              Open
            </Link>
            <Link
              href={`/w/${slug}/settings/web-form?view=archived`}
              aria-current={view === "archived" ? "page" : undefined}
              className={view === "archived" ? "font-semibold underline" : "text-muted-foreground"}
            >
              Archived
            </Link>
          </nav>
        </CardHeader>
        <CardContent>
          <SubmissionList
            workspaceId={workspace.id}
            slug={slug}
            submissions={submissions}
            canWrite={canWrite}
          />
        </CardContent>
      </Card>
    </div>
  );
}
