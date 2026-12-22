import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/common/page-header";
import { AiSummaryCard } from "@/features/h4a/components/analysis/ai-summary-card";
import { AnalysisWorkbench } from "@/features/h4a/components/analysis/analysis-workbench";
import { CompsPanel } from "@/features/h4a/components/analysis/comps-panel";
import { AreaStatsCard } from "@/features/h4a/components/analysis/area-stats-card";
import { HudRentCard } from "@/features/h4a/components/analysis/hud-rent-card";
import { RatesCard } from "@/features/h4a/components/analysis/rates-card";
import { aiSummaryAdapter } from "@/features/h4a/ai/summary";
import { PropertyDataPanel } from "@/features/h4a/components/analysis/property-data-panel";
import { getDataApiState, getPropertyPulls } from "@/features/h4a/server/property-data-queries";
import { getAnalysisData } from "@/features/h4a/server/analysis";
import { areaFlagContext } from "@/features/h4a/server/area-context";
import { getCompSuggestions } from "@/features/h4a/server/comp-suggestions";
import { getRealEstateContext } from "@/features/h4a/server/context";

export const metadata: Metadata = { title: "Deal analysis" };

export default async function AnalysisPage({
  params,
  searchParams,
}: PageProps<"/w/[slug]/properties/[id]/analysis">) {
  const { slug, id } = await params;
  const sp = await searchParams;
  const { workspace } = await getRealEstateContext(slug);
  const data = await getAnalysisData(workspace.id, id);
  if (!data) notFound();

  const requested = typeof sp.scenario === "string" ? sp.scenario : null;
  const initialScenarioId =
    requested && data.scenarios.some((s) => s.id === requested)
      ? requested
      : requested === null && data.scenarios.length
        ? data.scenarios[0].id
        : null;
  const p = data.property;
  const [dataState, pulls, suggestions, area] = await Promise.all([
    getDataApiState(workspace.id),
    getPropertyPulls(workspace.id, p.id),
    getCompSuggestions(workspace.id, p.id),
    areaFlagContext(p.zip),
  ]);
  const ai = aiSummaryAdapter();

  return (
    <>
      <PageHeader
        back={{ href: `/w/${slug}/properties/${p.id}`, label: p.name ?? p.address }}
        title="Deal analysis"
        description={[p.address, p.city, p.zip].filter(Boolean).join(", ")}
      />
      <div className="space-y-5">
        <AnalysisWorkbench
          // Remount whenever the saved data changes so the form always matches the server.
          key={`${initialScenarioId ?? "new"}:${data.scenarios.map((s) => s.updatedAt).join(",")}`}
          propertyId={p.id}
          prefill={data.prefill}
          scenarios={data.scenarios}
          initialScenarioId={initialScenarioId}
          flagContext={{
            saleCompMedianPricePerUnit: data.compStats.saleMedianPricePerUnit,
            saleCompCount: data.compStats.saleCount,
            verificationStatus: data.listing?.verificationStatus ?? null,
            ...area,
          }}
        />
        <div className="grid gap-5 lg:grid-cols-2">
          <CompsPanel
            propertyId={p.id}
            comps={data.comps}
            stats={data.compStats}
            suggestions={suggestions}
          />
          <div className="space-y-5">
            <AiSummaryCard
              connected={ai.connected}
              propertyId={p.id}
              scenarioId={initialScenarioId}
            />
            <PropertyDataPanel
              propertyId={p.id}
              state={dataState}
              pulls={pulls}
              owner={
                p.owner
                  ? { kind: "contact", id: p.owner.id, name: p.owner.full_name ?? "Owner" }
                  : p.owner_company
                    ? { kind: "company", id: p.owner_company.id, name: p.owner_company.name }
                    : null
              }
            />
            <HudRentCard zip={p.zip} county={p.county} />
            <AreaStatsCard zip={p.zip} />
            <RatesCard />
          </div>
        </div>
      </div>
    </>
  );
}
