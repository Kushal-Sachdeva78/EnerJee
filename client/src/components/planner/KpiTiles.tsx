import { ArrowDownRight, ArrowUpRight, Factory, IndianRupee, Leaf, Minus, ShieldCheck, type LucideIcon } from "lucide-react";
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
  icon: LucideIcon;
  accent: string;
}

function Tile({ label, value, baseline, format, higherIsBetter, unitHint, testId, icon: TileIcon, accent }: TileProps) {
  const shown = useCountUp(value);
  const d = delta(value, baseline, higherIsBetter);
  const Icon = d.same ? Minus : d.diff > 0 ? ArrowUpRight : ArrowDownRight;
  const tone = d.same ? "text-muted-foreground" : d.better ? "text-emerald-400" : "text-red-400";
  return (
    <Card className="relative overflow-hidden">
      <div className="absolute inset-x-0 top-0 h-px" style={{ background: `linear-gradient(90deg, transparent, ${accent}, transparent)` }} />
      <div className="pointer-events-none absolute -top-16 -right-16 h-40 w-40 rounded-full blur-3xl opacity-20" style={{ background: accent }} />
      <CardContent className="relative p-5 space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">{label}</p>
          <TileIcon className="w-4 h-4" style={{ color: accent }} aria-hidden />
        </div>
        <p className="font-display text-4xl font-semibold tabular-nums leading-none" data-testid={testId}>{format(shown)}</p>
        <p className="text-xs text-muted-foreground">{unitHint}</p>
        <div className="pt-2 border-t border-white/[0.06] space-y-0.5">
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
        higherIsBetter={false} unitHint="New capacity, grid energy, hydro O&M and backup, per MWh of demand" testId="kpi-cost"
        icon={IndianRupee} accent="hsl(38 92% 55%)" />
      <Tile label="CO₂ per year" value={optimized.emissionsTonnesPerYear} baseline={baseline.emissionsTonnesPerYear} format={fmt.kt}
        higherIsBetter={false} unitHint="Grid, diesel backup and life-cycle emissions of renewables" testId="kpi-emissions"
        icon={Factory} accent="hsl(0 80% 66%)" />
      <Tile label="Renewable share" value={optimized.renewableSharePct} baseline={baseline.renewableSharePct} format={fmt.pct}
        higherIsBetter unitHint="Demand met by solar, wind and hydro, after storage losses" testId="kpi-renewable"
        icon={Leaf} accent="hsl(158 64% 48%)" />
      <Tile label="Reliability" value={optimized.reliabilityPct} baseline={baseline.reliabilityPct} format={(v) => `${v.toFixed(2)}%`}
        higherIsBetter unitHint="Demand met without diesel backup" testId="kpi-reliability"
        icon={ShieldCheck} accent="hsl(199 89% 60%)" />
    </div>
  );
}
