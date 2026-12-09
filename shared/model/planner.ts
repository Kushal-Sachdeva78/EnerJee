// Runs one planning request end to end on prepared inputs: linear program, rule-of-thumb
// comparison and annual metrics, in the shape the dashboard draws. Pure: works in Node and in the
// browser, given a loaded HiGHS instance.

import { TECH, VALUE_OF_LOST_LOAD, EMISSIONS_T_PER_MWH } from "./regions";
import { solvePlan, impliedCarbonPrice, annualisedCosts, DIESEL_BACKUP_T_PER_MWH } from "./lp";
import { ruleOfThumbPlan } from "./baseline";
import type { Allowed, Capacity, HighsLike, HourDispatch, Overrides, PlanningInputs } from "./types";

export interface PlanMetrics {
  /** Cost of serving demand, Rs per MWh: new capacity (annualised), grid energy, hydro O&M and backup. */
  costPerMWh: number;
  totalCostCrorePerYear: number;
  emissionsTonnesPerYear: number;
  /** Share of demand met by solar, wind and hydro, %. */
  renewableSharePct: number;
  /** Share of demand met without diesel backup, %. */
  reliabilityPct: number;
  curtailmentPct: number;
  gridImportGWh: number;
  peakGridImportMW: number;
  batteryCyclesPerYear: number;
}

export function computeMetrics(
  capacity: Capacity, hours: HourDispatch[], hourWeight: number, overrides: Overrides = {},
): PlanMetrics {
  const a = annualisedCosts(overrides);
  const capex =
    capacity.newSolarMW * a.solar + capacity.newWindMW * a.wind +
    capacity.batteryMWh * a.batteryEnergy + capacity.batteryMW * a.batteryPower;
  let energyCost = 0, emissions = 0, demand = 0, renewable = 0, backup = 0;
  let available = 0, used = 0, grid = 0, peakGrid = 0, discharge = 0;
  for (const h of hours) {
    energyCost += h.grid * h.gridPrice + h.hydro * TECH.hydro.variablePerMWh + h.backup * VALUE_OF_LOST_LOAD;
    emissions +=
      h.solar * EMISSIONS_T_PER_MWH.solar + h.wind * EMISSIONS_T_PER_MWH.wind +
      h.hydro * EMISSIONS_T_PER_MWH.hydro + h.grid * EMISSIONS_T_PER_MWH.grid +
      h.backup * DIESEL_BACKUP_T_PER_MWH;
    demand += h.demand;
    // Renewable energy used, less the battery's round-trip losses (summed over a week, charge
    // minus discharge is exactly those losses). Conservative if the battery ever charges from the grid.
    renewable += h.solar + h.wind + h.hydro - h.charge + h.discharge;
    backup += h.backup;
    available += h.solarAvailable + h.windAvailable;
    used += h.solar + h.wind;
    grid += h.grid;
    peakGrid = Math.max(peakGrid, h.grid);
    discharge += h.discharge;
  }
  const total = capex + energyCost * hourWeight;
  return {
    costPerMWh: total / (demand * hourWeight),
    totalCostCrorePerYear: total / 1e7,
    emissionsTonnesPerYear: emissions * hourWeight,
    renewableSharePct: (100 * renewable) / demand,
    reliabilityPct: 100 * (1 - backup / demand),
    curtailmentPct: available > 0 ? Math.max(0, (100 * (available - used)) / available) : 0,
    gridImportGWh: (grid * hourWeight) / 1000,
    peakGridImportMW: peakGrid,
    batteryCyclesPerYear: capacity.batteryMWh > 0 ? (discharge * hourWeight) / capacity.batteryMWh : 0,
  };
}

export interface PlanRequest {
  costWeight: number; // slider: 0 = emissions only, 1 = cost only
  allowed: Allowed;
}

function hourLabel(timestamp: string): string {
  const d = new Date(timestamp + ":00Z");
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()];
  return `${day} ${timestamp.slice(11, 16)}`;
}

export function runPlan(highs: HighsLike, inputs: PlanningInputs, req: PlanRequest) {
  const { region } = inputs;
  const lp = solvePlan(highs, inputs, req.costWeight, req.allowed);

  // The comparison plan aims for the same annual solar and wind energy the optimiser used.
  const lpRenewableMWh = lp.hours.reduce((s, h) => s + h.solar + h.wind, 0) * inputs.hourWeight;
  const base = ruleOfThumbPlan(inputs, req.allowed, lpRenewableMWh);

  const optimized = computeMetrics(lp.capacity, lp.hours, inputs.hourWeight);
  const baseline = computeMetrics(base.capacity, base.hours, inputs.hourWeight);

  const toRows = (hours: HourDispatch[]) =>
    hours.map((h, t) => ({
      time: hourLabel(inputs.timestamps[t]),
      timestamp: inputs.timestamps[t],
      week: inputs.week[t],
      demand: h.demand, solar: h.solar, wind: h.wind, hydro: h.hydro, grid: h.grid,
      batteryDischarge: h.discharge, batteryCharge: h.charge, soc: h.soc, backup: h.backup,
      curtailed: Math.max(0, h.solarAvailable + h.windAvailable - h.solar - h.wind),
      marginalValue: h.marginalValue,
    }));

  const optimizedRows = toRows(lp.hours);
  const baselineRows = toRows(base.hours);

  return {
    region: {
      name: region.name, state: region.state, lat: region.lat, lon: region.lon,
      peakDemandMW: region.peakDemandMW, gridImportLimitMW: region.gridImportLimitMW,
      existing: region.existing, note: region.note,
    },
    weeks: inputs.weeks.map((w) => ({ id: w.id, label: w.label })),
    demandSource: inputs.demandSource,
    plan: { optimized: lp.capacity, baseline: base.capacity },
    metrics: { optimized, baseline },
    // Kept in the hackathon's shape so the results table, CSV export and history still work.
    results: {
      optimized: {
        cost: optimized.costPerMWh, emissions: optimized.emissionsTonnesPerYear,
        reliability: optimized.reliabilityPct, renewableShare: optimized.renewableSharePct,
      },
      baseline: {
        cost: baseline.costPerMWh, emissions: baseline.emissionsTonnesPerYear,
        reliability: baseline.reliabilityPct, renewableShare: baseline.renewableSharePct,
      },
    },
    dispatch: { optimized: optimizedRows, baseline: baselineRows },
    energyMixData: optimizedRows.map((r) => ({ time: r.time, solar: r.solar, wind: r.wind, hydro: r.hydro, demand: r.demand })),
    priceData: optimizedRows.map((r, i) => ({ time: r.time, optimized: r.marginalValue, baseline: baselineRows[i].marginalValue })),
    emissionData: [
      { name: "Saved", value: Math.max(0, baseline.emissionsTonnesPerYear - optimized.emissionsTonnesPerYear) },
      { name: "Remaining", value: optimized.emissionsTonnesPerYear },
    ],
    solver: {
      name: "HiGHS (WebAssembly)",
      status: lp.status,
      variables: lp.variables,
      constraints: lp.constraints,
      solveMs: lp.solveMs,
      impliedCarbonPriceRsPerTonne: impliedCarbonPrice(req.costWeight),
      hoursModelled: inputs.demandMW.length,
    },
  };
}

export type PlanResult = ReturnType<typeof runPlan>;

/** Cost and emissions of the optimal plan across the slider, for the trade-off chart. */
export function runFrontier(
  highs: HighsLike, inputs: PlanningInputs, allowed: Allowed, steps = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1],
) {
  const points = steps.map((w) => {
    const lp = solvePlan(highs, inputs, w, allowed);
    const m = computeMetrics(lp.capacity, lp.hours, inputs.hourWeight);
    return {
      costWeight: w,
      costPerMWh: m.costPerMWh,
      emissionsTonnesPerYear: m.emissionsTonnesPerYear,
      renewableSharePct: m.renewableSharePct,
      impliedCarbonPriceRsPerTonne: impliedCarbonPrice(w),
      capacity: lp.capacity,
    };
  });
  return { region: inputs.region.name, points };
}

/** How the plan changes when batteries cost more or less than assumed. */
export function runBatterySensitivity(
  highs: HighsLike, inputs: PlanningInputs, req: PlanRequest, factors = [0.5, 0.75, 1, 1.25, 1.5],
) {
  const points = factors.map((f) => {
    const lp = solvePlan(highs, inputs, req.costWeight, req.allowed, { batteryCostFactor: f });
    const m = computeMetrics(lp.capacity, lp.hours, inputs.hourWeight, { batteryCostFactor: f });
    return {
      batteryCostFactor: f,
      batteryCostRsPerKWh: (TECH.battery.capexPerMWh * f) / 1000,
      objective: lp.objective,
      batteryMWh: lp.capacity.batteryMWh,
      newSolarMW: lp.capacity.newSolarMW,
      newWindMW: lp.capacity.newWindMW,
      costPerMWh: m.costPerMWh,
      emissionsTonnesPerYear: m.emissionsTonnesPerYear,
      renewableSharePct: m.renewableSharePct,
    };
  });
  return { region: inputs.region.name, costWeight: req.costWeight, points };
}
