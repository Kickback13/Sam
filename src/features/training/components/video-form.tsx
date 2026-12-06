"use client";

import { Loader2, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Field } from "@/components/common/field";
import { useWorkspace } from "@/components/shell/workspace-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useHydrated } from "@/lib/use-hydrated";
import type { FieldErrors } from "@/lib/validation/common";

import { saveTrainingVideo } from "../server/actions";
import { trainingSections } from "../training";

export type VideoFormValues = {
  id: string | null;
  section: string;
  title: string;
  youtube_url: string;
  duration: string;
  audience: "everyone" | "admins";
  steps: string;
  position: number;
};

export function VideoForm({
  initial,
  onDone,
  onCancel,
}: {
  initial: VideoFormValues;
  onDone?: () => void;
  onCancel?: () => void;
}) {
  const ws = useWorkspace();
  const router = useRouter();
  const hydrated = useHydrated();
  const [pending, start] = useTransition();
  const [v, setV] = useState(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const err = (k: string) => errors[k]?.[0];
  const p = initial.id ?? "new";
  const sections = trainingSections(ws.businessType);
  // A video saved under a section that's no longer in the list keeps it as an option.
  const options = sections.includes(v.section) || !v.section ? sections : [...sections, v.section];

  return (
    <form
      noValidate
      className="space-y-3 rounded-xl border bg-card p-4"
      data-testid={initial.id ? "training-edit-form" : "training-new-form"}
      onSubmit={(e) => {
        e.preventDefault();
        setErrors({});
        start(async () => {
          const { id, ...values } = v;
          const r = await saveTrainingVideo({ workspaceId: ws.id, id, values });
          if (!r.ok) {
            setErrors(r.fieldErrors ?? {});
            if (!r.fieldErrors) toast.error(r.error);
            return;
          }
          toast.success(id ? "Video updated" : "Video added");
          if (!id) setV({ ...initial });
          onDone?.();
          router.refresh();
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          id={`tv-url-${p}`}
          label="YouTube link"
          required
          className="sm:col-span-2"
          error={err("youtube_url")}
          help="On YouTube, press Share and copy the link. Unlisted videos work."
        >
          <Input
            id={`tv-url-${p}`}
            inputMode="url"
            value={v.youtube_url}
            onChange={(e) => setV((s) => ({ ...s, youtube_url: e.target.value }))}
            placeholder="https://youtu.be/…"
            aria-invalid={!!err("youtube_url")}
          />
        </Field>
        <Field id={`tv-title-${p}`} label="Title" required error={err("title")}>
          <Input
            id={`tv-title-${p}`}
            value={v.title}
            maxLength={120}
            onChange={(e) => setV((s) => ({ ...s, title: e.target.value }))}
            placeholder="e.g. Sign in and switch companies"
            aria-invalid={!!err("title")}
          />
        </Field>
        <Field id={`tv-section-${p}`} label="Section" required error={err("section")}>
          <NativeSelect
            id={`tv-section-${p}`}
            value={v.section}
            onChange={(e) => setV((s) => ({ ...s, section: e.target.value }))}
          >
            {options.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field
          id={`tv-len-${p}`}
          label="Length"
          error={err("duration")}
          help="Minutes:seconds, e.g. 1:45 (optional)."
        >
          <Input
            id={`tv-len-${p}`}
            value={v.duration}
            maxLength={10}
            inputMode="numeric"
            onChange={(e) => setV((s) => ({ ...s, duration: e.target.value }))}
            placeholder="1:45"
            aria-invalid={!!err("duration")}
          />
        </Field>
        <Field id={`tv-aud-${p}`} label="Who it's for">
          <NativeSelect
            id={`tv-aud-${p}`}
            value={v.audience}
            onChange={(e) =>
              setV((s) => ({ ...s, audience: e.target.value as VideoFormValues["audience"] }))
            }
          >
            <option value="everyone">Everyone</option>
            <option value="admins">Owners and admins only</option>
          </NativeSelect>
        </Field>
        <Field
          id={`tv-pos-${p}`}
          label="Order in section"
          error={err("position")}
          help="Lower numbers show first."
        >
          <Input
            id={`tv-pos-${p}`}
            type="number"
            min={0}
            max={10000}
            value={v.position}
            onChange={(e) => setV((s) => ({ ...s, position: Number(e.target.value) || 0 }))}
          />
        </Field>
        <Field
          id={`tv-steps-${p}`}
          label="Written steps"
          className="sm:col-span-2"
          error={err("steps")}
          help="One step per line, for people who'd rather read. Shown under the video."
        >
          <Textarea
            id={`tv-steps-${p}`}
            rows={5}
            maxLength={4000}
            value={v.steps}
            onChange={(e) => setV((s) => ({ ...s, steps: e.target.value }))}
          />
        </Field>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!hydrated || pending} data-testid="training-save">
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
          {initial.id ? "Save changes" : "Add video"}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
