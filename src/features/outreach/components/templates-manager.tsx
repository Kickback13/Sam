"use client";

import { Archive, ArchiveRestore, Pencil, Plus, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Field } from "@/components/common/field";
import { useWorkspace } from "@/components/shell/workspace-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

import { MERGE_FIELDS } from "../sequences";
import {
  saveTemplate,
  setTemplateArchived,
  suggestTemplateImprovement,
} from "../server/template-actions";
import {
  TEMPLATE_BODY_LIMIT,
  TEMPLATE_CHANNEL_LABEL,
  TEMPLATE_CHANNELS,
  type OutreachTemplate,
  type TemplateChannel,
} from "../templates";

type Draft = {
  id: string | null;
  name: string;
  channel: TemplateChannel;
  subject: string;
  body: string;
};

const NEW: Draft = { id: null, name: "", channel: "email", subject: "", body: "" };

/** Templates library: list by channel, add/edit, archive/restore, and AI improve when connected. */
export function TemplatesManager({
  templates,
  canWrite,
  aiConnected,
}: {
  templates: OutreachTemplate[];
  canWrite: boolean;
  aiConnected: boolean;
}) {
  const ws = useWorkspace();
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [pending, start] = useTransition();

  const active = templates.filter((t) => !t.archivedAt);
  const archived = templates.filter((t) => t.archivedAt);

  const archive = (t: OutreachTemplate, value: boolean) =>
    start(async () => {
      const r = await setTemplateArchived({ workspaceId: ws.id, id: t.id, archived: value });
      if (!r.ok) toast.error(r.error);
      else {
        toast.success(value ? "Template archived" : "Template restored");
        router.refresh();
      }
    });

  const row = (t: OutreachTemplate) => (
    <li
      key={t.id}
      className="flex flex-wrap items-start gap-2 rounded-lg border bg-card p-3"
      data-testid="template-row"
    >
      <div className="min-w-0 flex-1">
        <p className="font-semibold">
          {t.name} <Badge variant="secondary">{TEMPLATE_CHANNEL_LABEL[t.channel]}</Badge>
        </p>
        {t.subject && <p className="text-sm">Subject: {t.subject}</p>}
        <p className="line-clamp-2 text-sm whitespace-pre-line text-muted-foreground">{t.body}</p>
      </div>
      {canWrite && (
        <div className="flex gap-1">
          {!t.archivedAt && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setDraft({
                  id: t.id,
                  name: t.name,
                  channel: t.channel,
                  subject: t.subject ?? "",
                  body: t.body,
                })
              }
              aria-label={`Edit ${t.name}`}
            >
              <Pencil aria-hidden /> Edit
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() => archive(t, !t.archivedAt)}
            aria-label={`${t.archivedAt ? "Restore" : "Archive"} ${t.name}`}
          >
            {t.archivedAt ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
            {t.archivedAt ? "Restore" : "Archive"}
          </Button>
        </div>
      )}
    </li>
  );

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section aria-labelledby="templates-list-h" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="templates-list-h" className="text-lg font-bold">
            Saved templates
          </h2>
          {canWrite && (
            <Button type="button" onClick={() => setDraft(NEW)} data-testid="template-new">
              <Plus aria-hidden /> New template
            </Button>
          )}
        </div>
        {active.length === 0 ? (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            No templates yet. Save wording you use often for emails, texts, letters and LinkedIn,
            then pick it when you write.
          </p>
        ) : (
          TEMPLATE_CHANNELS.map((c) => {
            const list = active.filter((t) => t.channel === c);
            if (list.length === 0) return null;
            return (
              <div key={c} className="space-y-2">
                <h3 className="text-sm font-bold text-muted-foreground">
                  {TEMPLATE_CHANNEL_LABEL[c]}
                </h3>
                <ul className="space-y-2">{list.map(row)}</ul>
              </div>
            );
          })
        )}
        {archived.length > 0 && (
          <div>
            <Button
              type="button"
              variant="link"
              className="px-0"
              onClick={() => setShowArchived((v) => !v)}
            >
              {showArchived ? "Hide" : "Show"} archived ({archived.length})
            </Button>
            {showArchived && <ul className="mt-2 space-y-2">{archived.map(row)}</ul>}
          </div>
        )}
      </section>

      {draft && canWrite ? (
        <TemplateEditor
          key={draft.id ?? "new"}
          initial={draft}
          aiConnected={aiConnected}
          onDone={() => {
            setDraft(null);
            router.refresh();
          }}
          onCancel={() => setDraft(null)}
        />
      ) : (
        <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
          {canWrite
            ? "Choose “New template” or “Edit” to write one."
            : "You can use these templates; owners, admins and agents can change them."}
        </p>
      )}
    </div>
  );
}

function TemplateEditor({
  initial,
  aiConnected,
  onDone,
  onCancel,
}: {
  initial: Draft;
  aiConnected: boolean;
  onDone: () => void;
  onCancel: () => void;
}) {
  const ws = useWorkspace();
  const [d, setD] = useState<Draft>(initial);
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const [request, setRequest] = useState("");
  const [suggestion, setSuggestion] = useState<{
    subject: string | null;
    body: string;
    notes: string;
  } | null>(null);
  const [saving, startSave] = useTransition();
  const [thinking, startAi] = useTransition();
  const limit = TEMPLATE_BODY_LIMIT[d.channel];

  const save = () =>
    startSave(async () => {
      const r = await saveTemplate({
        workspaceId: ws.id,
        id: d.id,
        template: { name: d.name, channel: d.channel, subject: d.subject, body: d.body },
      });
      if (!r.ok) {
        setErrors(r.fieldErrors ?? {});
        toast.error(r.error);
        return;
      }
      toast.success(d.id ? "Template saved" : "Template added");
      onDone();
    });

  const improve = () =>
    startAi(async () => {
      setSuggestion(null);
      const r = await suggestTemplateImprovement({
        workspaceId: ws.id,
        channel: d.channel,
        subject: d.subject,
        body: d.body,
        request,
      });
      if (!r.ok) toast.error(r.error);
      else setSuggestion({ subject: r.data.subject, body: r.data.body, notes: r.data.notes });
    });

  return (
    <form
      className="space-y-3 rounded-xl border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      data-testid="template-form"
      aria-labelledby="template-form-h"
    >
      <h2 id="template-form-h" className="text-lg font-bold">
        {d.id ? "Edit template" : "New template"}
      </h2>
      <Field id="tpl-name" label="Name" error={errors.name?.[0]} required>
        <Input
          id="tpl-name"
          value={d.name}
          onChange={(e) => setD((s) => ({ ...s, name: e.target.value }))}
          maxLength={120}
          placeholder="e.g. Owner intro – North Park"
        />
      </Field>
      <Field
        id="tpl-channel"
        label="Channel"
        help={d.id ? "A saved template's channel can't change." : undefined}
      >
        <NativeSelect
          id="tpl-channel"
          value={d.channel}
          disabled={Boolean(d.id)}
          onChange={(e) => setD((s) => ({ ...s, channel: e.target.value as TemplateChannel }))}
        >
          {TEMPLATE_CHANNELS.map((c) => (
            <option key={c} value={c}>
              {TEMPLATE_CHANNEL_LABEL[c]}
            </option>
          ))}
        </NativeSelect>
      </Field>
      {d.channel === "email" && (
        <Field id="tpl-subject" label="Subject" error={errors.subject?.[0]}>
          <Input
            id="tpl-subject"
            value={d.subject}
            onChange={(e) => setD((s) => ({ ...s, subject: e.target.value }))}
            maxLength={200}
          />
        </Field>
      )}
      <Field
        id="tpl-body"
        label="Message"
        error={errors.body?.[0]}
        help={`${d.body.length.toLocaleString("en-US")} / ${limit.toLocaleString("en-US")} characters. Merge fields: ${MERGE_FIELDS.map((f) => f.token).join(" ")}`}
        required
      >
        <Textarea
          id="tpl-body"
          rows={10}
          value={d.body}
          onChange={(e) => setD((s) => ({ ...s, body: e.target.value }))}
          maxLength={limit}
          data-testid="template-body"
        />
      </Field>

      <fieldset className="space-y-2 rounded-md border p-3" data-testid="template-ai">
        <legend className="px-1 text-sm font-bold">AI improve</legend>
        {aiConnected ? (
          <>
            <Field id="tpl-ai-request" label="What should change? (optional)">
              <Input
                id="tpl-ai-request"
                value={request}
                onChange={(e) => setRequest(e.target.value)}
                maxLength={300}
                placeholder="e.g. shorter and friendlier"
              />
            </Field>
            <Button
              type="button"
              variant="outline"
              disabled={thinking || !d.body.trim()}
              onClick={improve}
            >
              <Sparkles aria-hidden /> {thinking ? "Thinking…" : "Suggest a better version"}
            </Button>
            <p className="text-xs text-muted-foreground">
              Sends only this template&apos;s wording to Claude (Anthropic), never contact details.
              Merge fields are kept; you decide whether to use the suggestion.
            </p>
            {suggestion && (
              <div
                className="space-y-2 rounded-md bg-muted p-3 text-sm"
                data-testid="template-suggestion"
              >
                {suggestion.notes && <p className="italic">{suggestion.notes}</p>}
                {suggestion.subject && <p>Subject: {suggestion.subject}</p>}
                <p className="whitespace-pre-line">{suggestion.body}</p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setD((s) => ({
                        ...s,
                        body: suggestion.body,
                        subject: suggestion.subject ?? s.subject,
                      }));
                      setSuggestion(null);
                    }}
                  >
                    Use this
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setSuggestion(null)}
                  >
                    Discard
                  </Button>
                </div>
              </div>
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground" data-testid="template-ai-off">
            Not connected. AI improve turns on once an Anthropic API key is added to Sam&apos;s
            account (ANTHROPIC_API_KEY). Templates work without it.
          </p>
        )}
      </fieldset>

      <div className="flex gap-2">
        <Button type="submit" disabled={saving} data-testid="template-save">
          {saving ? "Saving…" : "Save template"}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
