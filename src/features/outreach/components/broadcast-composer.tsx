"use client";

import { Send, Users } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Field } from "@/components/common/field";
import { useWorkspace } from "@/components/shell/workspace-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CONTACT_ROLES, type ContactRole } from "@/lib/constants";

import { BROADCAST_BODY_MAX, BROADCAST_MAX, withStopFooter } from "../broadcast";
import {
  previewTextBroadcast,
  sendTextBroadcast,
  type BroadcastPreview,
  type BroadcastResult,
} from "../server/broadcast-actions";
import { smsSegments } from "../sms-segments";

/** Write one text, check who can get it (written consent, STOP, DNC, hours), then send. */
export function BroadcastComposer() {
  const ws = useWorkspace();
  const [body, setBody] = useState("");
  const [tags, setTags] = useState("");
  const [roles, setRoles] = useState<ContactRole[]>([]);
  const [network, setNetwork] = useState(false);
  const [preview, setPreview] = useState<BroadcastPreview | null>(null);
  const [result, setResult] = useState<BroadcastResult | null>(null);
  const [checking, startCheck] = useTransition();
  const [sending, startSend] = useTransition();

  const audience = {
    tags: [
      ...new Set(
        tags
          .split(",")
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean),
      ),
    ],
    roles,
    network,
  };
  const final = body.trim() ? withStopFooter(body) : "";
  const segs = final ? smsSegments(final) : 0;
  const tooLong = final.length > BROADCAST_BODY_MAX;
  const changed = () => {
    setPreview(null);
    setResult(null);
  };

  const check = () =>
    startCheck(async () => {
      const r = await previewTextBroadcast({ workspaceId: ws.id, audience });
      if (!r.ok) toast.error(r.error);
      else setPreview(r.data);
    });

  const send = () => {
    if (!preview || preview.willSend === 0) return;
    if (!window.confirm(`Send this text to ${preview.willSend} people now?`)) return;
    startSend(async () => {
      const r = await sendTextBroadcast({
        workspaceId: ws.id,
        audience,
        body,
        expectedCount: preview.willSend,
      });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      setResult(r.data);
      setPreview(null);
      toast.success(`Sent ${r.data.sent} text${r.data.sent === 1 ? "" : "s"}`);
    });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <form className="space-y-3" onSubmit={(e) => e.preventDefault()} data-testid="broadcast-form">
        <Field
          id="broadcast-body"
          label="Message"
          help="The same words go to everyone. {my_name} fills in your name. “Reply STOP to opt out.” is added unless you mention STOP."
        >
          <Textarea
            id="broadcast-body"
            rows={6}
            value={body}
            onChange={(e) => {
              setBody(e.target.value);
              setResult(null);
            }}
            maxLength={BROADCAST_BODY_MAX}
            data-testid="broadcast-body"
          />
        </Field>
        {segs && (
          <p
            className={
              tooLong ? "text-sm font-semibold text-destructive" : "text-sm text-muted-foreground"
            }
          >
            {final.length} characters with the opt-out line · {segs} text segment
            {segs === 1 ? "" : "s"} per person
          </p>
        )}
        <fieldset className="space-y-3 rounded-md border p-3">
          <legend className="px-1 text-sm font-bold">Who gets it</legend>
          <p className="text-xs text-muted-foreground">
            Leave both empty for every contact. Only people with <strong>written</strong> texting
            consent can get a broadcast.
          </p>
          {(ws.businessType === "real_estate" || ws.businessType === "construction") && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-black"
                checked={network}
                onChange={(e) => {
                  setNetwork(e.target.checked);
                  changed();
                }}
              />
              {ws.businessType === "construction"
                ? `Only ${ws.name} Community members`
                : "Only Housing4All Network members"}
            </label>
          )}
          <Field id="broadcast-tags" label="Tags" help="Separate with commas.">
            <Input
              id="broadcast-tags"
              value={tags}
              onChange={(e) => {
                setTags(e.target.value);
                changed();
              }}
              data-testid="broadcast-tags"
            />
          </Field>
          <div>
            <p className="mb-2 text-sm font-medium" id="broadcast-roles-label">
              Roles
            </p>
            <div
              className="flex flex-wrap gap-2"
              role="group"
              aria-labelledby="broadcast-roles-label"
            >
              {CONTACT_ROLES.map((r) => {
                const on = roles.includes(r.value);
                return (
                  <label
                    key={r.value}
                    className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm has-[:checked]:border-brand-ink has-[:checked]:bg-muted"
                  >
                    <input
                      type="checkbox"
                      className="size-4 accent-black"
                      checked={on}
                      onChange={() => {
                        setRoles((s) => (on ? s.filter((x) => x !== r.value) : [...s, r.value]));
                        changed();
                      }}
                    />
                    {r.label}
                  </label>
                );
              })}
            </div>
          </div>
        </fieldset>
        <Button
          type="button"
          variant="outline"
          disabled={checking}
          onClick={check}
          data-testid="broadcast-check"
        >
          <Users aria-hidden /> {checking ? "Checking…" : "Check who gets it"}
        </Button>
      </form>

      <section aria-labelledby="broadcast-review-h" className="space-y-3">
        <h2 id="broadcast-review-h" className="text-lg font-bold">
          Review and send
        </h2>
        {result && (
          <div className="rounded-xl border bg-card p-3 text-sm" data-testid="broadcast-result">
            <p>
              <strong>{result.sent}</strong> sent · {result.failed} failed
            </p>
            {result.stoppedAt && (
              <p className="mt-1 text-destructive">Stopped: {result.stoppedAt}</p>
            )}
          </div>
        )}
        {preview ? (
          <div
            className="space-y-2 rounded-xl border bg-card p-3 text-sm"
            data-testid="broadcast-preview"
          >
            <p>
              <strong>{preview.willSend}</strong> will get it · {preview.matched} matched ·{" "}
              {preview.matched - preview.ready - preview.duplicates} skipped
              {preview.duplicates > 0 ? ` · ${preview.duplicates} share a number` : ""}
            </p>
            {preview.ready > BROADCAST_MAX && (
              <p className="text-muted-foreground">
                Only the first {BROADCAST_MAX} are sent at once. Narrow the audience for the rest.
              </p>
            )}
            {preview.reasons.length > 0 && (
              <ul className="list-disc pl-5" data-testid="broadcast-reasons">
                {preview.reasons.map((r) => (
                  <li key={r.label}>
                    {r.label}: {r.count}
                  </li>
                ))}
              </ul>
            )}
            {preview.skipped.length > 0 && (
              <details>
                <summary className="cursor-pointer font-semibold">Who is skipped and why</summary>
                <ul className="mt-1 max-h-48 space-y-0.5 overflow-y-auto">
                  {preview.skipped.map((s) => (
                    <li key={s.id}>
                      <a href={`/w/${ws.slug}/people/${s.id}`} className="underline">
                        {s.name}
                      </a>
                      : {s.reasons.join("; ")}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <Button
              type="button"
              disabled={sending || preview.willSend === 0 || !body.trim() || tooLong}
              onClick={send}
              data-testid="broadcast-send"
            >
              <Send aria-hidden /> {sending ? "Sending…" : `Send to ${preview.willSend}`}
            </Button>
          </div>
        ) : (
          <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
            Check the audience to see who can get this text before anything is sent.
          </p>
        )}
        {final && (
          <div className="rounded-xl border p-3 text-sm">
            <p className="mb-1 font-semibold">What people receive</p>
            <p className="whitespace-pre-line" data-testid="broadcast-final">
              {final}
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
