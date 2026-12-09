import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { PlanCapacity, PlanRegion } from "@shared/api-types";
import { CHART, PLAN_COLORS, fmt } from "@/lib/energy";
import SeriesLegend from "./SeriesLegend";

interface Props { optimized: PlanCapacity; baseline: PlanCapacity; region: PlanRegion }

export default function CapacityPlanChart({ optimized, baseline, region }: Props) {
  const data = [
    { name: "New solar (MW)", optimized: optimized.newSolarMW, baseline: baseline.newSolarMW },
    { name: "New wind (MW)", optimized: optimized.newWindMW, baseline: baseline.newWindMW },
    { name: "Battery (MWh)", optimized: optimized.batteryMWh, baseline: baseline.batteryMWh },
  ];
  const duration = optimized.batteryMW > 0 ? optimized.batteryMWh / optimized.batteryMW : 0;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>What to build</CardTitle>
        <CardDescription>
          New capacity on top of today's {fmt.mw(region.existing.solarMW)} solar, {fmt.mw(region.existing.windMW)} wind
          {region.existing.hydroMW > 0 ? ` and ${fmt.mw(region.existing.hydroMW)} hydro` : ""}.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <SeriesLegend items={[
          { label: "Optimised plan", color: PLAN_COLORS.optimized },
          { label: "Rule of thumb", color: PLAN_COLORS.baseline },
        ]} />
        <div className="h-[240px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 22, right: 8, left: 8, bottom: 0 }} barGap={4} barCategoryGap="28%">
              <CartesianGrid vertical={false} stroke={CHART.grid} />
              <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: CHART.muted }} />
              <YAxis tickLine={false} axisLine={false} width={56} tick={{ fontSize: 11, fill: CHART.muted }} tickFormatter={(v: number) => fmt.int(v)} />
              <Tooltip cursor={{ fill: "hsl(210 40% 98% / 0.04)" }} contentStyle={{ background: "hsl(222 28% 9%)", border: "1px solid hsl(220 18% 16%)", borderRadius: 8 }} formatter={(v: number, name: string) => [fmt.int(v), name === "optimized" ? "Optimised plan" : "Rule of thumb"]} />
              <Bar dataKey="optimized" fill={PLAN_COLORS.optimized} radius={[4, 4, 0, 0]} maxBarSize={56} animationDuration={700}>
                <LabelList dataKey="optimized" position="top" formatter={(v: number) => fmt.int(v)} style={{ fontSize: 11, fill: CHART.ink }} />
              </Bar>
              <Bar dataKey="baseline" fill={PLAN_COLORS.baseline} radius={[4, 4, 0, 0]} maxBarSize={56} animationDuration={700}>
                <LabelList dataKey="baseline" position="top" formatter={(v: number) => fmt.int(v)} style={{ fontSize: 11, fill: CHART.muted }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="text-xs text-muted-foreground">
          {optimized.batteryMWh > 1
            ? `The battery is ${fmt.mw(optimized.batteryMW)} for ${duration.toFixed(1)} hours. The rule of thumb ranks technologies by levelised cost alone, which gives storage no value, so it never builds any.`
            : "The optimiser chose no battery at this setting."}
        </p>
      </CardContent>
    </Card>
  );
}
