// Shared labels, colours and number formats for the planner dashboard.

// Stack order (bottom to top) and colours. This order was checked with a colour-vision
// validator: every neighbouring pair stays distinguishable for common colour-blindness types.
export const SOURCES = [
  { key: "hydro", label: "Hydro", color: "#257de0" },
  { key: "solar", label: "Solar", color: "#f2a600" },
  { key: "wind", label: "Wind", color: "#00b894" },
  { key: "grid", label: "Grid import", color: "#f47230" },
  { key: "batteryDischarge", label: "Battery out", color: "#6a4ce2" },
  { key: "backup", label: "Diesel backup", color: "#ec4647" },
] as const;

export type SourceKey = (typeof SOURCES)[number]["key"];

export const PLAN_COLORS = {
  optimized: "hsl(164 69% 35%)", // the app's primary green
  baseline: "#8a8f98",           // neutral grey for the comparison plan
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
