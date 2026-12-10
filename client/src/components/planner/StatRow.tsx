import type { PlanMetrics } from "@shared/model/planner";
import { delta, fmt } from "@/lib/energy";
import { Odometer } from "@/components/ui/odometer";
import { cn } from "@/lib/utils";

interface Stat {
  label: string;
  value: number;
  baseline: number;
  format: (v: number) => string;
  /** Rounds the value to the precision shown, so the odometer rolls only when the figure changes. */
  round: (v: number) => number;
  higherIsBetter: boolean;
  key?: boolean;
}

function change(s: Stat) {
  const d = delta(s.value, s.baseline, s.higherIsBetter);
  if (d.same) return { text: "Same as the rule of thumb", tone: "text-muted-foreground" };
  const pct = `${Math.abs(d.pct).toFixed(1)}%`;
  return {
    text: `${pct} ${d.diff > 0 ? "higher" : "lower"} than the rule of thumb`,
    tone: d.better ? "text-positive" : "text-destructive",
  };
}

/** The four figures that sum a plan up; digits roll as the plan re-solves. */
export default function StatRow({ optimized, baseline }: { optimized: PlanMetrics; baseline: PlanMetrics }) {
  const stats: Stat[] = [
    { label: "Cost per MWh", value: optimized.costPerMWh, baseline: baseline.costPerMWh, format: fmt.rs, round: Math.round, higherIsBetter: false, key: true },
    { label: "CO₂ a year", value: optimized.emissionsTonnesPerYear, baseline: baseline.emissionsTonnesPerYear, format: fmt.kt, round: (v) => Math.round(v / 1000) * 1000, higherIsBetter: false },
    { label: "Renewable share", value: optimized.renewableSharePct, baseline: baseline.renewableSharePct, format: fmt.pct, round: (v) => Math.round(v * 10) / 10, higherIsBetter: true },
    { label: "Met without backup", value: optimized.reliabilityPct, baseline: baseline.reliabilityPct, format: (v) => `${v.toFixed(2)}%`, round: (v) => Math.round(v * 100) / 100, higherIsBetter: true },
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-6 xl:grid-cols-4">
      {stats.map((s) => {
        const c = change(s);
        return (
          <div key={s.label} className="min-w-0">
            <dt className="label">{s.label}</dt>
            <dd className={cn("mt-1.5 text-[clamp(26px,2.4vw,36px)] font-light leading-none tracking-[-0.02em]", s.key && "text-primary")} data-figure>
              <Odometer value={s.round(s.value)} format={s.format} />
            </dd>
            <dd className={cn("mt-2 text-[12.5px] leading-5", c.tone)}>{c.text}</dd>
            <dd className="tabular text-[12.5px] leading-5 text-muted-foreground">Rule of thumb: {s.format(s.baseline)}</dd>
          </div>
        );
      })}
    </dl>
  );
}

export function StatRowSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-6 xl:grid-cols-4" aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="space-y-2">
          <div className="h-3 w-24 rounded-sm bg-raised" />
          <div className="h-[34px] w-32 rounded-sm bg-raised" />
          <div className="h-3 w-40 rounded-sm bg-raised" />
        </div>
      ))}
    </div>
  );
}
