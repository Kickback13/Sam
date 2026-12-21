import Link from "next/link";
import { notFound } from "next/navigation";

import { brandStyleBlock } from "@/lib/brand";
import { cn } from "@/lib/utils";

import { sellerConsentText, webFormPath } from "../forms";
import { getPublicWebForm, type PublicWebForm as Form } from "../server/queries";
import { PublicWebForm } from "./public-web-form";

const TITLE = { seller: "Thinking of selling?", job_application: "Apply to join our crew" };
const INTRO = {
  seller:
    "Tell us about your property and we'll call you to talk through your options. No obligation.",
  job_application:
    "Tell us a little about yourself and the work you do. We'll call you if there's a fit.",
};

function Shell({
  form,
  compact,
  children,
}: {
  form: Form;
  compact?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("bg-canvas", compact ? "min-h-0" : "min-h-dvh")}>
      <style>{brandStyleBlock(form.brand)}</style>
      <div className={cn("mx-auto w-full max-w-2xl px-4", compact ? "py-4" : "py-8 sm:py-12")}>
        <header className="mb-5 flex min-w-0 items-center gap-3">
          <span
            aria-hidden
            className="flex h-10 min-w-12 items-center justify-center rounded-md bg-brand-accent px-2 font-display text-lg font-bold text-black"
          >
            {form.brand.logoText ?? form.name.slice(0, 3).toUpperCase()}
          </span>
          <span className="truncate font-display text-xl font-bold">{form.name}</span>
        </header>
        <main className="rounded-xl border bg-card p-4 shadow-sm sm:p-6">{children}</main>
      </div>
    </div>
  );
}

export async function PublicWebFormPage({ slug, embed }: { slug: string; embed?: boolean }) {
  const form = await getPublicWebForm(slug);
  if (!form) notFound();
  const base = webFormPath(slug, embed);
  return (
    <Shell form={form} compact={embed}>
      <h1 className="text-2xl font-bold">{TITLE[form.form]}</h1>
      <p className="mt-1 mb-5 whitespace-pre-line text-muted-foreground">
        {form.intro || INTRO[form.form]}
      </p>
      <PublicWebForm
        slug={slug}
        form={form.form}
        positions={form.positions}
        smsOptin={
          form.form === "seller" && form.smsOptin
            ? { ...form.smsOptin, consentText: sellerConsentText(form.name) }
            : null
        }
        thanksPath={`${base}/thanks`}
      />
    </Shell>
  );
}

export async function PublicWebFormThanks({ slug, embed }: { slug: string; embed?: boolean }) {
  const form = await getPublicWebForm(slug);
  if (!form) notFound();
  return (
    <Shell form={form} compact={embed}>
      <div className="space-y-4 text-center" data-testid="web-form-thanks">
        <h1 className="text-2xl font-bold">Thank you — we got it.</h1>
        <p className="text-muted-foreground">
          {form.form === "seller"
            ? "Someone from our team will call you, usually within one business day."
            : "We'll review your application and call you if there's a fit."}
        </p>
        <Link
          href={webFormPath(slug, embed)}
          className="inline-block font-semibold text-brand-accent-text underline underline-offset-2"
        >
          Send another
        </Link>
      </div>
    </Shell>
  );
}
