import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import highsLoader from "highs";
import { REGIONS } from "./regions";
import { runPlan } from "./planner";
import {
  applyScenario, dailyEnergy, normaliseLevers, isEvTiming, modelledDays, EV_WINDOWS, DEMAND_RESPONSE, NO_CHANGE,
  type EvTiming, type ScenarioLevers,
} from "./scenario";
import type { HighsLike, PlanningInputs } from "./types";

// The same prepared inputs the browser loads.
function inputsFor(name: string): PlanningInputs {
  const file = path.resolve("client", "public", "data", "inputs", `${name.toLowerCase()}.json`);
  return JSON.parse(fs.readFileSync(file, "utf8")) as PlanningInputs;
}

const NAMES = REGIONS.map((r) => [r.name]);
/** A named region if the model still has it, otherwise the first one (the region list can change). */
const pick = (name: string) => (REGIONS.find((r) => r.name === name) ?? REGIONS[0]).name;
const levers = (l: Partial<ScenarioLevers>): ScenarioLevers => ({ ...NO_CHANGE, ...l });
/** Every lever at once, sized to the region (the shape of the page's example). */
const example = (inputs: PlanningInputs) => levers({
  rooftopSolarMW: 0.15 * inputs.region.peakDemandMW, evMWhPerDay: 0.45 * inputs.region.peakDemandMW,
  evTiming: "evening", demandResponsePct: 10, efficiencyPct: 5,
});
const inWindow = (h: number, w: { from: number; to: number }) => h >= w.from && h < w.to;

describe("Smart City scenarios", () => {
  it.each(NAMES)("%s: no levers return the demand exactly as it is", (name) => {
    const inputs = inputsFor(name);
    const s = applyScenario(inputs, NO_CHANGE);
    expect(s.inputs.demandMW).toEqual(inputs.demandMW);
    expect(applyScenario(inputs, {}).inputs.demandMW).toEqual(inputs.demandMW);
    for (const series of [s.hourly.efficiencyMW, s.hourly.shiftMW, s.hourly.evMW, s.hourly.rooftopOutputMW, s.hourly.rooftopLostMW]) {
      expect(series.every((v) => v === 0)).toBe(true);
    }
    expect(s.peakAfterMW).toBe(s.peakBeforeMW);
  });

  it.each(NAMES)("%s: demand response conserves each day's energy", (name) => {
    const inputs = inputsFor(name);
    for (const pct of [10, 25, 100]) {
      const s = applyScenario(inputs, levers({ demandResponsePct: pct }));
      const before = dailyEnergy(inputs.demandMW, inputs.dayKey);
      const after = dailyEnergy(s.inputs.demandMW, inputs.dayKey);
      expect(after).toHaveLength(before.length);
      after.forEach((e, d) => expect(Math.abs(e - before[d])).toBeLessThan(1e-9 * before[d]));

      // The evening loses exactly its share, the middle of the day gains it, other hours are untouched.
      inputs.demandMW.forEach((d, t) => {
        const h = inputs.hourOfDay[t];
        const v = s.inputs.demandMW[t];
        if (inWindow(h, DEMAND_RESPONSE.from)) expect(v).toBeCloseTo(d * (1 - pct / 100), 9);
        else if (inWindow(h, DEMAND_RESPONSE.to)) expect(v).toBeGreaterThan(d);
        else expect(v).toBe(d);
      });
    }
  });

  it.each(NAMES)("%s: rooftop solar never makes demand negative, and no output is counted twice", (name) => {
    const inputs = inputsFor(name);
    const huge = 20 * inputs.region.peakDemandMW; // far more than any roof could hold, to force a surplus
    const s = applyScenario(inputs, levers({ rooftopSolarMW: huge }));
    expect(s.inputs.demandMW.every((d) => d >= 0)).toBe(true);
    expect(s.inputs.demandMW.some((d) => d === 0)).toBe(true);
    expect(s.modelled.rooftopLost).toBeGreaterThan(0);
    s.hourly.rooftopOutputMW.forEach((o, t) => {
      expect(s.hourly.rooftopUsedMW[t] + s.hourly.rooftopLostMW[t]).toBeCloseTo(o, 6);
      expect(s.hourly.rooftopUsedMW[t]).toBeLessThanOrEqual(inputs.demandMW[t] + 1e-9);
      // What the zone now serves is what the panels could not.
      expect(s.inputs.demandMW[t]).toBeCloseTo(inputs.demandMW[t] - s.hourly.rooftopUsedMW[t], 6);
    });

    // A small array is used in full and only by day.
    const small = applyScenario(inputs, levers({ rooftopSolarMW: 0.05 * inputs.region.peakDemandMW }));
    expect(small.modelled.rooftopLost).toBe(0);
    inputs.solarCF.forEach((cf, t) => {
      if (cf === 0) expect(small.inputs.demandMW[t]).toBe(inputs.demandMW[t]);
    });
  });

  it.each(NAMES)("%s: EV energy added equals MWh a day times the number of modelled days", (name) => {
    const inputs = inputsFor(name);
    const days = modelledDays(inputs.dayKey).length;
    // Seven days for each modelled week, every day a full 24 hours.
    expect(days).toBe(inputs.weeks.length * 7);
    expect(days * 24).toBe(inputs.demandMW.length);
    const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
    const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-9 * Math.max(1, Math.abs(b)) + 1e-6);
    for (const timing of Object.keys(EV_WINDOWS) as EvTiming[]) {
      const mwh = 0.4 * inputs.region.peakDemandMW;
      const s = applyScenario(inputs, levers({ evMWhPerDay: mwh, evTiming: timing }));
      near(sum(s.inputs.demandMW) - sum(inputs.demandMW), mwh * days);
      near(s.modelled.evAdded, mwh * days);
      // The modelled days scaled the way the planner scales hours: a year of days.
      near(s.annual.evAdded, mwh * days * inputs.hourWeight);
      near(s.annual.evAdded, (mwh * (days * 24 * inputs.hourWeight)) / 24);
      // Only in the chosen hours, spread evenly.
      const window = EV_WINDOWS[timing];
      const perHour = mwh / (window.to - window.from);
      s.hourly.evMW.forEach((v, t) => {
        if (inWindow(inputs.hourOfDay[t], window)) expect(v).toBeCloseTo(perHour, 9);
        else expect(v).toBe(0);
      });
    }
  });

  it("efficiency cuts every hour by the same share", () => {
    const inputs = inputsFor(pick("Chennai"));
    const s = applyScenario(inputs, levers({ efficiencyPct: 12 }));
    s.inputs.demandMW.forEach((d, t) => expect(d).toBeCloseTo(inputs.demandMW[t] * 0.88, 9));
    expect(s.modelled.efficiencySaved).toBeCloseTo(0.12 * s.modelled.demandBefore, 6);
  });

  it("is deterministic and leaves its inputs untouched", () => {
    const inputs = inputsFor(pick("Bengaluru"));
    const copy = structuredClone(inputs);
    const all = example(inputs);
    const a = applyScenario(inputs, all);
    const b = applyScenario(inputs, all);
    expect(a).toEqual(b);
    expect(inputs).toEqual(copy);
    // Only the demand series differs from the original inputs.
    const { demandMW: _changed, ...rest } = a.inputs;
    const { demandMW: _original, ...restOriginal } = inputs;
    expect(rest).toEqual(restOriginal);
  });

  it("cleans levers it cannot use", () => {
    expect(normaliseLevers({ rooftopSolarMW: -5, evMWhPerDay: Number.NaN, demandResponsePct: 140, efficiencyPct: -1, evTiming: "noon" as EvTiming }))
      .toEqual({ rooftopSolarMW: 0, evMWhPerDay: 0, evTiming: "evening", demandResponsePct: 100, efficiencyPct: 0 });
    // Names inherited from Object are not timings, so they cannot reach the window lookup.
    for (const name of ["toString", "constructor", "__proto__", "hasOwnProperty"]) {
      expect(isEvTiming(name)).toBe(false);
      expect(normaliseLevers({ evTiming: name as EvTiming }).evTiming).toBe("evening");
    }
    for (const name of Object.keys(EV_WINDOWS)) expect(isEvTiming(name)).toBe(true);
  });

  it("the planner serves the changed demand, and every hour still balances", async () => {
    const highs = (await highsLoader()) as unknown as HighsLike;
    const inputs = inputsFor(pick("Bengaluru"));
    const s = applyScenario(inputs, example(inputs));
    const plan = runPlan(highs, s.inputs, { costWeight: 0.5, allowed: { solar: true, wind: true, storage: true } });
    expect(plan.solver.status).toBe("Optimal");
    plan.dispatch.optimized.forEach((r, t) => {
      expect(r.demand).toBe(s.inputs.demandMW[t]);
      const supplied = r.solar + r.wind + r.hydro + r.grid + r.batteryDischarge - r.batteryCharge + r.backup;
      expect(Math.abs(supplied - r.demand)).toBeLessThan(1e-5 * Math.max(1, r.demand));
    });
  });
});
