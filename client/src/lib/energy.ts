// Shared labels, colours and number formats for the planner dashboard.

// Stack order (bottom to top) and colours, stepped for the dark surface. The order was checked
// with a colour-vision validator: every neighbouring pair stays distinguishable for common
// colour-blindness types and every colour clears 3:1 contrast against the cards.
export const SOURCES = [
  { key: "hydro", label: "Hydro", color: "#338ced" },
  { key: "solar", label: "Solar", color: "#d28e05" },
  { key: "wind", label: "Wind", color: "#00a888" },
  { key: "grid", label: "Grid import", color: "#e76624" },
  { key: "batteryDischarge", label: "Battery out", color: "#9887ef" },
  { key: "backup", label: "Diesel backup", color: "#eb6263" },
] as const;

export type SourceKey = (typeof SOURCES)[number]["key"];

export const PLAN_COLORS = {
  optimized: "hsl(158 64% 48%)", // the app's primary green
  baseline: "hsl(218 12% 58%)",  // neutral grey for the comparison plan
};

// Inks for axes, grid lines and reference marks on the dark cards.
export const CHART = {
  ink: "hsl(210 20% 96%)",
  muted: "hsl(218 12% 66%)",
  grid: "hsl(220 18% 18%)",
  zero: "hsl(220 14% 34%)",
};

export const TECHNOLOGIES = [
  { value: "solar", label: "Solar PV", hint: "Rs 4.0 crore/MW, 25 years" },
  { value: "wind", label: "Onshore wind", hint: "Rs 6.5 crore/MW, 25 years" },
  { value: "storage", label: "Battery storage", hint: "Rs 1.0 crore/MWh + 0.6 crore/MW, 88% round trip" },
] as const;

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
