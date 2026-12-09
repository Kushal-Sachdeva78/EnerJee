// Runs one planning request end to end: weather -> profiles -> linear program -> rule-of-thumb
// comparison -> annual metrics, in the shape the dashboard draws.

import {
  type Region, getRegion, TECH, VALUE_OF_LOST_LOAD, EMISSIONS_T_PER_MWH, annualisedCost,
} from "./regions";
import { buildRegionYear, planningHorizon, REPRESENTATIVE_WEEKS } from "./profiles";
import {
  solvePlan, impliedCarbonPrice, DIESEL_BACKUP_T_PER_MWH,
  type Allowed, type Capacity, type HourDispatch,
} from "./lp";
import { ruleOfThumbPlan } from "./baseline";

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

export function computeMetrics(region: Region, capacity: Capacity, hours: HourDispatch[], hourWeight: number): PlanMetrics {
  const capex =
    capacity.newSolarMW * annualisedCost(TECH.solar.capexPerMW, TECH.solar.lifeYears, TECH.solar.fixedOMPct) +
    capacity.newWindMW * annualisedCost(TECH.wind.capexPerMW, TECH.wind.lifeYears, TECH.wind.fixedOMPct) +
    capacity.batteryMWh * annualisedCost(TECH.battery.capexPerMWh, TECH.battery.lifeYears, TECH.battery.fixedOMPct) +
    capacity.batteryMW * annualisedCost(TECH.battery.capexPerMW, TECH.battery.lifeYears, TECH.battery.fixedOMPct);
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
  region: string;
  costWeight: number;       // slider: 0 = emissions only, 1 = cost only
  allowed: Allowed;
}

function hourLabel(timestamp: string): string {
  const d = new Date(timestamp + ":00Z");
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()];
  return `${day} ${timestamp.slice(11, 16)}`;
}

export async function runPlan(req: PlanRequest) {
  const region = getRegion(req.region);
  if (!region) throw Object.assign(new Error(`Unknown region "${req.region}"`), { status: 400 });

  const year = buildRegionYear(region);
  const horizon = planningHorizon();
  const lp = await solvePlan(year, horizon, req.costWeight, req.allowed);

  // The comparison plan aims for the same annual solar and wind energy the optimiser used.
  const lpRenewableMWh = lp.hours.reduce((s, h) => s + h.solar + h.wind, 0) * horizon.hourWeight;
  const base = ruleOfThumbPlan(year, horizon, req.allowed, lpRenewableMWh);

  const optimized = computeMetrics(region, lp.capacity, lp.hours, horizon.hourWeight);
  const baseline = computeMetrics(region, base.capacity, base.hours, horizon.hourWeight);

  const toRows = (hours: HourDispatch[]) =>
    hours.map((h, t) => ({
      time: hourLabel(year.timestamps[horizon.index[t]]),
      week: horizon.week[t],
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
    weeks: REPRESENTATIVE_WEEKS.map((w) => ({ id: w.id, label: w.label })),
    plan: {
      optimized: lp.capacity,
      baseline: base.capacity,
    },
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
      hoursModelled: horizon.index.length,
    },
  };
}

/** Cost and emissions of the optimal plan across the slider, for the trade-off chart. */
export async function runFrontier(regionName: string, allowed: Allowed, steps = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1]) {
  const region = getRegion(regionName);
  if (!region) throw Object.assign(new Error(`Unknown region "${regionName}"`), { status: 400 });
  const year = buildRegionYear(region);
  const horizon = planningHorizon();
  const points = [];
  for (const w of steps) {
    const lp = await solvePlan(year, horizon, w, allowed);
    const m = computeMetrics(region, lp.capacity, lp.hours, horizon.hourWeight);
    points.push({
      costWeight: w,
      costPerMWh: m.costPerMWh,
      emissionsTonnesPerYear: m.emissionsTonnesPerYear,
      renewableSharePct: m.renewableSharePct,
      impliedCarbonPriceRsPerTonne: impliedCarbonPrice(w),
      capacity: lp.capacity,
    });
  }
  return { region: region.name, points };
}
