// Smart City scenarios: a city that uses power differently, written as a new hourly demand series
// for the same linear program the planner solves.
//
// Every lever is an input the user sets, in physical units. The levers change only `demandMW`; the
// weather, costs, limits and existing plants are the planner's own. They apply in this order, to
// every modelled hour t (hours are local solar time, like the rest of the model):
//
//   1. efficiency        d1(t) = (1 - e) d(t)                     e = efficiency share
//   2. demand response   r of each day's 18:00-23:00 demand moves, spread evenly, to 10:00-16:00
//                        of the same day, so each day's energy is unchanged
//   3. EV charging       V MWh a day, spread evenly over the chosen hours of every modelled day
//   4. rooftop solar     R MW x solarCF(t) is used inside the buildings first
//
//   d'(t) = max(0, d1(t) + shift(t) + ev(t) - R solarCF(t))
//
// Rooftop output beyond the demand in its own hour has nowhere to go (the model has no export), so
// it is counted as lost and reported, never subtracted twice.

import type { PlanningInputs } from "./types";

export type EvTiming = "evening" | "daytime" | "overnight";

export interface ScenarioLevers {
  /** Rooftop solar on the city's roofs, MW of panels. Behind the meter. */
  rooftopSolarMW: number;
  /** Electric vehicle charging, MWh drawn from the wires each day. */
  evMWhPerDay: number;
  /** When the vehicles charge. */
  evTiming: EvTiming;
  /** Share of each day's evening-peak demand moved to the middle of the same day, %. */
  demandResponsePct: number;
  /** Cut in all of today's demand, %. */
  efficiencyPct: number;
}

/** A window of hours of the day, local solar time: from `from` up to, not including, `to`. */
export interface HourWindow { from: number; to: number }

export const EV_WINDOWS: Record<EvTiming, HourWindow & { label: string }> = {
  evening: { from: 18, to: 24, label: "Evening at home" },
  daytime: { from: 9, to: 17, label: "Daytime at work" },
  overnight: { from: 0, to: 6, label: "Overnight" },
};

/** Demand response takes from the evening peak and gives to the middle of the day. These are the
 *  hours the model's time-of-day grid tariff charges most (18-23 h) and least (10-16 h). */
export const DEMAND_RESPONSE: { from: HourWindow; to: HourWindow } = {
  from: { from: 18, to: 23 },
  to: { from: 10, to: 16 },
};

export const NO_CHANGE: ScenarioLevers = {
  rooftopSolarMW: 0,
  evMWhPerDay: 0,
  evTiming: "evening",
  demandResponsePct: 0,
  efficiencyPct: 0,
};

const inWindow = (hour: number, w: HourWindow) => hour >= w.from && hour < w.to;
const finite = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** Whether a value names one of the timings (own keys only: "toString" or "__proto__" do not count). */
export const isEvTiming = (v: unknown): v is EvTiming =>
  typeof v === "string" && Object.prototype.hasOwnProperty.call(EV_WINDOWS, v);

/** Clears anything a lever cannot be: negatives, shares above 100%, unknown timings. */
export function normaliseLevers(levers: Partial<ScenarioLevers>): ScenarioLevers {
  const timing = isEvTiming(levers.evTiming) ? levers.evTiming : "evening";
  return {
    rooftopSolarMW: Math.max(0, finite(levers.rooftopSolarMW)),
    evMWhPerDay: Math.max(0, finite(levers.evMWhPerDay)),
    evTiming: timing,
    demandResponsePct: Math.min(100, Math.max(0, finite(levers.demandResponsePct))),
    efficiencyPct: Math.min(100, Math.max(0, finite(levers.efficiencyPct))),
  };
}

/** Hour indices of each modelled day, in order of first appearance. */
export function modelledDays(dayKey: number[]): number[][] {
  const days = new Map<number, number[]>();
  dayKey.forEach((d, t) => {
    let list = days.get(d);
    if (!list) days.set(d, (list = []));
    list.push(t);
  });
  return [...days.values()];
}

/** Each modelled day's total energy, MWh (one entry per day, in the order of `modelledDays`). */
export function dailyEnergy(demandMW: number[], dayKey: number[]): number[] {
  return modelledDays(dayKey).map((hours) => hours.reduce((s, t) => s + demandMW[t], 0));
}

// ---- The four steps, each pure, each returning a new series --------------------------------------

/** Step 1: every hour of demand falls by `pct` percent. */
export function cutDemand(demandMW: number[], pct: number): number[] {
  if (pct <= 0) return demandMW.slice();
  const keep = 1 - Math.min(100, pct) / 100;
  return demandMW.map((d) => d * keep);
}

/**
 * Step 2: moves `pct` percent of each day's evening-peak demand to the middle of the same day,
 * spread evenly over those hours. Returns the change per hour (negative in the evening, positive at
 * midday); each day's changes sum to zero. A day missing either window is left alone.
 */
export function eveningShift(demandMW: number[], hourOfDay: number[], dayKey: number[], pct: number): number[] {
  const shift = new Array<number>(demandMW.length).fill(0);
  if (pct <= 0) return shift;
  const share = Math.min(100, pct) / 100;
  for (const hours of modelledDays(dayKey)) {
    const evening = hours.filter((t) => inWindow(hourOfDay[t], DEMAND_RESPONSE.from));
    const midday = hours.filter((t) => inWindow(hourOfDay[t], DEMAND_RESPONSE.to));
    if (!evening.length || !midday.length) continue;
    let moved = 0;
    for (const t of evening) {
      const take = share * demandMW[t];
      shift[t] -= take;
      moved += take;
    }
    const each = moved / midday.length;
    for (const t of midday) shift[t] += each;
  }
  return shift;
}

/** Step 3: `mwhPerDay` of charging spread evenly over the window's hours of every modelled day. */
export function evCharging(hourOfDay: number[], dayKey: number[], mwhPerDay: number, timing: EvTiming): number[] {
  const ev = new Array<number>(hourOfDay.length).fill(0);
  if (mwhPerDay <= 0) return ev;
  const window = EV_WINDOWS[timing];
  for (const hours of modelledDays(dayKey)) {
    const charging = hours.filter((t) => inWindow(hourOfDay[t], window));
    if (!charging.length) continue;
    const each = mwhPerDay / charging.length;
    for (const t of charging) ev[t] += each;
  }
  return ev;
}

/** Step 4: rooftop output used inside the buildings, and what is left over and lost, per hour. */
export function rooftopSolar(grossMW: number[], solarCF: number[], mw: number) {
  const output = solarCF.map((cf) => (mw > 0 ? mw * Math.max(0, cf) : 0));
  const used = output.map((o, t) => Math.min(o, Math.max(0, grossMW[t])));
  const lost = output.map((o, t) => o - used[t]);
  return { output, used, lost };
}

// ---- The whole scenario ----------------------------------------------------------------------------

export interface ScenarioHourly {
  /** Demand as it is, MW. */
  baseMW: number[];
  /** Change from efficiency, MW (zero or negative). */
  efficiencyMW: number[];
  /** Change from demand response, MW (negative in the evening, positive at midday). */
  shiftMW: number[];
  /** Electric vehicle charging added, MW. */
  evMW: number[];
  /** What the rooftop panels make, MW, and how it splits into used and lost. */
  rooftopOutputMW: number[];
  rooftopUsedMW: number[];
  rooftopLostMW: number[];
  /** Demand with the changes: what the planner now has to serve, MW. */
  demandMW: number[];
}

export interface ScenarioTotals {
  demandBefore: number;
  demandAfter: number;
  efficiencySaved: number;
  shifted: number;
  evAdded: number;
  rooftopOutput: number;
  rooftopUsed: number;
  rooftopLost: number;
}

export interface Scenario {
  /** The levers as applied, after `normaliseLevers`. */
  levers: ScenarioLevers;
  /** A copy of the inputs with the new demand series; everything else is shared, unchanged. */
  inputs: PlanningInputs;
  hourly: ScenarioHourly;
  /** MWh over the modelled hours, as they are. */
  modelled: ScenarioTotals;
  /** MWh a year: the modelled hours scaled by `hourWeight`, as the planner scales them. */
  annual: ScenarioTotals;
  peakBeforeMW: number;
  peakAfterMW: number;
  /** Number of modelled days (seven for each modelled week). */
  days: number;
}

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

export function applyScenario(inputs: PlanningInputs, levers: Partial<ScenarioLevers>): Scenario {
  const l = normaliseLevers(levers);
  const base = inputs.demandMW;
  const n = base.length;

  const afterEfficiency = cutDemand(base, l.efficiencyPct);
  const efficiencyMW = afterEfficiency.map((d, t) => d - base[t]);
  const shiftMW = eveningShift(afterEfficiency, inputs.hourOfDay, inputs.dayKey, l.demandResponsePct);
  const evMW = evCharging(inputs.hourOfDay, inputs.dayKey, l.evMWhPerDay, l.evTiming);

  // Each step is skipped when its lever is zero, so no levers return the demand exactly as it was.
  const gross = afterEfficiency.map((d, t) => {
    let g = d;
    if (l.demandResponsePct > 0) g += shiftMW[t];
    if (l.evMWhPerDay > 0) g += evMW[t];
    return Math.max(0, g);
  });
  const roof = rooftopSolar(gross, inputs.solarCF, l.rooftopSolarMW);
  const demandMW = l.rooftopSolarMW > 0 ? gross.map((g, t) => Math.max(0, g - roof.used[t])) : gross;

  const modelled: ScenarioTotals = {
    demandBefore: sum(base),
    demandAfter: sum(demandMW),
    efficiencySaved: -sum(efficiencyMW),
    shifted: sum(shiftMW.map((s) => Math.max(0, s))),
    evAdded: sum(evMW),
    rooftopOutput: sum(roof.output),
    rooftopUsed: sum(roof.used),
    rooftopLost: sum(roof.lost),
  };
  const w = inputs.hourWeight;
  const annual = Object.fromEntries(Object.entries(modelled).map(([k, v]) => [k, v * w])) as unknown as ScenarioTotals;

  return {
    levers: l,
    inputs: { ...inputs, demandMW },
    hourly: {
      baseMW: base.slice(),
      efficiencyMW,
      shiftMW,
      evMW,
      rooftopOutputMW: roof.output,
      rooftopUsedMW: roof.used,
      rooftopLostMW: roof.lost,
      demandMW,
    },
    modelled,
    annual,
    peakBeforeMW: n ? Math.max(...base) : 0,
    peakAfterMW: n ? Math.max(...demandMW) : 0,
    days: modelledDays(inputs.dayKey).length,
  };
}
