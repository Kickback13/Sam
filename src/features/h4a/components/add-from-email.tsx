"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Field } from "@/components/common/field";
import { useWorkspace } from "@/components/shell/workspace-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useHydrated } from "@/lib/use-hydrated";
import type { FieldErrors } from "@/lib/validation/common";

import { addListingFromEmail } from "../server/actions/email-listing";

export type EmailFact = { label: string; value: string };

/**
 * "Add this listing" for an email that left the street address out: the person
 * types the address; every other value comes from the email with its source.
 */
export function AddFromEmail({
  emailId,
  name,
  sourceLabel,
  facts,
  initialCity,
}: {
  emailId: string;
  name: string | null;
  sourceLabel: string;
  facts: EmailFact[];
  initialCity: string | null;
}) {
  const ws = useWorkspace();
  const router = useRouter();
  const hydrated = useHydrated();
  const [pending, start] = useTransition();
  const [address, setAddress] = useState("");
  const [city, setCity] = useState(initialCity ?? "");
  const [zip, setZip] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const err = (k: string) => errors[k]?.[0];

  return (
    <form
      noValidate
      data-testid="add-from-email"
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        setErrors({});
        setFormError(null);
        start(async () => {
          const r = await addListingFromEmail({
            workspaceId: ws.id,
            workspaceSlug: ws.slug,
            emailId,
            address,
            city,
            zip,
          });
          if (!r.ok) {
            setFormError(r.error);
            setErrors(r.fieldErrors ?? {});
            return;
          }
          toast.success("Listing added");
          router.push(`/w/${ws.slug}/deal-finder/${r.data.id}`);
        });
      }}
    >
      <p className="text-sm">
        The email left out the street address{name ? ` of “${name}”` : ""}. Type it in and the rest
        is filled in from the email, marked “{sourceLabel}”.
      </p>
      {facts.length > 0 && (
        <dl
          data-testid="add-from-email-facts"
          className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-md bg-muted/50 px-3 py-2 text-xs"
        >
          {facts.map((f) => (
            <div key={f.label} className="contents">
              <dt className="text-muted-foreground">{f.label}</dt>
              <dd className="min-w-0 font-medium break-words">{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {formError && (
        <p
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900"
        >
          {formError}
        </p>
      )}
      <Field id="afe-address" label="Street address" error={err("address")} required>
        <Input
          id="afe-address"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          autoComplete="off"
          placeholder="e.g. 1234 Main St"
          aria-invalid={Boolean(err("address"))}
        />
      </Field>
      <div className="grid grid-cols-[1fr_7rem] gap-3">
        <Field id="afe-city" label="City" error={err("city")}>
          <Input
            id="afe-city"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            aria-invalid={Boolean(err("city"))}
          />
        </Field>
        <Field id="afe-zip" label="ZIP" error={err("zip")}>
          <Input
            id="afe-zip"
            value={zip}
            onChange={(e) => setZip(e.target.value)}
            inputMode="numeric"
            aria-invalid={Boolean(err("zip"))}
          />
        </Field>
      </div>
      <p className="text-xs text-muted-foreground">
        Check the address on the listing or with the county before you save. What you type is marked
        “Entered by” you.
      </p>
      <Button type="submit" disabled={!hydrated || pending} className="w-full sm:w-auto">
        {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
        Add this listing
      </Button>
    </form>
  );
}
