"use client";

import { FileCheck2, Printer, Tags } from "lucide-react";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { Field } from "@/components/common/field";
import { useWorkspace } from "@/components/shell/workspace-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CONTACT_ROLES, type ContactRole } from "@/lib/constants";

import {
  MAX_LETTERS,
  planLetters,
  renderLabelsDocument,
  renderLettersDocument,
  type LetterContact,
} from "../letters";
import { MERGE_FIELDS } from "../sequences";
import type { MailVendorMode } from "../mail-vendor";
import { makeMailProof, recordLetterPrint } from "../server/letter-actions";
import type { OutreachTemplate } from "../templates";
import { TemplatePicker } from "./template-picker";

type Draft = {
  title: string;
  body: string;
  signOff: string;
  tags: string;
  roles: ContactRole[];
  network: boolean;
};

const EMPTY: Draft = {
  title: "",
  body: "",
  signOff: "Sincerely,\n\n\n{my_name}",
  tags: "",
  roles: [],
  network: false,
};

const SKIP_LABEL = { no_address: "No mailing address", dnc: "Do not contact" } as const;

function openPrint(html: string): boolean {
  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  w.focus();
  w.print();
  return true;
}

const noSubscribe = () => () => {};

function parseDraft(saved: string | null): Draft {
  if (!saved) return EMPTY;
  try {
    return { ...EMPTY, ...(JSON.parse(saved) as Partial<Draft>) };
  } catch {
    return EMPTY;
  }
}

type ComposerProps = {
  contacts: LetterContact[];
  senderName: string | null;
  returnAddress: string | null;
  settingsHref: string;
  /** Saved letter templates (ADR-062). */
  templates?: OutreachTemplate[];
  templatesHref?: string;
  /** Lob (ADR-071): "test" allows free proofs; anything else is shown as a status only. */
  mailVendor?: MailVendorMode;
  isAdmin?: boolean;
};

/**
 * Mail merge: write one letter, pick who gets it, print one personalised letter per page
 * (and matching address labels). The draft stays in this browser only.
 */
export function LettersComposer(props: ComposerProps) {
  const ws = useWorkspace();
  const key = `letters-draft:${ws.id}`;
  const saved = useSyncExternalStore(
    noSubscribe,
    () => {
      try {
        return window.localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    () => null,
  );
  return (
    <Composer
      key={saved === null ? "new" : "saved"}
      storageKey={key}
      initial={parseDraft(saved)}
      {...props}
    />
  );
}

function Composer({
  contacts,
  senderName,
  returnAddress,
  settingsHref,
  templates = [],
  templatesHref = "",
  mailVendor = "off",
  isAdmin = false,
  storageKey,
  initial,
}: ComposerProps & { storageKey: string; initial: Draft }) {
  const ws = useWorkspace();
  const [d, setD] = useState<Draft>(initial);
  const [proof, setProof] = useState<{ busy: boolean; url: string | null; for: string | null }>({
    busy: false,
    url: null,
    for: null,
  });

  useEffect(() => {
    if (d === initial) return; // nothing typed yet: never overwrite a saved draft
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(d));
    } catch {
      /* storage unavailable: the draft just isn't kept */
    }
  }, [d, initial, storageKey]);

  const audience = useMemo(
    () => ({
      tags: [
        ...new Set(
          d.tags
            .split(",")
            .map((t) => t.trim().toLowerCase())
            .filter(Boolean),
        ),
      ],
      roles: d.roles,
      network: d.network,
    }),
    [d.tags, d.roles, d.network],
  );
  const plan = useMemo(() => planLetters(contacts, audience), [contacts, audience]);
  const over = plan.ready.length > MAX_LETTERS;
  const title = d.title.trim() || "Letters";
  const date = new Date().toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  const docInput = {
    title,
    body: d.body,
    signOff: d.signOff,
    senderName,
    returnAddress,
    date,
  };
  const preview = plan.ready[0]
    ? renderLettersDocument({ ...docInput, recipients: [plan.ready[0]] })
    : null;
  const canPrint = plan.ready.length > 0 && d.body.trim().length > 0;

  const print = async (kind: "letters" | "labels") => {
    const recipients = plan.ready.slice(0, MAX_LETTERS);
    const html =
      kind === "letters"
        ? renderLettersDocument({ ...docInput, recipients })
        : renderLabelsDocument(`${title} – labels`, recipients);
    if (!openPrint(html)) {
      toast.error("Your browser blocked the print window. Allow pop-ups for this site.");
      return;
    }
    await recordLetterPrint({ workspaceId: ws.id, kind, count: recipients.length, audience });
  };

  const mailProof = async () => {
    const first = plan.ready[0];
    if (!first) return;
    setProof({ busy: true, url: null, for: null });
    const res = await makeMailProof({
      workspaceId: ws.id,
      contactId: first.id,
      title: d.title,
      body: d.body,
      signOff: d.signOff,
    });
    if (!res.ok) {
      setProof({ busy: false, url: null, for: null });
      toast.error(res.error);
      return;
    }
    setProof({ busy: false, url: res.data.url, for: first.name });
    toast.success("Proof made in Lob's test mode. Nothing was mailed.");
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <form className="space-y-3" onSubmit={(e) => e.preventDefault()} data-testid="letters-form">
        {!returnAddress && (
          <p className="rounded-md bg-muted px-3 py-2 text-sm" data-testid="letters-no-address">
            No return address yet. Add your mailing address in{" "}
            <a href={settingsHref} className="font-semibold underline">
              Outreach settings
            </a>{" "}
            so it prints at the top of each letter.
          </p>
        )}
        <Field id="letter-title" label="Name this letter" help="Only for you; it isn't printed.">
          <Input
            id="letter-title"
            value={d.title}
            onChange={(e) => setD((s) => ({ ...s, title: e.target.value }))}
            placeholder="e.g. Owner letter – North Park"
            maxLength={120}
          />
        </Field>
        <TemplatePicker
          id="letter-template"
          templates={templates}
          hasText={d.body.trim().length > 0}
          manageHref={templatesHref}
          onPick={(t) => setD((s) => ({ ...s, body: t.body, title: s.title || t.name }))}
        />
        <Field
          id="letter-body"
          label="Letter"
          help={`Blank line = new paragraph. Merge fields: ${MERGE_FIELDS.map((f) => f.token).join(" ")}`}
        >
          <Textarea
            id="letter-body"
            rows={12}
            value={d.body}
            onChange={(e) => setD((s) => ({ ...s, body: e.target.value }))}
            placeholder={"Dear {first_name},\n\n…"}
            maxLength={20000}
            data-testid="letter-body"
          />
        </Field>
        <Field id="letter-sign" label="Sign-off">
          <Textarea
            id="letter-sign"
            rows={3}
            value={d.signOff}
            onChange={(e) => setD((s) => ({ ...s, signOff: e.target.value }))}
            maxLength={500}
          />
        </Field>

        <fieldset className="space-y-3 rounded-md border p-3">
          <legend className="px-1 text-sm font-bold">Who gets it</legend>
          <p className="text-xs text-muted-foreground">
            Leave both empty for every contact. Otherwise contacts need any of the tags <em>and</em>{" "}
            any of the roles.
          </p>
          {(ws.businessType === "real_estate" || ws.businessType === "construction") && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-black"
                checked={d.network}
                onChange={(e) => setD((s) => ({ ...s, network: e.target.checked }))}
              />
              {ws.businessType === "construction"
                ? `Only ${ws.name} Community members`
                : "Only Housing4All Network members"}
            </label>
          )}
          <Field id="letter-tags" label="Tags" help="Separate with commas, e.g. owner, north park.">
            <Input
              id="letter-tags"
              value={d.tags}
              onChange={(e) => setD((s) => ({ ...s, tags: e.target.value }))}
              data-testid="letter-tags"
            />
          </Field>
          <div>
            <p className="mb-2 text-sm font-medium" id="letter-roles-label">
              Roles
            </p>
            <div className="flex flex-wrap gap-2" role="group" aria-labelledby="letter-roles-label">
              {CONTACT_ROLES.map((r) => {
                const checked = d.roles.includes(r.value);
                return (
                  <label
                    key={r.value}
                    className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm has-[:checked]:border-brand-ink has-[:checked]:bg-muted"
                  >
                    <input
                      type="checkbox"
                      className="size-4 accent-black"
                      checked={checked}
                      onChange={() =>
                        setD((s) => ({
                          ...s,
                          roles: checked
                            ? s.roles.filter((x) => x !== r.value)
                            : [...s.roles, r.value],
                        }))
                      }
                    />
                    {r.label}
                  </label>
                );
              })}
            </div>
          </div>
        </fieldset>
      </form>

      <section className="space-y-3" aria-labelledby="letters-who-h">
        <h2 id="letters-who-h" className="sr-only">
          Recipients and preview
        </h2>
        <div className="rounded-xl border bg-card p-3 text-sm" data-testid="letters-summary">
          <p>
            <strong>{plan.ready.length}</strong> letter{plan.ready.length === 1 ? "" : "s"} ready ·{" "}
            {plan.matched} matched · {plan.skipped.length} skipped
          </p>
          {over && (
            <p className="mt-1 text-muted-foreground">
              Only the first {MAX_LETTERS} print at once. Narrow the audience for the rest.
            </p>
          )}
          {plan.skipped.length > 0 && (
            <details className="mt-2">
              <summary className="cursor-pointer font-semibold">Who is skipped and why</summary>
              <ul
                className="mt-1 max-h-48 space-y-0.5 overflow-y-auto"
                data-testid="letters-skipped"
              >
                {plan.skipped.slice(0, 200).map(({ contact, reason }) => (
                  <li key={contact.id}>
                    <a href={`/w/${ws.slug}/people/${contact.id}`} className="underline">
                      {contact.name}
                    </a>{" "}
                    <Badge variant="secondary">{SKIP_LABEL[reason]}</Badge>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={!canPrint}
              onClick={() => void print("letters")}
              data-testid="letters-print"
            >
              <Printer aria-hidden /> Print letters
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={plan.ready.length === 0}
              onClick={() => void print("labels")}
              data-testid="letters-labels"
            >
              <Tags aria-hidden /> Print address labels
            </Button>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Labels fit Avery 5160 sheets (30 per page). Nothing is mailed by the app.
          </p>
          <div className="mt-3 border-t pt-3" data-testid="mail-vendor">
            {mailVendor === "test" ? (
              <>
                <p className="text-xs text-muted-foreground">
                  Mailing service: <strong>Lob, test mode</strong>. A proof shows how Lob would
                  print the first letter. Free; nothing is printed or mailed.
                </p>
                {isAdmin && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mt-2"
                    disabled={!canPrint || proof.busy}
                    onClick={() => void mailProof()}
                    data-testid="mail-proof"
                  >
                    <FileCheck2 aria-hidden /> {proof.busy ? "Making proof…" : "Make a mail proof"}
                  </Button>
                )}
                {proof.for && (
                  <p className="mt-2 text-xs" role="status" data-testid="mail-proof-result">
                    Proof ready for {proof.for}.{" "}
                    {proof.url ? (
                      <a
                        href={proof.url}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold text-brand-accent-text underline"
                      >
                        Open the PDF
                      </a>
                    ) : (
                      "Lob will show it in its dashboard."
                    )}
                  </p>
                )}
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                Mailing service: <strong>Not connected</strong>
                {mailVendor === "live_blocked"
                  ? " (a live Lob key is set, but mailing stays off until Sam approves it)"
                  : ""}
                . Letters print here and are posted by hand.
              </p>
            )}
          </div>
        </div>
        {preview ? (
          <iframe
            title={`Preview: letter to ${plan.ready[0].name}`}
            srcDoc={preview}
            sandbox=""
            className="h-[32rem] w-full rounded-xl border bg-white"
            data-testid="letters-preview"
          />
        ) : (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            The first letter shows here once someone in the audience has a mailing address.
          </p>
        )}
      </section>
    </div>
  );
}
