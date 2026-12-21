/**
 * Printable letters and mailing labels (mail merge, ADR-060). Pure: the page loads the
 * contacts and sender details, the browser builds a print-ready document. Nothing is
 * mailed or sent by the app; a person prints, signs and posts the letters.
 */
import { matchesAudience } from "./audience";
import type { Audience } from "./schema";
import { renderTemplate } from "./sequences";

export type LetterContact = {
  id: string;
  name: string;
  firstName: string | null;
  lastName: string | null;
  company: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  dnc: boolean;
  tags: string[];
  roles: string[];
  networkMember?: boolean;
};

export type LetterSkipReason = "no_address" | "dnc";

export type LetterPlan = {
  matched: number;
  ready: LetterContact[];
  skipped: { contact: LetterContact; reason: LetterSkipReason }[];
};

export const MAX_LETTERS = 500;

/** The address block, or null when it's too incomplete to mail. */
export function mailingLines(c: LetterContact): string[] | null {
  const street = c.address?.trim();
  const city = c.city?.trim();
  const state = c.state?.trim();
  const zip = c.zip?.trim();
  if (!street || !(zip || (city && state))) return null;
  const last = [[city, state].filter(Boolean).join(", "), zip].filter(Boolean).join(" ");
  const company = c.company?.trim();
  return [
    c.name.trim(),
    company && company !== c.name.trim() ? company : null,
    street,
    last,
  ].filter((l): l is string => Boolean(l));
}

/** Who matches the audience, who can get a letter, and who is skipped (with why). */
export function planLetters(contacts: LetterContact[], audience: Audience): LetterPlan {
  const matched = contacts.filter((c) => matchesAudience(c, audience));
  const ready: LetterContact[] = [];
  const skipped: LetterPlan["skipped"] = [];
  for (const c of matched) {
    if (c.dnc) skipped.push({ contact: c, reason: "dnc" });
    else if (!mailingLines(c)) skipped.push({ contact: c, reason: "no_address" });
    else ready.push(c);
  }
  return { matched: matched.length, ready, skipped };
}

export function letterText(body: string, c: LetterContact, myName: string | null): string {
  return renderTemplate(body, {
    first_name: c.firstName,
    last_name: c.lastName,
    full_name: c.name,
    company: c.company,
    my_name: myName,
  });
}

const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const lines = (ls: string[]) => ls.map(esc).join("<br>");

const paragraphs = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${lines(p.split("\n"))}</p>`)
    .join("");

const DOC_HEAD = (title: string, css: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>` +
  `<meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head>`;

const LETTER_CSS = `
@page { size: letter; margin: 0.75in; }
* { box-sizing: border-box; }
body { margin: 0; font: 12pt/1.45 Georgia, "Times New Roman", serif; color: #000; background: #fff; }
.letter { page-break-after: always; break-after: page; max-width: 7in; margin: 0 auto; padding: 0.25in 0; }
.letter:last-child { page-break-after: auto; break-after: auto; }
.from { margin-bottom: 0.4in; }
.from strong { display: block; }
.date { margin-bottom: 0.3in; }
.to { margin-bottom: 0.4in; min-height: 1in; }
p { margin: 0 0 0.16in; }
.sig { margin-top: 0.4in; }
@media screen { body { background: #eee; } .letter { background: #fff; margin: 16px auto; padding: 0.75in; box-shadow: 0 1px 4px rgba(0,0,0,.2); } }
`;

/** "3683 University Ave, San Diego, CA 92104" → street line + city line. Newlines are kept. */
export function returnAddressLines(address: string | null): string[] {
  const a = address?.trim();
  if (!a) return [];
  if (a.includes("\n"))
    return a
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
  const i = a.indexOf(",");
  return i > 0 ? [a.slice(0, i).trim(), a.slice(i + 1).trim()] : [a];
}

export type LetterDocInput = {
  title: string;
  body: string;
  /** Printed under the letter; usually "Sincerely," + the sender. */
  signOff: string;
  senderName: string | null;
  returnAddress: string | null;
  date: string;
  recipients: LetterContact[];
};

/** A full HTML document: one letter per page, ready for the browser's Print dialog. */
export function renderLettersDocument(d: LetterDocInput): string {
  const from = [d.senderName?.trim(), ...returnAddressLines(d.returnAddress)].filter(
    (l): l is string => Boolean(l),
  );
  const pages = d.recipients
    .slice(0, MAX_LETTERS)
    .map((c) => {
      const to = mailingLines(c) ?? [c.name];
      const text = letterText(d.body, c, d.senderName);
      const sig = letterText(d.signOff, c, d.senderName);
      return (
        `<section class="letter">` +
        (from.length ? `<div class="from">${lines(from)}</div>` : "") +
        `<div class="date">${esc(d.date)}</div>` +
        `<div class="to">${lines(to)}</div>` +
        paragraphs(text) +
        (sig.trim() ? `<div class="sig">${lines(sig.trim().split("\n"))}</div>` : "") +
        `</section>`
      );
    })
    .join("");
  return `${DOC_HEAD(d.title, LETTER_CSS)}<body>${pages}</body></html>`;
}

/** Avery 5160 / 8160 (30 per sheet, 1" × 2⅝"). */
const LABEL_CSS = `
@page { size: letter; margin: 0.5in 0.19in 0 0.19in; }
* { box-sizing: border-box; }
body { margin: 0; font: 10pt/1.2 Arial, Helvetica, sans-serif; color: #000; background: #fff; }
.sheet { display: grid; grid-template-columns: repeat(3, 2.625in); grid-auto-rows: 1in; column-gap: 0.125in; page-break-after: always; break-after: page; }
.sheet:last-child { page-break-after: auto; break-after: auto; }
.label { padding: 0.12in 0.18in; overflow: hidden; display: flex; flex-direction: column; justify-content: center; }
`;

export function renderLabelsDocument(title: string, recipients: LetterContact[]): string {
  const labels = recipients
    .slice(0, MAX_LETTERS)
    .map((c) => mailingLines(c))
    .filter((l): l is string[] => l !== null)
    .map((l) => `<div class="label">${lines(l)}</div>`);
  const sheets: string[] = [];
  for (let i = 0; i < labels.length; i += 30)
    sheets.push(`<div class="sheet">${labels.slice(i, i + 30).join("")}</div>`);
  return `${DOC_HEAD(title, LABEL_CSS)}<body>${sheets.join("")}</body></html>`;
}
