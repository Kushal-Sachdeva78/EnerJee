// The comparison plan: what a sensible rule of thumb would do without an optimiser.
//
// 1. Build: rank the allowed technologies by levelised cost of energy (LCOE) at this site's
//    annual capacity factor, then add the cheapest until the new fleet's expected annual
//    output reaches the same renewable energy target as the optimised plan. LCOE says nothing
//    about when energy arrives, so the rule never builds storage.
// 2. Run: hour by hour with no look-ahead. Use the solar and wind that is there, release hydro
//    evenly through each day (run-of-river), import from the grid up to the limit, and cover
//    anything left with diesel backup.

import { type Region, TECH, GRID, annualisedCost } from "./regions";
import { type RegionYear, type PlanningHorizon, annualCapacityFactor } from "./profiles";
import type { Allowed, Capacity, HourDispatch } from "./lp";

export interface BaselinePlan { capacity: Capacity; hours: HourDispatch[] }

export function lcoe(tech: "solar" | "wind", capacityFactor: number): number {
  const t = TECH[tech];
  return annualisedCost(t.capexPerMW, t.lifeYears, t.fixedOMPct) / (capacityFactor * 8760);
}

export function ruleOfThumbPlan(
  year: RegionYear, horizon: PlanningHorizon, allowed: Allowed, targetRenewableMWhPerYear: number,
): BaselinePlan {
  const region: Region = year.region;
  const cf = { solar: annualCapacityFactor(year.solarCF), wind: annualCapacityFactor(year.windCF) };
  const existingMWh =
    region.existing.solarMW * cf.solar * 8760 + region.existing.windMW * cf.wind * 8760;
  let gap = Math.max(0, targetRenewableMWhPerYear - existingMWh);

  const options = (["solar", "wind"] as const)
    .filter((t) => allowed[t] && cf[t] > 0)
    .sort((a, b) => lcoe(a, cf[a]) - lcoe(b, cf[b]));

  const capacity: Capacity = { newSolarMW: 0, newWindMW: 0, batteryMWh: 0, batteryMW: 0 };
  for (const tech of options) {
    if (gap <= 0) break;
    const perMW = cf[tech] * 8760;
    const limit = tech === "solar" ? region.maxNew.solarMW : region.maxNew.windMW;
    const mw = Math.min(limit, gap / perMW);
    if (tech === "solar") capacity.newSolarMW = mw; else capacity.newWindMW = mw;
    gap -= mw * perMW;
  }

  const S = region.existing.solarMW + capacity.newSolarMW;
  const W = region.existing.windMW + capacity.newWindMW;
  const hours: HourDispatch[] = horizon.index.map((yi, t) => {
    const demand = year.demandMW[yi];
    const solarAvailable = year.solarCF[yi] * S;
    const windAvailable = year.windCF[yi] * W;
    let rest = demand;
    const solar = Math.min(solarAvailable, rest); rest -= solar;
    const wind = Math.min(windAvailable, rest); rest -= wind;
    const hydroFlat = year.hydroDailyBudgetMWh[horizon.dayOfYear[horizon.dayKey[t]]] / 24;
    const hydro = Math.min(hydroFlat, region.existing.hydroMW, rest); rest -= hydro;
    const grid = Math.min(region.gridImportLimitMW, rest); rest -= grid;
    const backup = rest;
    const gridPrice = GRID.basePricePerMWh * GRID.todMultiplier(year.hourOfDay[yi]);
    // The cost of the last source used this hour, for the marginal-cost chart.
    const marginalValue = backup > 1e-9 ? 30000 : grid > 1e-9 ? gridPrice : hydro > 1e-9 ? TECH.hydro.variablePerMWh : 0;
    return {
      demand, solar, wind, hydro, grid, charge: 0, discharge: 0, soc: 0, backup,
      solarAvailable, windAvailable, gridPrice, marginalValue,
    };
  });
  return { capacity, hours };
}
