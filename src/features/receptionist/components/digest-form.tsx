"use client";

import { Copy, KeyRound, Loader2, Save, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Field } from "@/components/common/field";
import { useWorkspace } from "@/components/shell/workspace-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatPhone } from "@/lib/normalize";
import type { FieldErrors } from "@/lib/validation/common";

import { createDigestKey, saveDigestSettings, sendDigestTest } from "../server/digest-actions";
import type { DigestSettings } from "../server/queries";

const STATUS: Record<NonNullable<DigestSettings["lastStatus"]>, string> = {
  sending: "Sending…",
  sent: "Sent",
  skipped: "Skipped (no missed calls)",
  failed: "Failed",
};

export function DigestForm({
  initial,
  emailReady,
  scheduleReady,
}: {
  initial: DigestSettings;
  /** Outbound email connected (Resend + sender address). */
  emailReady: boolean;
  /** Inngest connected (the 7:30 AM schedule can run). */
  scheduleReady: boolean;
}) {
  const ws = useWorkspace();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [enabled, setEnabled] = useState(initial.enabled);
  const [sendWhenEmpty, setSendWhenEmpty] = useState(initial.sendWhenEmpty);
  const [sms, setSms] = useState(initial.smsRecipients.map((p) => formatPhone(p)).join(", "));
  const [email, setEmail] = useState(initial.emailRecipients.join(", "));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [key, setKey] = useState<string | null>(null);
  const disabled = !ws.isAdmin || pending;

  return (
    <section
      className="space-y-3 rounded-xl border bg-card p-4"
      aria-labelledby="digest-h"
      data-testid="receptionist-digest"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="digest-h" className="font-sans text-base font-bold">
          Morning summary
        </h2>
        <Badge variant={enabled ? "success" : "secondary"}>{enabled ? "On" : "Off"}</Badge>
      </div>
      <p className="text-sm text-muted-foreground">
        Every morning around 7:30 AM Pacific, a text listing yesterday&apos;s calls nobody on staff
        picked up — who called, when, the AI&apos;s summary, a &ldquo;possibly urgent&rdquo; flag
        and whether a callback task was made.
      </p>
      {!scheduleReady && (
        <p className="rounded-md bg-muted px-3 py-2 text-sm">
          <Badge variant="secondary">Not connected</Badge> The daily schedule (Inngest) isn&apos;t
          connected here, so only &ldquo;Send a test now&rdquo; works.
        </p>
      )}

      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await saveDigestSettings({
              workspaceId: ws.id,
              values: {
                enabled,
                send_when_empty: sendWhenEmpty,
                sms_recipients: sms,
                email_recipients: email,
              },
            });
            if (!r.ok) {
              setErrors(r.fieldErrors ?? {});
              toast.error(r.error);
              return;
            }
            setErrors({});
            toast.success("Morning summary saved");
            router.refresh();
          });
        }}
      >
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1 size-4"
            checked={enabled}
            disabled={disabled}
            onChange={(e) => setEnabled(e.target.checked)}
            data-testid="digest-enabled"
          />
          <span>Send the morning summary</span>
        </label>
        <Field
          id="digest-sms"
          label="Text it to"
          help="Up to 5 US numbers, separated by commas."
          error={errors.sms_recipients?.[0]}
        >
          <Input
            id="digest-sms"
            inputMode="tel"
            value={sms}
            disabled={disabled}
            onChange={(e) => setSms(e.target.value)}
            placeholder="(619) 555-0100"
            data-testid="digest-sms"
          />
        </Field>
        <Field
          id="digest-email"
          label="Email it to"
          help={
            emailReady
              ? "Up to 5 addresses, separated by commas."
              : "Saved now; emails start once outbound email is connected."
          }
          error={errors.email_recipients?.[0]}
        >
          <Input
            id="digest-email"
            type="text"
            inputMode="email"
            value={email}
            disabled={disabled}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.com"
            data-testid="digest-email"
          />
        </Field>
        <fieldset className="space-y-1 text-sm">
          <legend className="font-semibold">On a day with no missed calls</legend>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="digest-empty"
              className="size-4"
              checked={!sendWhenEmpty}
              disabled={disabled}
              onChange={() => setSendWhenEmpty(false)}
              data-testid="digest-empty-skip"
            />
            Don&apos;t send anything
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="digest-empty"
              className="size-4"
              checked={sendWhenEmpty}
              disabled={disabled}
              onChange={() => setSendWhenEmpty(true)}
              data-testid="digest-empty-send"
            />
            Send &ldquo;no missed calls&rdquo;
          </label>
        </fieldset>
        {ws.isAdmin && (
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={pending} data-testid="digest-save">
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
              Save
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={
                pending || initial.smsRecipients.length + initial.emailRecipients.length === 0
              }
              data-testid="digest-test"
              onClick={() =>
                start(async () => {
                  const r = await sendDigestTest({ workspaceId: ws.id });
                  if (!r.ok) toast.error(r.error);
                  else
                    toast.success(
                      `Test sent (${r.data.calls} call${r.data.calls === 1 ? "" : "s"} from yesterday).`,
                    );
                })
              }
            >
              <Send aria-hidden /> Send a test now
            </Button>
          </div>
        )}
      </form>

      {initial.lastStatus && (
        <p className="text-sm" data-testid="digest-last">
          Last summary: <strong>{STATUS[initial.lastStatus]}</strong>
          {initial.lastDay ? ` for ${initial.lastDay}` : ""}
          {initial.lastCallCount !== null ? ` · ${initial.lastCallCount} call(s)` : ""}
          {initial.lastError ? ` · ${initial.lastError}` : ""}
        </p>
      )}

      {ws.isAdmin && (
        <div className="space-y-2 border-t pt-3">
          <p className="text-sm font-semibold">Schedule key</p>
          <p className="text-xs text-muted-foreground">
            The 7:30 AM job uses this key to read this business&apos;s calls (and nothing else). It
            goes in the Vercel setting RECEPTIONIST_DIGEST_KEYS, next to the other business&apos;s
            key, separated by a comma. Shown once; keep it private.
          </p>
          {key && (
            <div className="flex items-center gap-2 rounded-md bg-muted p-2 text-sm">
              <code className="min-w-0 flex-1 break-all" data-testid="digest-key">
                {key}
              </code>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  void navigator.clipboard?.writeText(key);
                  toast.success("Key copied");
                }}
              >
                <Copy aria-hidden /> Copy
              </Button>
            </div>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            data-testid="digest-create-key"
            onClick={() => {
              if (
                initial.hasKey &&
                !confirm("Replace the key? The morning summary stops until Vercel has the new one.")
              )
                return;
              start(async () => {
                const r = await createDigestKey({ workspaceId: ws.id });
                if (!r.ok) {
                  toast.error(r.error);
                  return;
                }
                setKey(r.data.key);
                router.refresh();
              });
            }}
          >
            <KeyRound aria-hidden /> {initial.hasKey ? "Make a new key" : "Create the key"}
          </Button>
        </div>
      )}
    </section>
  );
}
