"use client";

import { NativeSelect } from "@/components/ui/native-select";

import type { OutreachTemplate } from "../templates";

/**
 * "Start from a template" dropdown. Picking one hands it to onPick; when the text box
 * already has something, the person confirms before it's replaced.
 */
export function TemplatePicker({
  id,
  templates,
  hasText,
  onPick,
  manageHref,
  note,
}: {
  id: string;
  templates: OutreachTemplate[];
  hasText: boolean;
  onPick: (t: OutreachTemplate) => void;
  manageHref: string;
  /** A short line under the picker, e.g. why some templates aren't listed. */
  note?: string;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        Start from a template
      </label>
      {templates.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          None saved for this channel yet.{" "}
          <a href={manageHref} className="font-semibold underline">
            Add templates
          </a>
        </p>
      ) : (
        <NativeSelect
          id={id}
          value=""
          data-testid={`${id}`}
          onChange={(e) => {
            const t = templates.find((x) => x.id === e.target.value);
            if (!t) return;
            if (hasText && !window.confirm(`Replace what you've written with "${t.name}"?`)) return;
            onPick(t);
          }}
        >
          <option value="">Choose a template…</option>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </NativeSelect>
      )}
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}
