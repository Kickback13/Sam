"use client";

import { Check, Copy, ExternalLink, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { useWorkspace } from "@/components/shell/workspace-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";

import {
  LINKEDIN_KIND_LABEL,
  LINKEDIN_LIMIT,
  linkedInSearchUrl,
  linkedInStarter,
  overLimit,
  type LinkedInKind,
} from "../linkedin";
import { renderTemplate, type MergeVars } from "../sequences";
import { logLinkedInMessage } from "../server/linkedin-actions";
import type { OutreachTemplate } from "../templates";
import { TemplatePicker } from "./template-picker";

/**
 * Write a LinkedIn connection note or message for this person, copy it, find them on
 * LinkedIn (opens LinkedIn's own search), send it there, then log it on the timeline.
 */
export function ContactLinkedIn({
  contactId,
  vars,
  dnc,
  templates = [],
  templatesHref = "",
}: {
  contactId: string;
  vars: MergeVars;
  dnc: boolean;
  /** Saved LinkedIn templates (ADR-062). */
  templates?: OutreachTemplate[];
  templatesHref?: string;
}) {
  const ws = useWorkspace();
  const router = useRouter();
  const [kind, setKind] = useState<LinkedInKind>("connect");
  const draft = (k: LinkedInKind) => renderTemplate(linkedInStarter(ws.businessType, k), vars);
  const [text, setText] = useState(() => draft("connect"));
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const over = overLimit(text, kind);

  if (!ws.canWrite) return null;

  return (
    <Card data-testid="contact-linkedin">
      <CardHeader>
        <CardTitle>LinkedIn</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 pt-1 text-sm">
        {dnc ? (
          <p className="text-muted-foreground">Marked do-not-contact: no LinkedIn outreach.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Kind of LinkedIn note">
              {(["connect", "message"] as const).map((k) => (
                <Button
                  key={k}
                  type="button"
                  size="sm"
                  variant={kind === k ? "default" : "outline"}
                  aria-pressed={kind === k}
                  onClick={() => {
                    setKind(k);
                    setText(draft(k));
                    setCopied(false);
                  }}
                  data-testid={`linkedin-kind-${k}`}
                >
                  {LINKEDIN_KIND_LABEL[k]}
                </Button>
              ))}
            </div>
            <TemplatePicker
              id="linkedin-template"
              templates={templates}
              hasText={text.trim().length > 0 && text !== draft(kind)}
              manageHref={templatesHref}
              onPick={(t) => {
                setText(renderTemplate(t.body, vars));
                setCopied(false);
              }}
            />
            <label htmlFor="linkedin-text" className="sr-only">
              {LINKEDIN_KIND_LABEL[kind]}
            </label>
            <Textarea
              id="linkedin-text"
              rows={kind === "connect" ? 4 : 9}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setCopied(false);
              }}
              aria-describedby="linkedin-count"
              data-testid="linkedin-text"
            />
            <p
              id="linkedin-count"
              className={over ? "font-semibold text-destructive" : "text-muted-foreground"}
              data-testid="linkedin-count"
            >
              {text.length} / {LINKEDIN_LIMIT[kind].toLocaleString()} characters
              {over ? ` · ${over} too many for LinkedIn` : ""}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!text.trim() || over > 0}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(text);
                    setCopied(true);
                    toast.success("Copied. Paste it on LinkedIn.");
                  } catch {
                    toast.error("Couldn't copy. Select the text and copy it yourself.");
                  }
                }}
                data-testid="linkedin-copy"
              >
                {copied ? <Check aria-hidden /> : <Copy aria-hidden />} Copy
              </Button>
              <Button asChild size="sm" variant="outline">
                <a
                  href={linkedInSearchUrl(vars)}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="linkedin-find"
                >
                  <ExternalLink aria-hidden /> Find on LinkedIn
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={pending || !text.trim() || over > 0}
                onClick={() =>
                  start(async () => {
                    const r = await logLinkedInMessage({
                      workspaceId: ws.id,
                      contactId,
                      kind,
                      body: text,
                    });
                    if (!r.ok) {
                      toast.error(r.error);
                      return;
                    }
                    toast.success("Logged on the timeline");
                    router.refresh();
                  })
                }
                data-testid="linkedin-log"
              >
                {pending && <Loader2 className="animate-spin" aria-hidden />} I sent it: log it
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              The app never signs in to LinkedIn or sends anything there.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
