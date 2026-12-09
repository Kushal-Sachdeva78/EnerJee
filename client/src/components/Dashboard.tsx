import { Download, Sparkles } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { FrontierResponse, PlanResponse } from "@shared/api-types";
import ResultsTable from "./ResultsTable";
import KpiTiles from "./planner/KpiTiles";
import CapacityPlanChart from "./planner/CapacityPlanChart";
import DispatchChart from "./planner/DispatchChart";
import MarginalValueChart from "./planner/MarginalValueChart";
import FrontierChart from "./planner/FrontierChart";
import MethodCard from "./planner/MethodCard";

function Section({ n, title, children }: { n: string; title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <div className="flex items-center gap-3">
        <span className="font-display text-xs font-semibold tracking-widest text-primary">{n}</span>
        <h3 className="text-sm font-semibold uppercase tracking-[0.18em] text-muted-foreground">{title}</h3>
        <div className="h-px flex-1 bg-gradient-to-r from-white/10 to-transparent" />
      </div>
      {children}
    </section>
  );
}

interface DashboardProps {
  plan?: PlanResponse;
  frontier?: FrontierResponse;
  frontierLoading: boolean;
}

function exportCsv(plan: PlanResponse) {
  const header = "plan,week,time,demand_mw,solar_mw,wind_mw,hydro_mw,grid_mw,battery_out_mw,battery_in_mw,soc_mwh,backup_mw,curtailed_mw,marginal_value_rs_per_mwh";
  const lines = [header];
  for (const key of ["optimized", "baseline"] as const) {
    for (const r of plan.dispatch[key]) {
      lines.push([key, plan.weeks[r.week].id, r.time, r.demand, r.solar, r.wind, r.hydro, r.grid, r.batteryDischarge,
        r.batteryCharge, r.soc, r.backup, r.curtailed, r.marginalValue].map((v) => (typeof v === "number" ? v.toFixed(3) : v)).join(","));
    }
  }
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `enerjee-${plan.region.name.toLowerCase()}-dispatch.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function Dashboard({ plan, frontier, frontierLoading }: DashboardProps) {
  if (!plan) {
    return (
      <div className="flex items-center justify-center h-full min-h-[420px]">
        <Card className="max-w-md">
          <CardContent className="pt-6 text-center space-y-4">
            <div className="w-16 h-16 bg-primary/10 rounded-full flex items-center justify-center mx-auto">
              <Sparkles className="w-8 h-8 text-primary" />
            </div>
            <div>
              <h3 className="text-lg font-semibold mb-2">Ready to plan</h3>
              <p className="text-sm text-muted-foreground">
                Pick a region and press "Run optimisation". The server solves a linear program on a year of real weather and
                compares the result with a rule-of-thumb plan.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">{plan.region.state} · {plan.region.lat.toFixed(2)}°N {plan.region.lon.toFixed(2)}°E</p>
          <h2 className="text-3xl font-semibold">{plan.region.name}: the optimised plan</h2>
        </div>
        <Button variant="outline" size="sm" onClick={() => exportCsv(plan)} data-testid="button-export-csv">
          <Download className="w-4 h-4 mr-2" />Export hourly CSV
        </Button>
      </div>
      <Section n="01" title="Outcome">
        <KpiTiles optimized={plan.metrics.optimized} baseline={plan.metrics.baseline} />
      </Section>
      <Section n="02" title="What to build">
        <CapacityPlanChart optimized={plan.plan.optimized} baseline={plan.plan.baseline} region={plan.region} />
      </Section>
      <Section n="03" title="How it runs">
        <DispatchChart plan={plan} />
      </Section>
      <Section n="04" title="Prices and trade-offs">
        <div className="grid grid-cols-1 2xl:grid-cols-2 gap-6">
          <MarginalValueChart plan={plan} />
          <FrontierChart frontier={frontier} loading={frontierLoading} current={plan.metrics.optimized} baseline={plan.metrics.baseline} />
        </div>
      </Section>
      <Section n="05" title="Details">
        <ResultsTable optimized={plan.metrics.optimized} baseline={plan.metrics.baseline} />
        <MethodCard plan={plan} />
      </Section>
    </div>
  );
}
