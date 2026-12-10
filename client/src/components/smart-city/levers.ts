// The Smart City levers as controls: their ranges, steps and starting values for each region.
// Ranges scale with the region's peak demand so every city gets sensible slider travel. The starting
// values are an example for the page to open on, labelled as such on screen; they are not
// measurements of any city.
import { REGIONS, type Region } from "@shared/model/regions";
import { EV_WINDOWS, isEvTiming, normaliseLevers, type EvTiming, type ScenarioLevers } from "@shared/model/scenario";

const STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];
const niceStep = (max: number) => STEPS.find((s) => s >= max / 150) ?? 1000;
const snap = (v: number, step: number) => Math.round(v / step) * step;

export interface LeverRange { min: number; max: number; step: number }
export interface LeverRanges {
  rooftopSolarMW: LeverRange;
  evMWhPerDay: LeverRange;
  demandResponsePct: LeverRange;
  efficiencyPct: LeverRange;
}

export function leverRanges(region: Pick<Region, "peakDemandMW">): LeverRanges {
  const peak = region.peakDemandMW;
  const roofStep = niceStep(peak);
  const evStep = niceStep(2 * peak);
  return {
    // Up to the city's peak demand in panels: enough to see midday output run past demand and be lost.
    rooftopSolarMW: { min: 0, max: Math.ceil(peak / roofStep) * roofStep, step: roofStep },
    // Up to about a tenth of the city's daily energy.
    evMWhPerDay: { min: 0, max: Math.ceil((2 * peak) / evStep) * evStep, step: evStep },
    demandResponsePct: { min: 0, max: 50, step: 1 },
    efficiencyPct: { min: 0, max: 30, step: 1 },
  };
}

/** The example the page opens on for a region. */
export function exampleLevers(region: Pick<Region, "peakDemandMW">): ScenarioLevers {
  const r = leverRanges(region);
  return {
    rooftopSolarMW: snap(0.15 * region.peakDemandMW, r.rooftopSolarMW.step),
    evMWhPerDay: snap(0.45 * region.peakDemandMW, r.evMWhPerDay.step),
    evTiming: "evening",
    demandResponsePct: 10,
    efficiencyPct: 5,
  };
}

/** Cleans levers (see normaliseLevers), then holds each inside its slider's range, on a step. */
export function fitLevers(levers: Partial<ScenarioLevers>, region: Pick<Region, "peakDemandMW">): ScenarioLevers {
  const r = leverRanges(region);
  const l = normaliseLevers(levers);
  const fit = (v: number, range: LeverRange) => Math.min(range.max, Math.max(range.min, snap(v, range.step)));
  return {
    rooftopSolarMW: fit(l.rooftopSolarMW, r.rooftopSolarMW),
    evMWhPerDay: fit(l.evMWhPerDay, r.evMWhPerDay),
    evTiming: l.evTiming,
    demandResponsePct: fit(l.demandResponsePct, r.demandResponsePct),
    efficiencyPct: fit(l.efficiencyPct, r.efficiencyPct),
  };
}

/** Carries levers to another region: MW and MWh keep their share of peak demand, percentages stay. */
export function carryLevers(levers: ScenarioLevers, from: Pick<Region, "peakDemandMW">, to: Pick<Region, "peakDemandMW">): ScenarioLevers {
  const k = to.peakDemandMW / from.peakDemandMW;
  return fitLevers({ ...levers, rooftopSolarMW: levers.rooftopSolarMW * k, evMWhPerDay: levers.evMWhPerDay * k }, to);
}

export const sameLevers = (a: ScenarioLevers, b: ScenarioLevers) =>
  a.rooftopSolarMW === b.rooftopSolarMW && a.evMWhPerDay === b.evMWhPerDay && a.evTiming === b.evTiming &&
  a.demandResponsePct === b.demandResponsePct && a.efficiencyPct === b.efficiencyPct;

const hh = (h: number) => `${String(h % 24).padStart(2, "0")}:00`;
export const windowText = (w: { from: number; to: number }) => `${hh(w.from)} to ${w.to === 24 ? "midnight" : hh(w.to)}`;

export const EV_TABS: { id: EvTiming; label: string; long: string }[] = (Object.keys(EV_WINDOWS) as EvTiming[]).map((id) => ({
  id,
  label: { evening: "Evening", daytime: "Daytime", overnight: "Overnight" }[id],
  long: `${EV_WINDOWS[id].label}, ${windowText(EV_WINDOWS[id])}`,
}));

/** When the vehicles charge, as words inside a sentence. */
export const EV_PHRASE: Record<EvTiming, string> = {
  evening: "in the evening",
  daytime: "during the working day",
  overnight: "overnight",
};

// ---- The city in the address bar, so a link reopens the same changes ------------------------------

export const DEFAULT_WEIGHT = 0.5;

/** The page opens on Bengaluru while the model has it; otherwise on its first region. */
export function defaultRegion(): Region {
  return REGIONS.find((r) => r.name === "Bengaluru") ?? REGIONS[0];
}

export function findRegion(name: string | null | undefined): Region | undefined {
  if (!name) return undefined;
  return REGIONS.find((r) => r.name.toLowerCase() === name.toLowerCase());
}

const KEYS = { roof: "roof", ev: "ev", evt: "evt", dr: "dr", eff: "eff", w: "w", region: "region" } as const;

export function readCityUrl(search: string): { region: string; levers: ScenarioLevers; weight: number } {
  const p = new URLSearchParams(search);
  const region = findRegion(p.get(KEYS.region)) ?? defaultRegion();
  const num = (k: string) => {
    const s = p.get(k);
    if (s === null || s.trim() === "") return undefined;
    const v = Number(s);
    return Number.isFinite(v) ? v : undefined;
  };
  const given = [KEYS.roof, KEYS.ev, KEYS.evt, KEYS.dr, KEYS.eff].some((k) => p.has(k));
  const evt = p.get(KEYS.evt);
  const levers = given
    ? fitLevers({
      rooftopSolarMW: num(KEYS.roof) ?? 0,
      evMWhPerDay: num(KEYS.ev) ?? 0,
      evTiming: isEvTiming(evt) ? evt : "evening",
      demandResponsePct: num(KEYS.dr) ?? 0,
      efficiencyPct: num(KEYS.eff) ?? 0,
    }, region)
    : exampleLevers(region);
  const w = num(KEYS.w);
  return { region: region.name, levers, weight: w === undefined ? DEFAULT_WEIGHT : Math.min(1, Math.max(0, Math.round(w * 100) / 100)) };
}

/** The search string for a city: empty for the example on the default region at the default weighting. */
export function cityUrl(region: Region, levers: ScenarioLevers, weight: number): string {
  const p = new URLSearchParams();
  const example = sameLevers(levers, exampleLevers(region));
  if (region.name !== defaultRegion().name || !example || weight !== DEFAULT_WEIGHT) p.set(KEYS.region, region.name);
  if (!example) {
    p.set(KEYS.roof, String(levers.rooftopSolarMW));
    p.set(KEYS.ev, String(levers.evMWhPerDay));
    p.set(KEYS.evt, levers.evTiming);
    p.set(KEYS.dr, String(levers.demandResponsePct));
    p.set(KEYS.eff, String(levers.efficiencyPct));
  }
  if (weight !== DEFAULT_WEIGHT) p.set(KEYS.w, weight.toFixed(2));
  const s = p.toString();
  return s ? `?${s}` : "";
}
