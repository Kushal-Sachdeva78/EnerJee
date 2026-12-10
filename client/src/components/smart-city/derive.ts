// Numbers the Smart City page derives from the two solved plans. Everything here is arithmetic on the
// model's own hourly rows and constants (shared/model): no new assumptions.
import type { PlanResult } from "@shared/model/planner";
import { EMISSIONS_T_PER_MWH, TECH, VALUE_OF_LOST_LOAD, FINANCE, type Region } from "@shared/model/regions";
import { annualisedCosts, gridPriceAt, DIESEL_BACKUP_T_PER_MWH } from "@shared/model/lp";

export type Row = PlanResult["dispatch"]["optimized"][number];

const HOURS_PER_YEAR = 8760;

/** The headline comparison for one plan of the city. `rooftopUsedMWhPerYear` is zero for the city as it is. */
export interface CityOutcome {
  /** Highest hour the zone has to serve in the modelled weeks, MW. */
  peakMW: number;
  /** The zone's supply cost per MWh it supplies (the planner's own metric), Rs/MWh. */
  costPerMWh: number;
  totalCrorePerYear: number;
  /** The zone's CO2 plus the rooftop panels' life-cycle CO2 at the model's solar factor, t a year. */
  co2TonnesPerYear: number;
  /** Solar, wind and hydro as a share of all the city uses, rooftop solar included, %. */
  renewableSharePct: number;
  gridImportGWh: number;
  backupHours: number;
}

export function cityOutcome(plan: PlanResult, rooftopUsedMWhPerYear = 0): CityOutcome {
  const rows = plan.dispatch.optimized;
  const m = plan.metrics.optimized;
  const w = HOURS_PER_YEAR / rows.length;
  const zoneDemand = rows.reduce((s, r) => s + r.demand, 0) * w;
  const zoneRenewable = (m.renewableSharePct / 100) * zoneDemand;
  const ru = rooftopUsedMWhPerYear;
  return {
    peakMW: rows.reduce((p, r) => Math.max(p, r.demand), 0),
    costPerMWh: m.costPerMWh,
    totalCrorePerYear: m.totalCostCrorePerYear,
    co2TonnesPerYear: m.emissionsTonnesPerYear + ru * EMISSIONS_T_PER_MWH.solar,
    renewableSharePct: (100 * (zoneRenewable + ru)) / (zoneDemand + ru),
    gridImportGWh: m.gridImportGWh,
    backupHours: rows.filter((r) => r.backup > 0.5).length,
  };
}

/**
 * What each modelled hour costs and emits under a plan: imports, hydro and backup as they happen, plus
 * that hour's share of the new capacity's annual cost (annualised capital and fixed O&M over 8,760
 * hours). Summed over a year this is exactly the planner's total cost.
 */
export function hourlyLedger(plan: PlanResult, rooftopUsedMW?: number[]) {
  const a = annualisedCosts();
  const c = plan.plan.optimized;
  const capexPerHour = (c.newSolarMW * a.solar + c.newWindMW * a.wind + c.batteryMWh * a.batteryEnergy + c.batteryMW * a.batteryPower) / HOURS_PER_YEAR;
  const e = EMISSIONS_T_PER_MWH;
  return plan.dispatch.optimized.map((r, t) => {
    const hour = Number(r.timestamp.slice(11, 13));
    const costRs = capexPerHour + r.grid * gridPriceAt(hour) + r.hydro * TECH.hydro.variablePerMWh + r.backup * VALUE_OF_LOST_LOAD;
    const co2T = r.solar * e.solar + r.wind * e.wind + r.hydro * e.hydro + r.grid * e.grid + r.backup * DIESEL_BACKUP_T_PER_MWH +
      (rooftopUsedMW?.[t] ?? 0) * e.solar;
    return { costRs, co2T };
  });
}

/** Running totals through one week: entry h is the total from the week's first hour to hour h. */
export function runningTotals(ledger: { costRs: number; co2T: number }[], indices: number[]) {
  const cost: number[] = [];
  const co2: number[] = [];
  let c = 0, k = 0;
  for (const i of indices) {
    const l = ledger[i];
    c += l?.costRs ?? 0;
    k += l?.co2T ?? 0;
    cost.push(c);
    co2.push(k);
  }
  return { cost, co2 };
}

/** Indices of one modelled week's hours in the plan's rows, in order. */
export function weekIndices(plan: PlanResult, week: number): number[] {
  const out: number[] = [];
  plan.dispatch.optimized.forEach((r, i) => { if (r.week === week) out.push(i); });
  return out;
}

/** The week with the highest hour of demand: the one the page opens on. */
export function busiestWeek(plan: PlanResult): number {
  let best = 0, peak = -Infinity;
  for (const r of plan.dispatch.optimized) if (r.demand > peak) { peak = r.demand; best = r.week; }
  return best;
}

/**
 * The annual cost of rooftop panels at the model's own solar price (capital annualised over the
 * panels' life at the model's interest rate, plus fixed O&M): the same constants the planner uses
 * for solar farms. Rs crore a year.
 */
export function rooftopCostCrorePerYear(mw: number) {
  return (mw * annualisedCosts().solar) / 1e7;
}
export const SOLAR_PRICE = { crorePerMW: TECH.solar.capexPerMW / 1e7, years: TECH.solar.lifeYears, ratePct: FINANCE.waccPct };

// ---- Scales -----------------------------------------------------------------------------------------

/** A clean step (1, 2, 2.5 or 5 times a power of ten) that splits `range` into about `target` parts. */
export function niceStep(range: number, target = 4) {
  if (!(range > 0)) return 1;
  const raw = range / target;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

/** A domain rounded out to clean steps, and its ticks. */
export function niceDomain(lo: number, hi: number, target = 4) {
  const step = niceStep(Math.max(1e-9, hi - lo), target);
  const a = Math.floor(lo / step) * step;
  const b = Math.max(a + step, Math.ceil(hi / step) * step);
  const ticks: number[] = [];
  for (let v = a; v <= b + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return { lo: a, hi: b, step, ticks };
}

// ---- Constraint checks on the changed plan, from its hourly rows -----------------------------------

export interface CheckSummary {
  hours: number;
  balance: { ok: boolean; worstGapMW: number; sameDemand: boolean; backupHours: number };
  battery: { ok: boolean; built: boolean; maxSocMWh: number; capacityMWh: number; maxFlowMW: number; powerMW: number; worstStepMWh: number };
  imports: { ok: boolean; peakMW: number; limitMW: number };
  weather: { ok: boolean; worstExcessMW: number };
  build: { ok: boolean; solarShare: number; windShare: number; batteryShare: number };
}

/** The hourly series a plan was solved on (the changed demand, and the weather). */
export interface SolvedSeries { demandMW: number[]; solarCF: number[]; windCF: number[] }

/**
 * Re-checks the solved plan the way the repository's tests do: power balance every hour, the battery's
 * limits and its hour-to-hour energy, the import limit, solar and wind within the weather, and the
 * build within the region's limits. `series` holds the changed demand and the weather the plan was
 * solved on.
 */
export function checkPlan(plan: PlanResult, series: SolvedSeries, region: Region): CheckSummary {
  const rows = plan.dispatch.optimized;
  const cap = plan.plan.optimized;
  const eta = { c: TECH.battery.chargeEff, d: TECH.battery.dischargeEff };
  const tol = (x: number) => 1e-5 * Math.max(1, Math.abs(x));

  let worstGap = 0, demandDiff = 0, backupHours = 0;
  let maxSoc = 0, maxFlow = 0, worstStep = 0;
  let peakImport = 0, worstExcess = 0;
  let balanceOk = true, batteryOk = true, importsOk = true, weatherOk = true;
  const S = region.existing.solarMW + cap.newSolarMW;
  const W = region.existing.windMW + cap.newWindMW;
  // The LP links each week's first hour to its last; find each week's first and last row.
  const first = new Map<number, number>();
  const last = new Map<number, number>();
  rows.forEach((r, t) => { if (!first.has(r.week)) first.set(r.week, t); last.set(r.week, t); });

  rows.forEach((r, t) => {
    const supplied = r.solar + r.wind + r.hydro + r.grid + r.batteryDischarge - r.batteryCharge + r.backup;
    const gap = Math.abs(supplied - r.demand);
    worstGap = Math.max(worstGap, gap);
    if (gap > tol(r.demand)) balanceOk = false;
    // The plan served exactly the changed demand (a missing hour counts as a mismatch).
    const diff = Math.abs(r.demand - series.demandMW[t]);
    demandDiff = Number.isFinite(diff) ? Math.max(demandDiff, diff) : Infinity;
    if (r.backup > 0.5) backupHours++;

    maxSoc = Math.max(maxSoc, r.soc);
    maxFlow = Math.max(maxFlow, r.batteryCharge, r.batteryDischarge);
    if (r.soc > cap.batteryMWh + tol(cap.batteryMWh) || r.batteryCharge > cap.batteryMW + tol(cap.batteryMW) ||
      r.batteryDischarge > cap.batteryMW + tol(cap.batteryMW)) batteryOk = false;
    // Energy carries over hour to hour; the first hour of each week follows its last (as in the LP).
    const prev = t === first.get(r.week) ? (last.get(r.week) ?? t) : t - 1;
    const step = Math.abs(r.soc - rows[prev].soc - eta.c * r.batteryCharge + r.batteryDischarge / eta.d);
    worstStep = Math.max(worstStep, step);
    if (step > tol(cap.batteryMWh)) batteryOk = false;

    peakImport = Math.max(peakImport, r.grid);
    if (r.grid > region.gridImportLimitMW + tol(region.gridImportLimitMW)) importsOk = false;

    const excess = Math.max(r.solar - series.solarCF[t] * S, r.wind - series.windCF[t] * W, 0);
    worstExcess = Math.max(worstExcess, excess);
    if (excess > tol(Math.max(S, W))) weatherOk = false;
  });

  const sameDemand = rows.length === series.demandMW.length && demandDiff <= 1e-9;
  const share = (v: number, max: number) => (max > 0 ? v / max : 0);
  return {
    hours: rows.length,
    balance: { ok: balanceOk && sameDemand, worstGapMW: worstGap, sameDemand, backupHours },
    battery: { ok: batteryOk, built: cap.batteryMWh > 0.5, maxSocMWh: maxSoc, capacityMWh: cap.batteryMWh, maxFlowMW: maxFlow, powerMW: cap.batteryMW, worstStepMWh: worstStep },
    imports: { ok: importsOk, peakMW: peakImport, limitMW: region.gridImportLimitMW },
    weather: { ok: weatherOk, worstExcessMW: worstExcess },
    build: {
      ok: cap.newSolarMW <= region.maxNew.solarMW + 1e-6 && cap.newWindMW <= region.maxNew.windMW + 1e-6 && cap.batteryMWh <= region.maxNew.batteryMWh + 1e-6,
      solarShare: share(cap.newSolarMW, region.maxNew.solarMW),
      windShare: share(cap.newWindMW, region.maxNew.windMW),
      batteryShare: share(cap.batteryMWh, region.maxNew.batteryMWh),
    },
  };
}
