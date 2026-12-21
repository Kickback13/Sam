"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import type { FieldErrors } from "@/lib/validation/common";

import { TIMELINES, type WebFormKind } from "../forms";
import { submitWebForm } from "../server/actions";

function FieldError({ errors, id }: { errors?: string[]; id: string }) {
  if (!errors?.length) return null;
  return (
    <p id={id} className="text-sm text-destructive">
      {errors[0]}
    </p>
  );
}

/** The public seller lead form (Housing4All) or job application (AZH). */
export function PublicWebForm({
  slug,
  form,
  positions,
  smsOptin,
  thanksPath,
}: {
  slug: string;
  form: WebFormKind;
  positions: string[];
  /** Policy links + the exact opt-in sentence; null hides the box. */
  smsOptin: { privacyUrl: string; smsTermsUrl: string; consentText: string } | null;
  thanksPath: string;
}) {
  const router = useRouter();
  const [smsConsent, setSmsConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [pending, start] = useTransition();

  const field = (name: string) => ({
    "aria-invalid": fieldErrors[name]?.length ? true : undefined,
    "aria-describedby": fieldErrors[name]?.length ? `wf-${name}-error` : undefined,
  });

  return (
    <form
      noValidate
      data-testid="web-form"
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const text = (k: string) => String(f.get(k) ?? "");
        const common = {
          slug,
          name: text("name"),
          phone: text("phone"),
          email: text("email"),
          message: text("message"),
          website: text("website"),
          pageUrl: typeof document !== "undefined" ? document.referrer.slice(0, 500) : "",
        };
        setError(null);
        start(async () => {
          const r = await submitWebForm(
            form === "seller"
              ? {
                  ...common,
                  form: "seller",
                  propertyAddress: text("propertyAddress"),
                  units: text("units"),
                  timeline: text("timeline") as never,
                  smsConsent: Boolean(smsOptin) && smsConsent,
                }
              : {
                  ...common,
                  form: "job_application",
                  position: text("position"),
                  experienceYears: text("experienceYears"),
                },
          );
          if (!r.ok) {
            setError(r.error);
            setFieldErrors(r.fieldErrors ?? {});
            return;
          }
          router.push(thanksPath);
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="wf-name">Your name</Label>
          <Input
            id="wf-name"
            name="name"
            autoComplete="name"
            required
            maxLength={120}
            {...field("name")}
          />
          <FieldError id="wf-name-error" errors={fieldErrors.name} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="wf-phone">Phone</Label>
          <Input
            id="wf-phone"
            name="phone"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            required
            maxLength={40}
            {...field("phone")}
          />
          <FieldError id="wf-phone-error" errors={fieldErrors.phone} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="wf-email">
            Email <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Input
            id="wf-email"
            name="email"
            type="email"
            autoComplete="email"
            maxLength={254}
            {...field("email")}
          />
          <FieldError id="wf-email-error" errors={fieldErrors.email} />
        </div>

        {form === "seller" ? (
          <>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="wf-address">Property address</Label>
              <Input
                id="wf-address"
                name="propertyAddress"
                autoComplete="street-address"
                required
                maxLength={300}
                {...field("propertyAddress")}
              />
              <FieldError id="wf-propertyAddress-error" errors={fieldErrors.propertyAddress} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wf-units">
                Number of units{" "}
                <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input
                id="wf-units"
                name="units"
                type="number"
                inputMode="numeric"
                min={1}
                max={10000}
                {...field("units")}
              />
              <FieldError id="wf-units-error" errors={fieldErrors.units} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wf-timeline">When would you like to sell?</Label>
              <NativeSelect id="wf-timeline" name="timeline" defaultValue="">
                <option value="">Choose one (optional)</option>
                {TIMELINES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </>
        ) : (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="wf-position">Position</Label>
              <NativeSelect
                id="wf-position"
                name="position"
                defaultValue=""
                required
                {...field("position")}
              >
                <option value="" disabled>
                  Choose a position
                </option>
                {positions.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </NativeSelect>
              <FieldError id="wf-position-error" errors={fieldErrors.position} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wf-experience">
                Years of experience{" "}
                <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input
                id="wf-experience"
                name="experienceYears"
                type="number"
                inputMode="numeric"
                min={0}
                max={60}
                {...field("experienceYears")}
              />
              <FieldError id="wf-experienceYears-error" errors={fieldErrors.experienceYears} />
            </div>
          </>
        )}

        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="wf-message">
            {form === "seller" ? "Anything we should know?" : "Tell us about your experience"}{" "}
            <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Textarea id="wf-message" name="message" rows={4} maxLength={2000} />
        </div>
      </div>

      {/* Honeypot: hidden from people and screen readers; bots fill it in. */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="wf-website">Website</label>
        <input id="wf-website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>

      {form === "seller" && smsOptin && (
        <fieldset className="rounded-md border bg-background p-3" data-testid="web-form-sms-optin">
          <legend className="px-1 text-sm font-medium">Text messages (optional)</legend>
          <div className="flex items-start gap-3">
            <Checkbox
              id="wf-sms-consent"
              checked={smsConsent}
              onCheckedChange={(on) => setSmsConsent(on === true)}
              className="mt-0.5"
            />
            <Label htmlFor="wf-sms-consent" className="text-sm leading-snug font-normal">
              {smsOptin.consentText}
            </Label>
          </div>
          <p className="mt-2 pl-7 text-sm">
            <a
              href={smsOptin.privacyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-brand-accent-text underline underline-offset-2"
            >
              Privacy policy
            </a>
            {" · "}
            <a
              href={smsOptin.smsTermsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-brand-accent-text underline underline-offset-2"
            >
              Text message terms
            </a>
          </p>
        </fieldset>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
          data-testid="web-form-error"
        >
          {error}
        </p>
      )}
      <Button
        type="submit"
        disabled={pending}
        className="w-full sm:w-auto"
        data-testid="web-form-submit"
      >
        {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
        {form === "seller" ? "Send my property details" : "Send my application"}
      </Button>
    </form>
  );
}
