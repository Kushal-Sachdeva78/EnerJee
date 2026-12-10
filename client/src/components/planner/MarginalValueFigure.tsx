import { useMemo } from "react";
import { LineChart } from "@/components/charts/line-chart";
import { Line } from "@/components/charts/line";
import { Grid } from "@/components/charts/grid";
import { XAxis } from "@/components/charts/x-axis";
import { YAxis } from "@/components/charts/y-axis";
import { ChartTooltip } from "@/components/charts/tooltip";
import type { PlanResult } from "@shared/model/planner";
import { PLAN_COLORS, fmt } from "@/lib/energy";
import Legend from "./Legend";

export default function MarginalValueFigure({ plan, week }: { plan: PlanResult; week: number }) {
  const data = useMemo(() => {
    const opt = plan.dispatch.optimized.filter((r) => r.week === week);
    const base = plan.dispatch.baseline.filter((r) => r.week === week);
    // Clip the diesel-backup hours so the everyday pattern stays readable.
    return opt.map((r, i) => ({
      date: new Date(`${r.timestamp}:00`),
      optimized: Math.min(r.marginalValue, 12000),
      baseline: Math.min(base[i]?.marginalValue ?? 0, 12000),
    }));
  }, [plan, week]);

  return (
    <figure className="min-w-0">
      <figcaption>
        <h2 className="text-[17px]">What one more MWh is worth, hour by hour</h2>
        <p className="text-[13px] text-muted-foreground">
          The dual of each hour's energy balance, in ₹/MWh with CO₂ at {fmt.rs(plan.solver.impliedCarbonPriceRsPerTonne)} a tonne.
          Near zero, the hour has spare clean energy; a jump means the grid limit or an empty battery binds. Values over ₹12,000 are cut off.
        </p>
      </figcaption>
      <div className="mt-3">
        <Legend items={[
          { label: "Optimised (LP dual)", color: PLAN_COLORS.optimized, line: true },
          { label: "Rule of thumb (last source used)", color: PLAN_COLORS.baseline, line: true, dashed: true },
        ]} />
      </div>
      <div className="mt-3">
        <LineChart data={data} aspectRatio="3.2 / 1" margin={{ left: 64, right: 12, top: 12, bottom: 28 }} revealSignature={`${plan.region.name}-${week}`} animationDuration={0}>
          <Grid horizontal />
          <Line dataKey="optimized" stroke={PLAN_COLORS.optimized} strokeWidth={2} />
          <Line dataKey="baseline" stroke={PLAN_COLORS.baseline} strokeWidth={1.5} strokeDasharray="4 3" />
          <YAxis formatValue={(v) => fmt.rs(v)} numTicks={5} />
          <XAxis numTicks={7} />
          <ChartTooltip />
        </LineChart>
      </div>
    </figure>
  );
}
