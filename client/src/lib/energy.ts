// Shared labels, colours and number formats for the planner.

// Stack order (bottom to top) and colours, stepped for the dark panels (#141619). Checked with the
// colour-vision validator in this order: every neighbouring pair stays distinguishable for the
// common colour-blindness types, and every hue clears 3:1 on the panel. Charts still carry a
// legend, a tooltip and a table view, so colour is never the only cue.
export const SOURCES = [
  { key: "hydro", label: "Hydro", color: "#338ced" },
  { key: "solar", label: "Solar", color: "#d28e05" },
  { key: "wind", label: "Wind", color: "#00a888" },
  { key: "grid", label: "Grid import", color: "#e76624" },
  { key: "batteryDischarge", label: "Battery out", color: "#9887ef" },
  { key: "backup", label: "Diesel backup", color: "#eb6263" },
] as const;

export const PLAN_COLORS = {
  optimized: "#ffb224", // amber: the solver's answer
  baseline: "#8b9197",  // grey: the rule of thumb
};

export const CHART = {
  ink: "#f1f2f3",
  muted: "#9aa0a6",
  grid: "#2a2d31",
  zero: "#474b50",
  tooltip: { background: "#1a1c1f", border: "1px solid rgb(255 255 255 / 0.12)", borderRadius: 8, fontSize: 13, color: "#f1f2f3" },
};

const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const one = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1, minimumFractionDigits: 1 });

export const fmt = {
  rs: (v: number) => `₹${inr.format(v)}`,
  rsPerMWh: (v: number) => `₹${inr.format(v)}/MWh`,
  mw: (v: number) => `${inr.format(v)} MW`,
  mwh: (v: number) => `${inr.format(v)} MWh`,
  pct: (v: number) => `${one.format(v)}%`,
  kt: (tonnes: number) => `${inr.format(tonnes / 1000)} kt`,
  int: (v: number) => inr.format(v),
  one: (v: number) => one.format(v),
};

/** Signed change from the comparison plan, and whether it is an improvement. */
export function delta(optimized: number, baseline: number, higherIsBetter: boolean) {
  const diff = optimized - baseline;
  const pct = baseline !== 0 ? (diff / Math.abs(baseline)) * 100 : 0;
  const better = higherIsBetter ? diff > 0 : diff < 0;
  const same = Math.abs(pct) < 0.05;
  return { diff, pct, better, same };
}
