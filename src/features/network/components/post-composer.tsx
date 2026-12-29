"use client";

import { ImagePlus, Loader2, Send, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { Field } from "@/components/common/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { createClient } from "@/lib/supabase/client";
import { useHydrated } from "@/lib/use-hydrated";
import type { FieldErrors } from "@/lib/validation/common";

import { createPost } from "../server/actions";
import { communityTerms, type CommunityKind } from "../terms";

const MAX_PHOTOS = 4;
const MAX_BYTES = 5 * 1024 * 1024;
const PHOTO_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/** Upload photos to the private network-photos bucket, in the poster's own folder. */
async function uploadPhotos(workspaceId: string, files: File[]): Promise<string[]> {
  if (!files.length) return [];
  const supabase = createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Your session expired. Sign in again.");
  const paths: string[] = [];
  for (const f of files) {
    const path = `${workspaceId}/${data.user.id}/${crypto.randomUUID()}.${PHOTO_TYPES[f.type]}`;
    const { error } = await supabase.storage
      .from("network-photos")
      .upload(path, f, { contentType: f.type, upsert: false });
    if (error) throw new Error(`${f.name}: upload failed (${error.message}).`);
    paths.push(path);
  }
  return paths;
}

const EMPTY = {
  title: "",
  body: "",
  property_type: "",
  units: "",
  price: "",
  city: "",
  zip: "",
  link: "",
};

export function PostComposer({
  workspaceId,
  allowPin = false,
  defaultKind = "update",
  postingAs,
  kind: community = "real_estate",
}: {
  workspaceId: string;
  allowPin?: boolean;
  defaultKind?: "update" | "deal";
  postingAs: string;
  kind?: CommunityKind;
}) {
  const terms = communityTerms(community);
  const router = useRouter();
  const hydrated = useHydrated();
  const [pending, start] = useTransition();
  const [kind, setKind] = useState<"update" | "deal">(defaultKind);
  const [v, setV] = useState(EMPTY);
  const [pinned, setPinned] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [photos, setPhotos] = useState<File[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const addPhotos = (list: FileList | null) => {
    const picked = [...(list ?? [])];
    const bad = picked.find((f) => !PHOTO_TYPES[f.type] || f.size > MAX_BYTES);
    if (bad) toast.error(`${bad.name}: use a JPG, PNG or WebP photo under 5 MB.`);
    setPhotos((cur) =>
      [...cur, ...picked.filter((f) => PHOTO_TYPES[f.type] && f.size <= MAX_BYTES)].slice(
        0,
        MAX_PHOTOS,
      ),
    );
    if (fileRef.current) fileRef.current.value = "";
  };
  const set =
    (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setV((s) => ({ ...s, [k]: e.target.value }));
  const err = (k: string) => errors[k]?.[0];

  return (
    <form
      noValidate
      className="space-y-3 rounded-xl border bg-card p-4"
      data-testid="post-composer"
      onSubmit={(e) => {
        e.preventDefault();
        setErrors({});
        start(async () => {
          let photo_paths: string[] = [];
          try {
            photo_paths = await uploadPhotos(workspaceId, photos);
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Photo upload failed.");
            return;
          }
          const r = await createPost({ workspaceId, values: { kind, ...v, photo_paths }, pinned });
          if (!r.ok) {
            setErrors(r.fieldErrors ?? {});
            if (!r.fieldErrors) toast.error(r.error);
            return;
          }
          setV(EMPTY);
          setPinned(false);
          setPhotos([]);
          toast.success("Posted");
          router.refresh();
        });
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="radiogroup"
          aria-label="Post type"
          className="inline-flex rounded-md border p-0.5"
        >
          {(["update", "deal"] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => setKind(k)}
              className={`min-h-9 rounded px-3 text-sm font-semibold ${kind === k ? "bg-brand-ink text-white" : "text-muted-foreground"}`}
            >
              {k === "update" ? "Update" : terms.shareLabel}
            </button>
          ))}
        </div>
        <span className="text-xs text-muted-foreground">Posting as {postingAs}</span>
      </div>
      <Field id="pc-title" label="Title" error={err("title")}>
        <Input
          id="pc-title"
          value={v.title}
          maxLength={200}
          onChange={set("title")}
          aria-invalid={Boolean(err("title"))}
        />
      </Field>
      {kind === "deal" && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Field id="pc-type" label={terms.typeLabel} help={terms.typeHelp}>
            <Input
              id="pc-type"
              value={v.property_type}
              maxLength={40}
              onChange={set("property_type")}
            />
          </Field>
          {terms.showUnits && (
            <Field id="pc-units" label="Units" error={err("units")}>
              <Input
                id="pc-units"
                inputMode="numeric"
                value={v.units}
                onChange={set("units")}
                aria-invalid={Boolean(err("units"))}
              />
            </Field>
          )}
          <Field id="pc-price" label={terms.priceLabel} error={err("price")}>
            <Input
              id="pc-price"
              inputMode="decimal"
              value={v.price}
              onChange={set("price")}
              aria-invalid={Boolean(err("price"))}
            />
          </Field>
          <Field id="pc-city" label="City">
            <Input id="pc-city" value={v.city} maxLength={100} onChange={set("city")} />
          </Field>
          <Field id="pc-zip" label="ZIP">
            <Input id="pc-zip" value={v.zip} maxLength={20} onChange={set("zip")} />
          </Field>
        </div>
      )}
      <Field id="pc-body" label={kind === "deal" ? "Details" : "Message"} error={err("body")}>
        <Textarea id="pc-body" rows={4} value={v.body} onChange={set("body")} />
      </Field>
      <div className="space-y-2">
        <input
          ref={fileRef}
          id="pc-photos"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          className="sr-only"
          aria-label="Photos"
          tabIndex={-1}
          onChange={(e) => addPhotos(e.target.files)}
          data-testid="post-photo-input"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={photos.length >= MAX_PHOTOS}
          onClick={() => fileRef.current?.click()}
        >
          <ImagePlus aria-hidden /> Add photos ({photos.length}/{MAX_PHOTOS})
        </Button>
        {photos.length > 0 && (
          <ul className="flex flex-wrap gap-2 text-xs" data-testid="post-photo-list">
            {photos.map((f, i) => (
              <li
                key={`${f.name}-${i}`}
                className="inline-flex items-center gap-1 rounded border bg-muted px-2 py-1"
              >
                <span className="max-w-40 truncate">{f.name}</span>
                <button
                  type="button"
                  aria-label={`Remove ${f.name}`}
                  onClick={() => setPhotos((cur) => cur.filter((_, j) => j !== i))}
                >
                  <X className="size-3" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        {err("photo_paths") && (
          <p className="text-xs font-medium text-brand-danger">{err("photo_paths")}</p>
        )}
      </div>
      <Field id="pc-link" label="Link (optional)" error={err("link")}>
        <Input
          id="pc-link"
          type="url"
          value={v.link}
          onChange={set("link")}
          aria-invalid={Boolean(err("link"))}
        />
      </Field>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {allowPin ? (
          <label className="inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-black"
              checked={pinned}
              onChange={(e) => setPinned(e.target.checked)}
            />
            Pin to the top
          </label>
        ) : (
          <span />
        )}
        <Button
          type="submit"
          disabled={!hydrated || pending || !v.title.trim()}
          data-testid="post-submit"
        >
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />} Post
        </Button>
      </div>
    </form>
  );
}
