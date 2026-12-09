// The EnerJee planning model as one linear program, solved with HiGHS (compiled to WebAssembly).
//
// Decisions
//   capacity:  new solar NS (MW), new wind NW (MW), battery energy BE (MWh) and power BP (MW)
//   each hour: solar used s, wind used w, hydro h, grid import g, battery charge c and
//              discharge d, battery state of charge e, diesel backup u (all MW or MWh, >= 0)
//
// Constraints (t = modelled hour, over four representative weeks)
//   balance    s + w + h + g + d - c + u = demand                 (dual = marginal value of energy)
//   solar      s <= cf_solar(t) * (existing + NS)                  (the rest is curtailed)
//   wind       w <= cf_wind(t)  * (existing + NW)
//   hydro      h <= installed hydro;  sum of h over each day <= that day's water budget
//   grid       g <= import limit of the zone
//   battery    c, d <= BP;  e <= BE;  e(t) = e(t-1) + eta_c c - d / eta_d  (cyclic in each week)
//              1 h <= BE / BP <= 8 h
//   build      NS, NW, BE within the region's limits; zero for technologies not allowed
//
// Objective
//   minimise  w_cost * cost (Rs crore / yr)  +  (1 - w_cost) * kappa * emissions (kt CO2 / yr)
//   kappa = grid price / grid emission factor, so both terms are on the same scale, and
//   (1 - w_cost) / w_cost * kappa is the carbon price the slider implies.

import highsLoader from "highs";
import {
  type Region, TECH, GRID, VALUE_OF_LOST_LOAD, EMISSIONS_T_PER_MWH, annualisedCost,
} from "./regions";
import type { RegionYear, PlanningHorizon } from "./profiles";

export const DIESEL_BACKUP_T_PER_MWH = 0.8;
const CRORE = 1e7;
const KT = 1e3;
/** Rs crore per kt CO2 that makes one tonne of grid emissions "cost" one tonne of grid energy. */
export const KAPPA = (GRID.basePricePerMWh / CRORE) / (EMISSIONS_T_PER_MWH.grid / KT);

export interface Allowed { solar: boolean; wind: boolean; storage: boolean }

export interface HourDispatch {
  demand: number; solar: number; wind: number; hydro: number; grid: number;
  charge: number; discharge: number; soc: number; backup: number;
  solarAvailable: number; windAvailable: number; gridPrice: number;
  /** Marginal value of one more MWh in this hour, Rs/MWh (includes the implied carbon price). */
  marginalValue: number;
}

export interface Capacity { newSolarMW: number; newWindMW: number; batteryMWh: number; batteryMW: number }

export interface LpPlan {
  capacity: Capacity;
  hours: HourDispatch[];
  objective: number;
  status: string;
  variables: number;
  constraints: number;
  solveMs: number;
}

let highsPromise: ReturnType<typeof highsLoader> | null = null;
function getHighs() {
  highsPromise ??= highsLoader();
  return highsPromise;
}

const fmt = (x: number) => {
  if (x === 0) return "0";
  const s = x.toPrecision(12);
  return s.includes("e") ? Number(s).toExponential(10) : String(Number(s));
};

export function effectiveCostWeight(slider: number): number {
  // A pure-emissions objective (weight 0) would let capacity grow without any cost pressure,
  // so the slider's left end keeps a small cost weight.
  return 0.02 + 0.98 * Math.min(1, Math.max(0, slider));
}

/** Implied carbon price in Rs per tonne CO2 for a slider position. */
export function impliedCarbonPrice(slider: number): number {
  const wc = effectiveCostWeight(slider);
  return ((1 - wc) / wc) * KAPPA * (CRORE / KT);
}

/** The LP objective for any plan (capacities plus hourly dispatch), so other plans can be compared. */
export function evaluateObjective(
  year: RegionYear, horizon: PlanningHorizon, slider: number, capacity: Capacity, hours: HourDispatch[],
): number {
  const wc = effectiveCostWeight(slider);
  const we = 1 - wc;
  const omega = horizon.hourWeight;
  const costCr = (rs: number) => (wc * rs) / CRORE;
  const emisKt = (t: number) => (we * KAPPA * t) / KT;
  let total =
    costCr(capacity.newSolarMW * annualisedCost(TECH.solar.capexPerMW, TECH.solar.lifeYears, TECH.solar.fixedOMPct)) +
    costCr(capacity.newWindMW * annualisedCost(TECH.wind.capexPerMW, TECH.wind.lifeYears, TECH.wind.fixedOMPct)) +
    costCr(capacity.batteryMWh * annualisedCost(TECH.battery.capexPerMWh, TECH.battery.lifeYears, TECH.battery.fixedOMPct)) +
    costCr(capacity.batteryMW * annualisedCost(TECH.battery.capexPerMW, TECH.battery.lifeYears, TECH.battery.fixedOMPct));
  hours.forEach((h) => {
    total += omega * (
      costCr(h.grid * h.gridPrice + h.hydro * TECH.hydro.variablePerMWh + h.backup * VALUE_OF_LOST_LOAD) +
      emisKt(h.solar * EMISSIONS_T_PER_MWH.solar + h.wind * EMISSIONS_T_PER_MWH.wind +
        h.hydro * EMISSIONS_T_PER_MWH.hydro + h.grid * EMISSIONS_T_PER_MWH.grid + h.backup * DIESEL_BACKUP_T_PER_MWH)
    );
  });
  void year;
  return total;
}

export async function solvePlan(
  year: RegionYear, horizon: PlanningHorizon, slider: number, allowed: Allowed,
): Promise<LpPlan> {
  const region: Region = year.region;
  const T = horizon.index.length;
  const omega = horizon.hourWeight;
  const wc = effectiveCostWeight(slider);
  const we = 1 - wc;
  const eta = { c: TECH.battery.chargeEff, d: TECH.battery.dischargeEff };

  // Objective coefficients
  const costCoef = (rsPerUnit: number) => (wc * rsPerUnit) / CRORE;
  const emisCoef = (tPerUnit: number) => (we * KAPPA * tPerUnit) / KT;
  const aSolar = annualisedCost(TECH.solar.capexPerMW, TECH.solar.lifeYears, TECH.solar.fixedOMPct);
  const aWind = annualisedCost(TECH.wind.capexPerMW, TECH.wind.lifeYears, TECH.wind.fixedOMPct);
  const aBatE = annualisedCost(TECH.battery.capexPerMWh, TECH.battery.lifeYears, TECH.battery.fixedOMPct);
  const aBatP = annualisedCost(TECH.battery.capexPerMW, TECH.battery.lifeYears, TECH.battery.fixedOMPct);

  const obj: string[] = [];
  const add = (coef: number, name: string) => { if (coef !== 0) obj.push(`${coef >= 0 ? "+" : "-"} ${fmt(Math.abs(coef))} ${name}`); };
  add(costCoef(aSolar), "NS");
  add(costCoef(aWind), "NW");
  add(costCoef(aBatE), "BE");
  add(costCoef(aBatP), "BP");

  const rows: string[] = [];
  const bounds: string[] = [];
  const S0 = region.existing.solarMW, W0 = region.existing.windMW, H0 = region.existing.hydroMW;

  for (let t = 0; t < T; t++) {
    const yi = horizon.index[t];
    const hour = year.hourOfDay[yi];
    const price = GRID.basePricePerMWh * GRID.todMultiplier(hour);
    const cfs = year.solarCF[yi], cfw = year.windCF[yi];
    add(omega * (emisCoef(EMISSIONS_T_PER_MWH.solar)), `s${t}`);
    add(omega * (emisCoef(EMISSIONS_T_PER_MWH.wind)), `w${t}`);
    add(omega * (costCoef(TECH.hydro.variablePerMWh) + emisCoef(EMISSIONS_T_PER_MWH.hydro)), `h${t}`);
    add(omega * (costCoef(price) + emisCoef(EMISSIONS_T_PER_MWH.grid)), `g${t}`);
    add(omega * (costCoef(VALUE_OF_LOST_LOAD) + emisCoef(DIESEL_BACKUP_T_PER_MWH)), `u${t}`);

    rows.push(` bal${t}: s${t} + w${t} + h${t} + g${t} + d${t} - c${t} + u${t} = ${fmt(year.demandMW[yi])}`);
    rows.push(` sol${t}: s${t} - ${fmt(cfs)} NS <= ${fmt(cfs * S0)}`);
    rows.push(` win${t}: w${t} - ${fmt(cfw)} NW <= ${fmt(cfw * W0)}`);
    rows.push(` cp${t}: c${t} - BP <= 0`);
    rows.push(` dp${t}: d${t} - BP <= 0`);
    rows.push(` ec${t}: e${t} - BE <= 0`);
    // State of charge carries over hour to hour; the first hour of each week links to its last.
    const weekStart = horizon.week[t] * 168;
    const prev = t === weekStart ? weekStart + 167 : t - 1;
    rows.push(` soc${t}: e${t} - e${prev} - ${fmt(eta.c)} c${t} + ${fmt(1 / eta.d)} d${t} = 0`);

    bounds.push(` 0 <= h${t} <= ${fmt(H0)}`);
    bounds.push(` 0 <= g${t} <= ${fmt(region.gridImportLimitMW)}`);
  }

  // Each modelled day's hydro water budget
  const days = new Map<number, number[]>();
  horizon.dayKey.forEach((d, t) => { if (!days.has(d)) days.set(d, []); days.get(d)!.push(t); });
  days.forEach((ts, d) => {
    const budget = year.hydroDailyBudgetMWh[horizon.dayOfYear[d]];
    rows.push(` hyd${d}: ${ts.map((t) => `h${t}`).join(" + ")} <= ${fmt(budget)}`);
  });

  // Battery duration between 1 and 8 hours
  rows.push(` durmax: BE - ${TECH.battery.maxHours} BP <= 0`);
  rows.push(` durmin: BE - ${TECH.battery.minHours} BP >= 0`);

  bounds.push(` 0 <= NS <= ${fmt(allowed.solar ? region.maxNew.solarMW : 0)}`);
  bounds.push(` 0 <= NW <= ${fmt(allowed.wind ? region.maxNew.windMW : 0)}`);
  bounds.push(` 0 <= BE <= ${fmt(allowed.storage ? region.maxNew.batteryMWh : 0)}`);
  bounds.push(` 0 <= BP <= ${fmt(allowed.storage ? region.maxNew.batteryMWh : 0)}`);

  const lp = [
    "Minimize",
    " obj:",
    ...obj.map((term) => `  ${term}`),
    "Subject To",
    ...rows,
    "Bounds",
    ...bounds,
    "End",
  ].join("\n");

  const highs = await getHighs();
  const started = performance.now();
  const sol = highs.solve(lp, { presolve: "on" });
  const solveMs = performance.now() - started;
  if (sol.Status !== "Optimal") {
    throw new Error(`HiGHS returned status "${sol.Status}"`);
  }

  // Every variable is non-negative; clear solver round-off such as -1e-12.
  const col = (name: string) => Math.max(0, sol.Columns[name] ? sol.Columns[name].Primal : 0);
  const rowDual = new Map<string, number>();
  for (const r of sol.Rows as Array<{ Name: string; Dual: number }>) rowDual.set(r.Name, r.Dual);

  const capacity: Capacity = {
    newSolarMW: col("NS"), newWindMW: col("NW"), batteryMWh: col("BE"), batteryMW: col("BP"),
  };
  const hours: HourDispatch[] = [];
  for (let t = 0; t < T; t++) {
    const yi = horizon.index[t];
    const hour = year.hourOfDay[yi];
    hours.push({
      demand: year.demandMW[yi],
      solar: col(`s${t}`), wind: col(`w${t}`), hydro: col(`h${t}`), grid: col(`g${t}`),
      charge: col(`c${t}`), discharge: col(`d${t}`), soc: col(`e${t}`), backup: col(`u${t}`),
      solarAvailable: year.solarCF[yi] * (S0 + capacity.newSolarMW),
      windAvailable: year.windCF[yi] * (W0 + capacity.newWindMW),
      gridPrice: GRID.basePricePerMWh * GRID.todMultiplier(hour),
      // Convert the balance dual from objective units back to Rs/MWh of cost-equivalent value.
      marginalValue: ((rowDual.get(`bal${t}`) ?? 0) * CRORE) / (wc * omega),
    });
  }

  const variables = Object.keys(sol.Columns).length;
  return {
    capacity, hours, objective: sol.ObjectiveValue, status: sol.Status,
    variables, constraints: sol.Rows.length, solveMs,
  };
}
