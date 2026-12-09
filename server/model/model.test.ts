import { describe, expect, it } from "vitest";
import { REGIONS, getRegion, TECH } from "./regions";
import { buildRegionYear, planningHorizon, annualCapacityFactor, solarPerMW, windPerMW } from "./profiles";
import { solvePlan, evaluateObjective, impliedCarbonPrice, type Allowed } from "./lp";
import { ruleOfThumbPlan } from "./baseline";
import { runPlan, runFrontier } from "./planner";
import { offlineMentorResponse } from "../openai";

const ALL: Allowed = { solar: true, wind: true, storage: true };
const TOL = 1e-6;

describe("weather to hourly profiles", () => {
  it.each(REGIONS.map((r) => [r.name]))("%s has a full year of sane inputs", (name) => {
    const region = getRegion(name)!;
    const year = buildRegionYear(region);
    expect(year.timestamps).toHaveLength(8760);
    for (const series of [year.solarCF, year.windCF, year.demandMW]) {
      for (const v of series) {
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
      }
    }
    expect(Math.max(...year.demandMW)).toBeCloseTo(region.peakDemandMW, 6);
    // Utility PV in India runs at roughly 17-25% capacity factor.
    const solarCF = annualCapacityFactor(year.solarCF);
    expect(solarCF).toBeGreaterThan(0.15);
    expect(solarCF).toBeLessThan(0.27);
  });

  it("solar is zero at night and clipped at the inverter rating", () => {
    expect(solarPerMW({ timestamp: "2023-01-01T00:00", ghi: 0, t2m: 20, ws50m: 5 })).toBe(0);
    expect(solarPerMW({ timestamp: "2023-05-01T12:00", ghi: 1100, t2m: 10, ws50m: 5 })).toBe(1);
  });

  it("wind follows the power curve", () => {
    const at = (ws50m: number) => windPerMW({ timestamp: "2023-01-01T00:00", ghi: 0, t2m: 20, ws50m });
    expect(at(1)).toBe(0); // below cut-in
    expect(at(30)).toBe(0); // above cut-out
    expect(at(6)).toBeGreaterThan(at(5));
    expect(at(15)).toBeCloseTo(0.873, 6); // rated output after losses
  });
});

describe("linear program", () => {
  it.each(REGIONS.map((r) => [r.name]))("%s: the solved plan satisfies every constraint", async (name) => {
    const region = getRegion(name)!;
    const year = buildRegionYear(region);
    const horizon = planningHorizon();
    const plan = await solvePlan(year, horizon, 0.5, ALL);
    const { capacity, hours } = plan;

    expect(plan.status).toBe("Optimal");
    expect(capacity.newSolarMW).toBeLessThanOrEqual(region.maxNew.solarMW + TOL);
    expect(capacity.newWindMW).toBeLessThanOrEqual(region.maxNew.windMW + TOL);
    if (capacity.batteryMW > TOL) {
      expect(capacity.batteryMWh / capacity.batteryMW).toBeLessThanOrEqual(TECH.battery.maxHours + 1e-6);
      expect(capacity.batteryMWh / capacity.batteryMW).toBeGreaterThanOrEqual(TECH.battery.minHours - 1e-6);
    }

    hours.forEach((h, t) => {
      const supplied = h.solar + h.wind + h.hydro + h.grid + h.discharge - h.charge + h.backup;
      expect(Math.abs(supplied - h.demand)).toBeLessThan(1e-5 * Math.max(1, h.demand));
      expect(h.solar).toBeLessThanOrEqual(h.solarAvailable + 1e-5);
      expect(h.wind).toBeLessThanOrEqual(h.windAvailable + 1e-5);
      expect(h.grid).toBeLessThanOrEqual(region.gridImportLimitMW + 1e-5);
      expect(h.hydro).toBeLessThanOrEqual(region.existing.hydroMW + 1e-5);
      expect(h.charge).toBeLessThanOrEqual(capacity.batteryMW + 1e-5);
      expect(h.discharge).toBeLessThanOrEqual(capacity.batteryMW + 1e-5);
      expect(h.soc).toBeLessThanOrEqual(capacity.batteryMWh + 1e-5);
      // State of charge follows charge and discharge (cyclic within each week).
      const weekStart = horizon.week[t] * 168;
      const prev = hours[t === weekStart ? weekStart + 167 : t - 1];
      const expected = prev.soc + TECH.battery.chargeEff * h.charge - h.discharge / TECH.battery.dischargeEff;
      expect(Math.abs(h.soc - expected)).toBeLessThan(1e-4 * Math.max(1, capacity.batteryMWh));
    });

    // Each day's hydro stays within its water budget.
    const used = new Map<number, number>();
    horizon.dayKey.forEach((d, t) => used.set(d, (used.get(d) ?? 0) + hours[t].hydro));
    used.forEach((mwh, d) => {
      expect(mwh).toBeLessThanOrEqual(year.hydroDailyBudgetMWh[horizon.dayOfYear[d]] + 1e-4);
    });
  });

  it.each(REGIONS.map((r) => [r.name]))("%s: no feasible plan beats it, including the rule of thumb", async (name) => {
    const region = getRegion(name)!;
    const year = buildRegionYear(region);
    const horizon = planningHorizon();
    for (const slider of [0.2, 0.5, 0.9]) {
      const plan = await solvePlan(year, horizon, slider, ALL);
      const target = plan.hours.reduce((s, h) => s + h.solar + h.wind, 0) * horizon.hourWeight;
      const rule = ruleOfThumbPlan(year, horizon, ALL, target);
      const lpObjective = evaluateObjective(year, horizon, slider, plan.capacity, plan.hours);
      const ruleObjective = evaluateObjective(year, horizon, slider, rule.capacity, rule.hours);
      expect(lpObjective).toBeCloseTo(plan.objective, 6);
      expect(lpObjective).toBeLessThanOrEqual(ruleObjective + 1e-6);
    }
  });

  it("respects the technologies the user allows", async () => {
    const year = buildRegionYear(getRegion("Kutch")!);
    const plan = await solvePlan(year, planningHorizon(), 0.5, { solar: true, wind: false, storage: false });
    expect(plan.capacity.newWindMW).toBe(0);
    expect(plan.capacity.batteryMWh).toBe(0);
    expect(plan.hours.every((h) => h.charge === 0 && h.discharge === 0)).toBe(true);
  });

  it("is deterministic", async () => {
    const a = await runPlan({ region: "Satara", costWeight: 0.4, allowed: ALL });
    const b = await runPlan({ region: "Satara", costWeight: 0.4, allowed: ALL });
    expect(a.metrics).toEqual(b.metrics);
  });
});

describe("cost-emissions trade-off", () => {
  it("costs fall and emissions rise as the slider moves towards cost", async () => {
    const { points } = await runFrontier("Jodhpur", ALL);
    for (let i = 1; i < points.length; i++) {
      expect(points[i].costPerMWh).toBeLessThanOrEqual(points[i - 1].costPerMWh * (1 + 1e-6));
      expect(points[i].emissionsTonnesPerYear).toBeGreaterThanOrEqual(points[i - 1].emissionsTonnesPerYear * (1 - 1e-6));
    }
  });

  it("the implied carbon price is zero at pure cost and falls as cost weight rises", () => {
    expect(impliedCarbonPrice(1)).toBe(0);
    expect(impliedCarbonPrice(0.25)).toBeGreaterThan(impliedCarbonPrice(0.75));
  });
});

describe("AI mentor offline mode", () => {
  it("explains results using only the numbers it is given", () => {
    const text = offlineMentorResponse({
      region: "Kutch", optimizedCost: 3000, baselineCost: 3200,
      optimizedEmissions: 1_000_000, baselineEmissions: 1_500_000, renewableShare: 80,
    });
    expect(text).toContain("Kutch");
    expect(text).toContain("6.3% cheaper");
    expect(text).toContain("500.0 kt CO");
  });
});
