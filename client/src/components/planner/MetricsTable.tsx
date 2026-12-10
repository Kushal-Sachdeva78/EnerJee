import type { PlanMetrics } from "@shared/model/planner";
import { delta, fmt } from "@/lib/energy";

const ROWS: { label: string; key: keyof PlanMetrics; format: (v: number) => string; higherIsBetter: boolean }[] = [
  { label: "Cost per MWh of demand", key: "costPerMWh", format: fmt.rs, higherIsBetter: false },
  { label: "Annual cost", key: "totalCostCrorePerYear", format: (v) => `₹${fmt.int(v)} crore`, higherIsBetter: false },
  { label: "CO₂ a year", key: "emissionsTonnesPerYear", format: fmt.kt, higherIsBetter: false },
  { label: "Renewable share", key: "renewableSharePct", format: fmt.pct, higherIsBetter: true },
  { label: "Demand met without backup", key: "reliabilityPct", format: (v) => `${v.toFixed(2)}%`, higherIsBetter: true },
  { label: "Solar and wind curtailed", key: "curtailmentPct", format: fmt.pct, higherIsBetter: false },
  { label: "Grid imports", key: "gridImportGWh", format: (v) => `${fmt.int(v)} GWh`, higherIsBetter: false },
  { label: "Peak grid import", key: "peakGridImportMW", format: fmt.mw, higherIsBetter: false },
  { label: "Battery cycles a year", key: "batteryCyclesPerYear", format: (v) => fmt.int(v), higherIsBetter: true },
];

export default function MetricsTable({ optimized, baseline }: { optimized: PlanMetrics; baseline: PlanMetrics }) {
  return (
    <section className="min-w-0">
      <h2 className="text-[17px]">Both plans in full</h2>
      <p className="text-[13px] text-muted-foreground">Both aim for the same annual solar and wind energy; only the optimiser plans when it arrives</p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[520px] text-[15px]">
          <thead>
            <tr className="text-[13px] text-text-secondary">
              <th scope="col" className="pb-2 text-left font-normal">Measure</th>
              <th scope="col" className="pb-2 text-right font-normal">Optimised</th>
              <th scope="col" className="pb-2 text-right font-normal">Rule of thumb</th>
              <th scope="col" className="pb-2 text-right font-normal">Difference</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => {
              const o = optimized[row.key];
              const b = baseline[row.key];
              const d = delta(o, b, row.higherIsBetter);
              const pct = row.key !== "batteryCyclesPerYear" && Math.abs(b) > 1e-9;
              return (
                <tr key={row.key} className="border-t border-hairline">
                  <th scope="row" className="py-2 text-left font-normal">{row.label}</th>
                  <td className="tabular py-2 text-right font-medium">{row.format(o)}</td>
                  <td className="tabular py-2 text-right text-text-secondary">{row.format(b)}</td>
                  <td className={`tabular py-2 text-right ${d.same ? "text-muted-foreground" : d.better ? "text-positive" : "text-destructive"}`}>
                    {d.same ? "none" : pct ? `${d.pct > 0 ? "+" : "−"}${Math.abs(d.pct).toFixed(1)}%` : `${d.diff > 0 ? "+" : "−"}${fmt.int(Math.abs(d.diff))}`}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
