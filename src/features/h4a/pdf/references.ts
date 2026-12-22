/**
 * "Area and market references" rows for the deal-analysis PDF (ADR-077): the same HUD,
 * Census and FRED figures the analysis page shows, each with its source and date. Pure.
 */
import { ACS_SOURCE_LABEL, type AreaStats } from "../area/acs";
import { RATE_SERIES, FRED_SOURCE_LABEL, type RateReading } from "../rates/fred";
import { BEDROOMS, HUD_SOURCE_LABEL, fmrFor, type FmrArea } from "../rents/hud";

export type ReferenceRow = { label: string; value: string; detail: string };

const usd = (n: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(n);
const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;

export function referenceRows(input: {
  zip: string | null;
  hud?: FmrArea | null;
  area?: AreaStats | null;
  rates?: RateReading[] | null;
}): ReferenceRow[] {
  const rows: ReferenceRow[] = [];

  const hit = input.hud ? fmrFor(input.hud, input.zip) : null;
  if (input.hud && hit && hit.row.rents.some((r) => r !== null)) {
    rows.push({
      label: "HUD fair market rent",
      value: BEDROOMS.map((b, i) => `${b} ${hit.row.rents[i] ? usd(hit.row.rents[i]!) : "-"}`).join(
        " · ",
      ),
      detail: `${HUD_SOURCE_LABEL}${input.hud.year ? ` FY${input.hud.year}` : ""} · ${hit.byZip ? `ZIP ${hit.row.zip}` : (input.hud.areaName ?? "area-wide")} · 40th-percentile gross rent`,
    });
  }

  const a = input.area;
  if (a) {
    const detail = `${ACS_SOURCE_LABEL} ${a.year - 4}-${a.year} · ZIP ${a.zip} · whole ZIP, not this property`;
    const add = (label: string, v: string | null) => v && rows.push({ label, value: v, detail });
    add("Area median gross rent", a.medianRent === null ? null : `${usd(a.medianRent)}/mo`);
    add("Area median household income", a.medianIncome === null ? null : usd(a.medianIncome));
    add("Area renter-occupied homes", a.renterShare === null ? null : pct(a.renterShare));
    add("Area vacant homes", a.vacancyRate === null ? null : pct(a.vacancyRate));
  }

  for (const s of RATE_SERIES) {
    const r = input.rates?.find((x) => x.id === s.id);
    if (r?.value === null || r?.value === undefined || !r.date) continue;
    rows.push({
      label: s.label,
      value: `${r.value.toFixed(2)}%`,
      detail: `${FRED_SOURCE_LABEL} · ${r.date} · market benchmark, not a loan quote`,
    });
  }
  return rows;
}
