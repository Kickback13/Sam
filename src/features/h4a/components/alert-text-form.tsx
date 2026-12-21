"use client";

import { Loader2, MessageSquare, Save } from "lucide-react";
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

import { saveAlertTextPrefs } from "../server/actions/alert-texts";
import type { AlertTextPrefs } from "../server/queries";

const LAST: Record<string, string> = {
  sent: "Last text sent",
  skipped: "Last text held back",
  failed: "Last text failed",
};

/**
 * Per-person opt-in for deal alert texts (H3). Everyone chooses for themselves;
 * the "Not connected" line explains why nothing is sent yet.
 */
export function AlertTextForm({
  initial,
  offReason,
}: {
  initial: AlertTextPrefs;
  /** Why sending is off here, or null when texts can go out. */
  offReason: string | null;
}) {
  const ws = useWorkspace();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [enabled, setEnabled] = useState(initial.enabled);
  const [phone, setPhone] = useState(initial.phone ? formatPhone(initial.phone) : "");
  const [quiet, setQuiet] = useState(initial.quietHours);
  const [consent, setConsent] = useState(initial.enabled);
  const [errors, setErrors] = useState<FieldErrors>({});

  return (
    <section
      className="flex flex-col gap-2 rounded-xl border bg-card px-3 py-2.5 text-sm"
      aria-labelledby="alert-text-h"
      data-testid="alert-text-prefs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="alert-text-h" className="flex items-center gap-2 font-semibold">
          <MessageSquare className="size-4 text-muted-foreground" aria-hidden />
          Text me new matches
        </h2>
        <Badge variant={initial.enabled ? "success" : "secondary"}>
          {initial.enabled ? "On for you" : "Off"}
        </Badge>
      </div>
      {offReason && (
        <p className="text-muted-foreground" data-testid="alert-text-off">
          <Badge variant="secondary">Not connected</Badge> {offReason} Your choice is saved and
          texts start once it&apos;s connected.
        </p>
      )}
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await saveAlertTextPrefs({
              workspaceId: ws.id,
              values: { enabled, phone, quiet_hours: quiet, consent },
            });
            if (!r.ok) {
              setErrors(r.fieldErrors ?? {});
              toast.error(r.error);
              return;
            }
            setErrors({});
            toast.success(enabled ? "Alert texts on" : "Alert texts off");
            router.refresh();
          });
        }}
      >
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            className="mt-1 size-4"
            checked={enabled}
            disabled={pending}
            onChange={(e) => setEnabled(e.target.checked)}
            data-testid="alert-text-enabled"
          />
          <span>Text me when a listing scores above the alert line (one text per batch)</span>
        </label>
        <Field
          id="alert-text-phone"
          label="My mobile number"
          help="Only you can see or change this."
          error={errors.phone?.[0]}
        >
          <Input
            id="alert-text-phone"
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            disabled={pending}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="(619) 555-0100"
            data-testid="alert-text-phone"
          />
        </Field>
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            className="mt-1 size-4"
            checked={quiet}
            disabled={pending}
            onChange={(e) => setQuiet(e.target.checked)}
            data-testid="alert-text-quiet"
          />
          <span>Quiet hours: no texts 9 PM–8 AM Pacific (the alert still shows here)</span>
        </label>
        {enabled && (
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1 size-4"
              checked={consent}
              disabled={pending}
              onChange={(e) => setConsent(e.target.checked)}
              data-testid="alert-text-consent"
              aria-invalid={errors.consent ? true : undefined}
              aria-describedby={errors.consent ? "alert-text-consent-err" : undefined}
            />
            <span>
              I agree to get automated deal alert texts at this number. Up to 20 a day; message and
              data rates may apply. Reply STOP to stop.
              {errors.consent && (
                <span id="alert-text-consent-err" className="block text-destructive">
                  {errors.consent[0]}
                </span>
              )}
            </span>
          </label>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="sm" disabled={pending} data-testid="alert-text-save">
            {pending ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <Save className="size-4" aria-hidden />
            )}
            Save
          </Button>
          {initial.last && (
            <span className="text-muted-foreground" data-testid="alert-text-last">
              {LAST[initial.last.status] ?? "Last text"}:{" "}
              {new Date(initial.last.createdAt).toLocaleString()}
              {initial.last.detail ? ` · ${initial.last.detail}` : ""}
            </span>
          )}
        </div>
      </form>
    </section>
  );
}
