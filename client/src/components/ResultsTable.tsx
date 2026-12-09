import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { PlanMetrics } from "@shared/api-types";
import { delta, fmt } from "@/lib/energy";

interface ResultsTableProps {
  optimized: PlanMetrics;
  baseline: PlanMetrics;
}

const ROWS: { label: string; key: keyof PlanMetrics; format: (v: number) => string; higherIsBetter: boolean }[] = [
  { label: "System cost", key: "costPerMWh", format: fmt.rsPerMWh, higherIsBetter: false },
  { label: "Annual cost", key: "totalCostCrorePerYear", format: (v) => `₹${fmt.int(v)} crore`, higherIsBetter: false },
  { label: "CO₂ per year", key: "emissionsTonnesPerYear", format: fmt.kt, higherIsBetter: false },
  { label: "Renewable share", key: "renewableSharePct", format: fmt.pct, higherIsBetter: true },
  { label: "Reliability (no backup)", key: "reliabilityPct", format: (v) => `${v.toFixed(2)}%`, higherIsBetter: true },
  { label: "Solar and wind curtailed", key: "curtailmentPct", format: fmt.pct, higherIsBetter: false },
  { label: "Grid imports", key: "gridImportGWh", format: (v) => `${fmt.int(v)} GWh`, higherIsBetter: false },
  { label: "Peak grid import", key: "peakGridImportMW", format: fmt.mw, higherIsBetter: false },
  { label: "Battery cycles per year", key: "batteryCyclesPerYear", format: (v) => fmt.int(v), higherIsBetter: true },
];

export default function ResultsTable({ optimized, baseline }: ResultsTableProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Side by side</CardTitle>
        <CardDescription>Both plans aim for the same annual solar and wind energy; only the optimiser accounts for when it arrives.</CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Metric</TableHead>
              <TableHead className="text-right">Optimised plan</TableHead>
              <TableHead className="text-right">Rule of thumb</TableHead>
              <TableHead className="text-right">Difference</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {ROWS.map((row) => {
              const o = optimized[row.key];
              const b = baseline[row.key];
              const d = delta(o, b, row.higherIsBetter);
              const showPct = row.key !== "batteryCyclesPerYear" && Math.abs(b) > 1e-9;
              return (
                <TableRow key={row.key}>
                  <TableCell className="font-medium">{row.label}</TableCell>
                  <TableCell className="text-right font-semibold tabular-nums" data-testid={`text-${row.key}-optimized`}>{row.format(o)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground" data-testid={`text-${row.key}-baseline`}>{row.format(b)}</TableCell>
                  <TableCell className={`text-right tabular-nums ${d.same ? "text-muted-foreground" : d.better ? "text-emerald-700" : "text-red-700"}`}>
                    {d.same ? "–" : showPct ? `${d.pct > 0 ? "+" : ""}${d.pct.toFixed(1)}%` : `${d.diff > 0 ? "+" : ""}${fmt.int(d.diff)}`}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
