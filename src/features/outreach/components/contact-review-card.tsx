"use client";

import { Check, Copy, Loader2, Mail, MessageSquare, Star } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { useWorkspace } from "@/components/shell/workspace-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";

import {
  REVIEW_CHANNEL_LABEL,
  reviewDraft,
  reviewLimit,
  reviewMailto,
  reviewSmsLink,
  reviewSubject,
  type ReviewChannel,
} from "../review";
import type { MergeVars } from "../sequences";
import { logReviewRequest } from "../server/review-actions";

export type ReviewGate = {
  /** Where to send it, when every check passes. */
  to: string | null;
  /** Why not, when a check fails. */
  reason: string | null;
};

export function ContactReviewCard({
  contactId,
  dnc,
  reviewUrl,
  gates,
  vars,
  settingsHref,
}: {
  contactId: string;
  dnc: boolean;
  reviewUrl: string | null;
  gates: Record<ReviewChannel, ReviewGate>;
  vars: MergeVars;
  settingsHref: string;
}) {
  const ws = useWorkspace();
  const router = useRouter();
  const [channel, setChannel] = useState<ReviewChannel>(
    gates.email.to || !gates.text.to ? "email" : "text",
  );
  const draft = (c: ReviewChannel) =>
    reviewUrl ? reviewDraft(ws.businessType, c, vars, reviewUrl) : "";
  const [text, setText] = useState(() => draft(channel));
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();

  if (!ws.canWrite) return null;

  const gate = gates[channel];
  const limit = reviewLimit(channel);
  const over = Math.max(0, text.length - limit);
  const blocked = !gate.to;
  const disabled = blocked || !text.trim() || over > 0;
  const subject = reviewSubject(ws.businessType);

  return (
    <Card id="review" className="scroll-mt-20" data-testid="contact-review">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Star className="size-4" aria-hidden /> Ask for a Google review
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 pt-1 text-sm">
        {dnc ? (
          <p className="text-muted-foreground">Marked do-not-contact: no review requests.</p>
        ) : !reviewUrl ? (
          <p className="text-muted-foreground" data-testid="review-no-link">
            Add your Google review link in{" "}
            <Link href={settingsHref} className="font-semibold text-foreground underline">
              Settings → Outreach
            </Link>{" "}
            (an owner or admin can) to get a ready-to-send message here.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Send the request by">
              {(["email", "text"] as const).map((c) => (
                <Button
                  key={c}
                  type="button"
                  size="sm"
                  variant={channel === c ? "default" : "outline"}
                  aria-pressed={channel === c}
                  onClick={() => {
                    setChannel(c);
                    setText(draft(c));
                    setCopied(false);
                  }}
                  data-testid={`review-channel-${c}`}
                >
                  {REVIEW_CHANNEL_LABEL[c]}
                </Button>
              ))}
            </div>
            {blocked ? (
              <p
                className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900"
                data-testid="review-blocked"
              >
                {channel === "email" ? "Can't email them" : "Can't text them"}:{" "}
                {gate.reason ?? "no address"}.
              </p>
            ) : (
              <p className="text-muted-foreground">
                To {gate.to}
                {channel === "email" ? ` · Subject: ${subject}` : ""}
              </p>
            )}
            <label htmlFor="review-text" className="sr-only">
              Review request message
            </label>
            <Textarea
              id="review-text"
              rows={channel === "text" ? 4 : 8}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setCopied(false);
              }}
              aria-describedby="review-count"
              data-testid="review-text"
            />
            <p
              id="review-count"
              className={over ? "font-semibold text-destructive" : "text-muted-foreground"}
            >
              {text.length} / {limit.toLocaleString()} characters
              {over ? ` · ${over} too many` : ""}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={disabled}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(text);
                    setCopied(true);
                    toast.success("Copied");
                  } catch {
                    toast.error("Couldn't copy. Select the text and copy it yourself.");
                  }
                }}
                data-testid="review-copy"
              >
                {copied ? <Check aria-hidden /> : <Copy aria-hidden />} Copy
              </Button>
              {gate.to && !disabled ? (
                <Button asChild size="sm" variant="outline">
                  <a
                    href={
                      channel === "email"
                        ? reviewMailto(gate.to, subject, text)
                        : reviewSmsLink(gate.to, text)
                    }
                    data-testid="review-open"
                  >
                    {channel === "email" ? <Mail aria-hidden /> : <MessageSquare aria-hidden />}
                    {channel === "email" ? "Open in my email" : "Open in my texts"}
                  </a>
                </Button>
              ) : (
                <Button type="button" size="sm" variant="outline" disabled>
                  {channel === "email" ? <Mail aria-hidden /> : <MessageSquare aria-hidden />}
                  {channel === "email" ? "Open in my email" : "Open in my texts"}
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                disabled={pending || disabled}
                onClick={() =>
                  start(async () => {
                    const r = await logReviewRequest({
                      workspaceId: ws.id,
                      contactId,
                      channel,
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
                data-testid="review-log"
              >
                {pending && <Loader2 className="animate-spin" aria-hidden />} I asked: log it
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              The app never sends review requests. You send it from your own email or phone.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
