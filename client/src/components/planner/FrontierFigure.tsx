import { CartesianGrid, ComposedChart, Line, ResponsiveContainer, Scatter, Symbols, Tooltip, XAxis, YAxis } from "recharts";
import type { PlanMetrics } from "@shared/model/planner";
import type { FrontierResult } from "@/lib/solver";
import { CHART, PLAN_COLORS, fmt } from "@/lib/energy";
import Legend from "./Legend";

interface Props {
  frontier: FrontierResult | null;
  current: PlanMetrics;
  baseline: PlanMetrics;
  carbonPrice: number;
}

interface Point { emissions: number; cost: number; label: string; carbon?: number }

/** A plotted point with its name as an SVG title: recharts marks each point role="img", which needs a text alternative. */
function titled(title: string, type: "circle" | "diamond") {
  return function TitledPoint(p: { cx?: number; cy?: number; size?: number; fill?: string }) {
    return (
      <>
        <title>{title}</title>
        <Symbols cx={p.cx} cy={p.cy} size={p.size ?? 64} type={type} fill={p.fill} />
      </>
    );
  };
}

function FrontierTooltip({ active, payload }: { active?: boolean; payload?: { payload: Point }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="tabular rounded-lg border border-hairline-strong bg-[#1a1c1f] px-3 py-2 text-[13px] shadow-xl">
      <p className="font-medium">{p.label}</p>
      <p>{fmt.rsPerMWh(p.cost)}, {fmt.kt(p.emissions * 1000)} CO₂ a year</p>
      {p.carbon !== undefined && <p className="text-muted-foreground">Carbon priced at {fmt.rs(p.carbon)} a tonne</p>}
    </div>
  );
}

export default function FrontierFigure({ frontier, current, baseline, carbonPrice }: Props) {
  const curve: Point[] = (frontier?.points ?? []).map((p) => ({
    emissions: p.emissionsTonnesPerYear / 1000, cost: p.costPerMWh, carbon: p.impliedCarbonPriceRsPerTonne,
    label: `Optimal at ${fmt.rs(p.impliedCarbonPriceRsPerTonne)}/t`,
  }));
  const here: Point[] = [{ emissions: current.emissionsTonnesPerYear / 1000, cost: current.costPerMWh, label: "This plan", carbon: carbonPrice }];
  const rule: Point[] = [{ emissions: baseline.emissionsTonnesPerYear / 1000, cost: baseline.costPerMWh, label: "Rule of thumb" }];

  return (
    <figure className="min-w-0">
      <figcaption>
        <h2 className="text-[17px]">The price of cutting CO₂</h2>
        <p className="text-[13px] text-muted-foreground">
          Each point is a separate optimisation; moving left costs more per MWh. Nothing below the curve is possible.
        </p>
      </figcaption>
      <div className="mt-3">
        <Legend items={[
          { label: "Optimal plans", color: PLAN_COLORS.optimized, line: true },
          { label: "This plan", color: CHART.ink },
          { label: "Rule of thumb", color: PLAN_COLORS.baseline },
        ]} />
      </div>
      <div className="relative mt-3 h-[280px]">
        {!frontier && (
          <div className="absolute inset-0 z-10 flex items-center justify-center text-[13px] text-muted-foreground" role="status">
            Solving eight optimisations…
          </div>
        )}
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart margin={{ top: 8, right: 12, left: 4, bottom: 18 }}>
            <CartesianGrid stroke={CHART.grid} />
            <XAxis type="number" dataKey="emissions" domain={["auto", "auto"]} tickLine={false} axisLine={false}
              tick={{ fontSize: 12, fill: CHART.muted }} tickFormatter={(v: number) => `${fmt.int(v)} kt`}
              label={{ value: "CO₂ per year", position: "insideBottom", offset: -12, fontSize: 12, fill: CHART.muted }} />
            <YAxis type="number" dataKey="cost" domain={["auto", "auto"]} tickLine={false} axisLine={false} width={64}
              tick={{ fontSize: 12, fill: CHART.muted }} tickFormatter={(v: number) => fmt.rs(v)} />
            <Tooltip content={<FrontierTooltip />} cursor={false} />
            <Line data={curve} dataKey="cost" type="monotone" stroke={PLAN_COLORS.optimized} strokeWidth={2}
              dot={{ r: 3, fill: PLAN_COLORS.optimized, stroke: "#141619", strokeWidth: 1.5 }} isAnimationActive={false} />
            <Scatter data={rule} dataKey="cost" fill={PLAN_COLORS.baseline} shape={titled("Rule of thumb", "circle")} isAnimationActive={false} />
            <Scatter data={here} dataKey="cost" fill={CHART.ink} shape={titled("This plan", "diamond")} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
