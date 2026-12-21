"use client";

import { Check, Copy, ExternalLink, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

import { TIMELINES, type SubmissionStatus, type WebFormKind } from "../forms";
import { saveWebFormSettings, setSubmissionStatus } from "../server/actions";
import type { WebFormSettings, WebFormSubmission } from "../server/queries";

export function WebFormSettingsForm({
  workspaceId,
  kind,
  settings,
  canEdit,
}: {
  workspaceId: string;
  kind: WebFormKind;
  settings: WebFormSettings;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(settings.enabled);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <form
      data-testid="web-form-settings"
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setError(null);
        start(async () => {
          const r = await saveWebFormSettings({
            workspaceId,
            enabled,
            intro: String(f.get("intro") ?? ""),
            positions:
              kind === "job_application"
                ? String(f.get("positions") ?? "")
                : settings.positions.join("\n"),
          });
          if (!r.ok) {
            setError(r.error);
            return;
          }
          toast.success(enabled ? "Form saved and switched on" : "Form saved (off)");
          router.refresh();
        });
      }}
    >
      <div className="flex items-start gap-3">
        <Checkbox
          id="wf-enabled"
          checked={enabled}
          onCheckedChange={(on) => setEnabled(on === true)}
          disabled={!canEdit}
          className="mt-0.5"
          data-testid="web-form-enabled"
        />
        <Label htmlFor="wf-enabled" className="leading-snug font-normal">
          <span className="font-medium">Form is on</span>
          <span className="block text-sm text-muted-foreground">
            While it&apos;s off, the public link shows &quot;page not found&quot;.
          </span>
        </Label>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="wf-intro">
          Intro text <span className="font-normal text-muted-foreground">(optional)</span>
        </Label>
        <Textarea
          id="wf-intro"
          name="intro"
          rows={3}
          maxLength={1000}
          defaultValue={settings.intro ?? ""}
          disabled={!canEdit}
          placeholder={
            kind === "seller"
              ? "Tell us about your property and we'll call you to talk through your options."
              : "Tell us a little about yourself and the work you do."
          }
        />
      </div>
      {kind === "job_application" && (
        <div className="space-y-1.5">
          <Label htmlFor="wf-positions">Positions (one per line)</Label>
          <Textarea
            id="wf-positions"
            name="positions"
            rows={6}
            defaultValue={settings.positions.join("\n")}
            disabled={!canEdit}
          />
        </div>
      )}
      {error && (
        <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
      {canEdit ? (
        <Button type="submit" disabled={pending} data-testid="web-form-save">
          {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
          Save
        </Button>
      ) : (
        <p className="rounded-md bg-muted px-3 py-2 text-sm">
          Only owners and admins can change the form.
        </p>
      )}
    </form>
  );
}

export function CopyBox({
  label,
  value,
  testId,
}: {
  label: string;
  value: string;
  testId: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium">{label}</p>
      <div className="flex items-start gap-2">
        <code
          className="min-w-0 flex-1 rounded-md border bg-muted px-3 py-2 text-xs break-all"
          data-testid={testId}
        >
          {value}
        </code>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={`Copy ${label.toLowerCase()}`}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            } catch {
              toast.error("Couldn't copy. Select the text and copy it instead.");
            }
          }}
        >
          {copied ? (
            <Check className="size-4" aria-hidden />
          ) : (
            <Copy className="size-4" aria-hidden />
          )}
        </Button>
      </div>
    </div>
  );
}

const STATUS_LABEL: Record<SubmissionStatus, string> = {
  new: "New",
  reviewed: "Reviewed",
  archived: "Archived",
};
const timelineLabel = (v: string | null) => TIMELINES.find((t) => t.value === v)?.label ?? null;

export function SubmissionList({
  workspaceId,
  slug,
  submissions,
  canWrite,
}: {
  workspaceId: string;
  slug: string;
  submissions: WebFormSubmission[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  if (!submissions.length)
    return (
      <p className="rounded-md bg-muted px-3 py-3 text-sm" data-testid="web-form-empty">
        Nothing here yet.
      </p>
    );
  const move = (id: string, status: SubmissionStatus) =>
    start(async () => {
      const r = await setSubmissionStatus({ workspaceId, submissionId: id, status });
      if (!r.ok) toast.error(r.error);
      router.refresh();
    });
  return (
    <ul className="space-y-3" data-testid="web-form-submissions">
      {submissions.map((s) => {
        const details = [
          s.propertyAddress,
          s.units ? `${s.units} units` : null,
          timelineLabel(s.timeline),
          s.position,
          s.experienceYears !== null ? `${s.experienceYears} yrs experience` : null,
        ].filter(Boolean);
        return (
          <li
            key={s.id}
            className="rounded-lg border bg-card p-3 sm:p-4"
            data-testid="web-form-submission"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold">{s.name}</p>
                <p className="text-sm text-muted-foreground">
                  <time dateTime={s.createdAt}>{new Date(s.createdAt).toLocaleString()}</time>
                </p>
              </div>
              <Badge variant={s.status === "new" ? "default" : "secondary"}>
                {STATUS_LABEL[s.status]}
              </Badge>
            </div>
            <p className="mt-2 text-sm">
              <a href={`tel:${s.phone.replace(/[^\d+]/g, "")}`} className="font-medium underline">
                {s.phone}
              </a>
              {s.email && (
                <>
                  {" · "}
                  <a href={`mailto:${s.email}`} className="font-medium underline">
                    {s.email}
                  </a>
                </>
              )}
              {" · "}
              {s.smsConsent ? "OK to text" : "No texting consent"}
            </p>
            {details.length > 0 && <p className="mt-1 text-sm">{details.join(" · ")}</p>}
            {s.message && (
              <p className="mt-2 rounded-md bg-muted px-3 py-2 text-sm whitespace-pre-line">
                {s.message}
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {s.contactId && (
                <Button asChild variant="outline" size="sm">
                  <a href={`/w/${slug}/people/${s.contactId}`}>
                    Open contact <ExternalLink className="size-3.5" aria-hidden />
                  </a>
                </Button>
              )}
              {canWrite && s.status === "new" && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => move(s.id, "reviewed")}
                  data-testid="web-form-mark-reviewed"
                >
                  Mark reviewed
                </Button>
              )}
              {canWrite && s.status !== "archived" && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => move(s.id, "archived")}
                >
                  Archive
                </Button>
              )}
              {canWrite && s.status === "archived" && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => move(s.id, "new")}
                >
                  Move back to new
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
