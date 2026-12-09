import { useMemo, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LineChart } from "@/components/charts/line-chart";
import { Line } from "@/components/charts/line";
import { Grid } from "@/components/charts/grid";
import { XAxis } from "@/components/charts/x-axis";
import { YAxis } from "@/components/charts/y-axis";
import { ChartTooltip } from "@/components/charts/tooltip";
import type { PlanResponse } from "@shared/api-types";
import { PLAN_COLORS, fmt } from "@/lib/energy";
import SeriesLegend from "./SeriesLegend";

// The representative weeks start on these days of 2023 (see server/model/profiles.ts).
const WEEK_START = ["2023-01-09", "2023-04-10", "2023-07-10", "2023-10-09"];

export default function MarginalValueChart({ plan }: { plan: PlanResponse }) {
  const [week, setWeek] = useState(0);
  const data = useMemo(() => {
    const start = new Date(`${WEEK_START[week]}T00:00:00`);
    const opt = plan.dispatch.optimized.filter((r) => r.week === week);
    const base = plan.dispatch.baseline.filter((r) => r.week === week);
    // Clip the diesel-backup spikes so the everyday price pattern stays readable.
    return opt.map((r, i) => ({
      date: new Date(start.getTime() + i * 3600_000),
      optimized: Math.min(r.marginalValue, 12000),
      baseline: Math.min(base[i]?.marginalValue ?? 0, 12000),
    }));
  }, [plan, week]);

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>What one more MWh is worth</CardTitle>
            <CardDescription>
              Dual value of each hour's energy-balance constraint, in ₹/MWh including the slider's carbon price
              ({fmt.rs(plan.solver.impliedCarbonPriceRsPerTonne)}/t CO₂). Values above ₹12,000 are clipped.
            </CardDescription>
          </div>
          <div className="flex gap-1 text-xs" role="tablist" aria-label="Week">
            {plan.weeks.map((w, i) => (
              <button key={w.id} role="tab" aria-selected={week === i} onClick={() => setWeek(i)}
                className={`rounded-full px-2.5 py-1 border ${week === i ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"}`}>
                {w.label.split(" (")[0]}
              </button>
            ))}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <SeriesLegend items={[
          { label: "Optimised plan (LP dual)", color: PLAN_COLORS.optimized, line: true },
          { label: "Rule of thumb (cost of the last source used)", color: PLAN_COLORS.baseline, line: true, dashed: true },
        ]} />
        <div>
          <LineChart data={data} aspectRatio="2.4 / 1" margin={{ left: 64, right: 12, top: 12, bottom: 28 }} revealSignature={`${week}`}>
            <Grid horizontal />
            <Line dataKey="optimized" stroke={PLAN_COLORS.optimized} strokeWidth={2} />
            <Line dataKey="baseline" stroke={PLAN_COLORS.baseline} strokeWidth={1.5} strokeDasharray="4 3" />
            <YAxis formatValue={(v) => fmt.rs(v)} numTicks={5} />
            <XAxis numTicks={7} />
            <ChartTooltip />
          </LineChart>
        </div>
        <p className="text-xs text-muted-foreground">
          Where the optimised line sits near zero, the hour has spare clean energy; where it jumps, the plan is bound by the grid
          import limit or an empty battery. The rule of thumb pays the full grid tariff for every evening peak.
        </p>
      </CardContent>
    </Card>
  );
}
