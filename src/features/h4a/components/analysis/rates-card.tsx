import { Percent } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/format";

import { fetchRates, FRED_SOURCE_LABEL, fredConfig, RATE_SERIES } from "../../rates/fred";

/**
 * Market rates from FRED (ADR-075): a reference for the loan's interest-rate assumption.
 * Shows "Not connected" until FRED_API_KEY is set; never fills an input.
 */
export async function RatesCard() {
  const { key, base } = fredConfig();
  const result = key ? await fetchRates({ key, base }) : null;

  let body: React.ReactNode;
  if (!result) {
    body = (
      <p className="text-muted-foreground" data-testid="rates-not-connected">
        Not connected. FRED&apos;s rate data is free: Sam creates an API key at
        fredaccount.stlouisfed.org and it&apos;s added to the hosting settings as FRED_API_KEY.
      </p>
    );
  } else {
    body = (
      <>
        <dl data-testid="rates">
          {RATE_SERIES.map((s) => {
            const r = result.readings.find((x) => x.id === s.id);
            return (
              <div
                key={s.id}
                className="flex flex-wrap justify-between gap-x-3 border-b py-1 last:border-0"
              >
                <dt className="text-muted-foreground">
                  {s.label} <span className="text-xs">({s.note})</span>
                </dt>
                <dd className="text-right font-semibold tabular">
                  {r?.value === null || r?.value === undefined ? "—" : `${r.value.toFixed(2)}%`}
                  {r?.date && (
                    <span className="block text-xs font-normal text-muted-foreground">
                      {formatDate(r.date)}
                    </span>
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
        {result.error && (
          <p className="text-muted-foreground" role="status">
            {result.error}
          </p>
        )}
        <p className="text-xs text-muted-foreground" data-testid="rates-source">
          {FRED_SOURCE_LABEL}. Market benchmarks, not a loan quote: multifamily loans usually price
          as a spread over the 10-year Treasury or SOFR.
        </p>
      </>
    );
  }

  return (
    <Card data-testid="rates-card">
      <CardHeader className="flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2">
          <Percent className="size-4" aria-hidden /> Market rates
        </CardTitle>
        <Badge variant={key ? "success" : "secondary"}>{key ? "Free" : "Not connected"}</Badge>
      </CardHeader>
      <CardContent className="space-y-2 pt-2 text-sm">{body}</CardContent>
    </Card>
  );
}
