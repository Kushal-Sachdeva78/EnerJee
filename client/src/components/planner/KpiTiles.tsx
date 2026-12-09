import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import type { PlanMetrics } from "@shared/api-types";
import { delta, fmt } from "@/lib/energy";
import { useCountUp } from "./useCountUp";

interface TileProps {
  label: string;
  value: number;
  baseline: number;
  format: (v: number) => string;
  higherIsBetter: boolean;
  unitHint: string;
  testId: string;
}

function Tile({ label, value, baseline, format, higherIsBetter, unitHint, testId }: TileProps) {
  const shown = useCountUp(value);
  const d = delta(value, baseline, higherIsBetter);
  const Icon = d.same ? Minus : d.diff > 0 ? ArrowUpRight : ArrowDownRight;
  const tone = d.same ? "text-muted-foreground" : d.better ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400";
  return (
    <Card className="overflow-hidden">
      <CardContent className="p-5 space-y-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="text-3xl font-semibold tabular-nums leading-none" data-testid={testId}>{format(shown)}</p>
        <p className="text-xs text-muted-foreground">{unitHint}</p>
        <div className="pt-2 border-t space-y-0.5">
          <p className={`flex items-center gap-1 text-sm font-medium ${tone}`}>
            <Icon className="w-4 h-4" aria-hidden />
            <span className="tabular-nums">{d.same ? "Same as rule of thumb" : `${Math.abs(d.pct).toFixed(1)}% ${d.diff > 0 ? "higher" : "lower"} than rule of thumb`}</span>
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">Rule of thumb: {format(baseline)}</p>
        </div>
      </CardContent>
    </Card>
  );
}

export default function KpiTiles({ optimized, baseline }: { optimized: PlanMetrics; baseline: PlanMetrics }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-4 gap-4">
      <Tile label="System cost" value={optimized.costPerMWh} baseline={baseline.costPerMWh} format={fmt.rsPerMWh}
        higherIsBetter={false} unitHint="New capacity, grid energy, hydro O&M and backup, per MWh of demand" testId="kpi-cost" />
      <Tile label="CO₂ per year" value={optimized.emissionsTonnesPerYear} baseline={baseline.emissionsTonnesPerYear} format={fmt.kt}
        higherIsBetter={false} unitHint="Grid, diesel backup and life-cycle emissions of renewables" testId="kpi-emissions" />
      <Tile label="Renewable share" value={optimized.renewableSharePct} baseline={baseline.renewableSharePct} format={fmt.pct}
        higherIsBetter unitHint="Demand met by solar, wind and hydro, after storage losses" testId="kpi-renewable" />
      <Tile label="Reliability" value={optimized.reliabilityPct} baseline={baseline.reliabilityPct} format={(v) => `${v.toFixed(2)}%`}
        higherIsBetter unitHint="Demand met without diesel backup" testId="kpi-reliability" />
    </div>
  );
}
