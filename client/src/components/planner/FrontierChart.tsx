import { CartesianGrid, ComposedChart, Line, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from "recharts";
import { Loader2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { FrontierResponse, PlanMetrics } from "@shared/api-types";
import { PLAN_COLORS, fmt } from "@/lib/energy";
import SeriesLegend from "./SeriesLegend";

interface Props {
  frontier?: FrontierResponse;
  loading: boolean;
  current: PlanMetrics;
  baseline: PlanMetrics;
}

function FrontierTooltip({ active, payload }: any) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
      <p className="font-medium mb-1">{p.label}</p>
      <p>{fmt.rsPerMWh(p.cost)}</p>
      <p>{fmt.kt(p.emissions * 1000)} CO₂ per year</p>
      {p.carbon !== undefined && <p className="text-muted-foreground">Carbon price {fmt.rs(p.carbon)}/t</p>}
    </div>
  );
}

export default function FrontierChart({ frontier, loading, current, baseline }: Props) {
  const curve = (frontier?.points ?? []).map((p) => ({
    emissions: p.emissionsTonnesPerYear / 1000, cost: p.costPerMWh, carbon: p.impliedCarbonPriceRsPerTonne,
    label: `Slider ${p.costWeight.toFixed(2)}`,
  }));
  const here = [{ emissions: current.emissionsTonnesPerYear / 1000, cost: current.costPerMWh, label: "This plan" }];
  const rule = [{ emissions: baseline.emissionsTonnesPerYear / 1000, cost: baseline.costPerMWh, label: "Rule of thumb" }];

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>The cost of cutting carbon</CardTitle>
        <CardDescription>
          Each point on the curve is a fresh optimisation at one slider position. Below and left of the curve is impossible;
          anything above it, like the rule of thumb, wastes money or carbon.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <SeriesLegend items={[
          { label: "Optimal trade-off", color: PLAN_COLORS.optimized, line: true },
          { label: "This plan", color: "hsl(220 8% 15%)" },
          { label: "Rule of thumb", color: PLAN_COLORS.baseline },
        ]} />
        <div className="h-[280px] relative">
          {loading && (
            <div className="absolute inset-0 z-10 flex items-center justify-center gap-2 text-sm text-muted-foreground bg-card/70">
              <Loader2 className="w-4 h-4 animate-spin" /> Solving 8 linear programs…
            </div>
          )}
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart margin={{ top: 8, right: 16, left: 8, bottom: 20 }}>
              <CartesianGrid stroke="hsl(220 6% 88%)" />
              <XAxis type="number" dataKey="emissions" domain={["auto", "auto"]} tickLine={false} axisLine={false}
                tick={{ fontSize: 11, fill: "hsl(220 6% 35%)" }} tickFormatter={(v: number) => `${fmt.int(v)} kt`}
                label={{ value: "CO₂ per year", position: "insideBottom", offset: -12, fontSize: 11, fill: "hsl(220 6% 35%)" }} />
              <YAxis type="number" dataKey="cost" domain={["auto", "auto"]} tickLine={false} axisLine={false} width={84}
                tick={{ fontSize: 11, fill: "hsl(220 6% 35%)" }} tickFormatter={(v: number) => fmt.rsPerMWh(v)} />
              <Tooltip content={<FrontierTooltip />} />
              <Line data={curve} dataKey="cost" type="monotone" stroke={PLAN_COLORS.optimized} strokeWidth={2}
                dot={{ r: 4, fill: PLAN_COLORS.optimized, stroke: "#fff", strokeWidth: 2 }} isAnimationActive={false} />
              <Scatter data={rule} dataKey="cost" fill={PLAN_COLORS.baseline} shape="circle" />
              <Scatter data={here} dataKey="cost" fill="hsl(220 8% 15%)" shape="diamond" />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}
