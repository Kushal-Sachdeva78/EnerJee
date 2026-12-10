// The Methods page's data. Two files are written by scripts/build-methods-data.ts from the model's
// own functions: data/methods/models.json (the PV and wind models on a grid, each region's weather
// as the models see it, the rule of thumb worked through) and data/methods/tests.json (one recorded
// `vitest run`). The national demand profile, data/site/demand.json, and each region's trend in
// data/site/regions.json come from the site's data build. The page only looks values up.
import { useEffect, useState } from "react";
import { REGIONS } from "@shared/model/regions";
import type { RegionSummary } from "@/lib/site-data";
import { REGION_VIEWS, type CameraView } from "@/components/map/map-style";

export interface Grid { start: number; step: number; n: number }

export interface PvRegion {
  brightHours: number;
  /** Cell temperature in hours with at least `pv.brightWm2` of sunlight; null where there were none. */
  brightCellC: { p10: number; p50: number; p90: number; max: number } | null;
  clippedHours: number;
  maxGhi: number;
  annualCF: number;
}

export interface WindRegion {
  meanHubMS: number;
  maxHubMS: number;
  /** Share of the year's hours in each 1 m/s bin of hub-height speed; the last bin is 20 m/s and above. */
  hourShare: number[];
  regimeShare: { below: number; ramp: number; rated: number; cutOut: number };
  annualCF: number;
}

export type FlowKey = "demand" | "hydro" | "solar" | "wind" | "grid" | "batteryDischarge" | "backup" | "batteryCharge" | "curtailed";
export type Flows = Record<FlowKey, number[]>;

export interface MetricsLite {
  costPerMWh: number; emissionsKt: number; renewableSharePct: number; curtailmentPct: number; gridImportGWh: number; reliabilityPct: number;
}

export interface RuleRegion {
  annualCF: { solar: number; wind: number };
  annualisedRsPerMW: { solar: number; wind: number };
  lcoeRsPerMWh: { solar: number | null; wind: number | null };
  order: ("solar" | "wind")[];
  existingMWh: number;
  targetMWh: number;
  gapMWh: number;
  builtMWh: number;
  unmetMWh: number;
  built: { solarMW: number; windMW: number };
  limits: { solarMW: number; windMW: number };
  optimizedBuild: { solarMW: number; windMW: number; batteryMWh: number; batteryMW: number };
  metrics: { optimized: MetricsLite; baseline: MetricsLite };
  averageDay: { optimized: Flows; baseline: Flows };
}

export interface MethodsData {
  year: number;
  regions: string[];
  source: string;
  horizon: { weeks: { id: string; label: string; startDay: number; startISO: string }[]; modelledHours: number; hourWeight: number; hoursInYear: number };
  pv: {
    noctC: number; tempCoeff: number; systemLosses: number; inverterLoadingRatio: number; cellRisePerWm2: number; brightWm2: number;
    ghi: number[]; cellC: number[]; out: number[][]; tempFactor: number[]; clipGhi: number[];
    regions: Record<string, PvRegion>;
  };
  wind: {
    cutInMS: number; ratedMS: number; cutOutMS: number; losses: number; shearExponent: number; hubHeightM: number;
    measuredAtM: number; shear: number; hubMS: Grid; out: number[];
    regions: Record<string, WindRegion>;
  };
  ruleOfThumb: { costWeight: number; regions: Record<string, RuleRegion> };
}

export interface TestGroup {
  suite: string;
  title: string;
  file: string;
  perRegion: boolean;
  results: { region: string | null; status: string }[];
}

export interface TestsData {
  runner: string; command: string; ranAt: string;
  total: number; passed: number; failed: number; skipped: number;
  files: { path: string; tests: number; passed: number }[];
  groups: TestGroup[];
}

/** The all-India hourly demand profile (data/site/demand.json). */
export interface DemandProfile {
  source: string;
  citation: string;
  year: number;
  /** Mean demand at each hour of the day, normalised so the 24 values average 1. */
  averageDay: number[];
  monthlyMean: number[];
  weekday: number[];
  peakGW: number;
  peakAt: string;
  minGW: number;
  meanGW: number;
  annualTWh: number;
  filledHours: number;
  fillMethod: string;
}

export interface Trend { years: number[]; solarCF: number[]; windCF: number[] }

const cache = new Map<string, Promise<unknown>>();

/**
 * Fetches a JSON file once per page load. Resolves null when the file is missing or not what it
 * should be (the dev server answers a missing file with the app's HTML, so parsing is checked too).
 */
function loadJson<T>(path: string, valid: (d: unknown) => boolean): Promise<T | null> {
  let p = cache.get(path) as Promise<T | null> | undefined;
  if (!p) {
    p = fetch(`${import.meta.env.BASE_URL}${path}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => (d && valid(d) ? (d as T) : null))
      .catch(() => null);
    cache.set(path, p);
  }
  return p;
}

function useJson<T>(path: string, valid: (d: unknown) => boolean): T | null | undefined {
  const [data, setData] = useState<T | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    loadJson<T>(path, valid).then((d) => { if (live) setData(d); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);
  return data;
}

const isObj = (d: unknown): d is Record<string, unknown> => typeof d === "object" && d !== null;
const nums = (a: unknown, n?: number) => Array.isArray(a) && (n === undefined || a.length === n) && a.every((v) => typeof v === "number" && Number.isFinite(v));

/** undefined while loading, null when missing. */
export const useMethodsData = () =>
  useJson<MethodsData>("data/methods/models.json", (d) => isObj(d) && typeof d.year === "number" && isObj(d.pv) && isObj(d.wind));

export const useTestsData = () =>
  useJson<TestsData>("data/methods/tests.json", (d) => isObj(d) && typeof d.total === "number" && Array.isArray(d.groups));

export const useDemandProfile = () =>
  useJson<DemandProfile>("data/site/demand.json", (d) =>
    isObj(d) && nums(d.averageDay, 24) && nums(d.monthlyMean, 12) && typeof d.peakGW === "number" && typeof d.meanGW === "number");

/** A region's year-by-year capacity factors, when the site data carries them. */
export function trendOf(r: RegionSummary | undefined): Trend | null {
  const t = (r as unknown as { trend?: unknown } | undefined)?.trend;
  if (!isObj(t) || !nums(t.years) || !nums(t.solarCF) || !nums(t.windCF)) return null;
  const years = t.years as number[];
  if (years.length < 2 || (t.solarCF as number[]).length !== years.length || (t.windCF as number[]).length !== years.length) return null;
  return { years, solarCF: t.solarCF as number[], windCF: t.windCF as number[] };
}

/** The regions in the model's own order (shared/model/regions.ts), kept to those a data file covers. */
export function regionsIn(record: Record<string, unknown> | undefined): string[] {
  if (!record) return [];
  return REGIONS.map((r) => r.name).filter((n) => n in record);
}

/** Where the map's camera stands for a region; regions without a framed view get one from their coordinates. */
export function viewFor(name: string): CameraView | null {
  const v = REGION_VIEWS[name];
  if (v) return v;
  const r = REGIONS.find((x) => x.name === name);
  return r ? { center: [r.lon, r.lat], zoom: 9.6, pitch: 60, bearing: 0 } : null;
}

/** The name of the region that maximises `score`, from those listed. */
export function argmax(names: string[], score: (name: string) => number): string | undefined {
  let best: string | undefined;
  let top = -Infinity;
  for (const n of names) {
    const s = score(n);
    if (Number.isFinite(s) && s > top) { top = s; best = n; }
  }
  return best;
}

export const gridValue = (g: Grid, i: number) => Math.round((g.start + i * g.step) * 1e6) / 1e6;
export const gridIndex = (g: Grid, v: number) => Math.max(0, Math.min(g.n - 1, Math.round((v - g.start) / g.step)));

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "Winter (9-15 Jan)" -> { name: "Winter", dates: "9–15 Jan" }. */
export function splitWeekLabel(label: string) {
  const m = /^(.*?) \((.*)\)$/.exec(label);
  return m ? { name: m[1], dates: m[2].replace("-", "–") } : { name: label, dates: "" };
}

export const pct = (v: number, d = 1) => `${(100 * v).toFixed(d)}%`;
/** Small counts in words, as they read in a sentence; larger ones as figures. */
export const spell = (n: number) => ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"][n] ?? String(n);
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;
