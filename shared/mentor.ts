// EnerJeePT: answers questions about one solved plan from that plan's own numbers.
//
// The page passes in a MentorContext, the figures of the run on screen. Demo mode (no API key, and
// the public site) answers here, deterministically: it picks the question's topic, quotes the
// context's figures and says plainly when a question is outside the model. Every figure in a demo
// answer is a Fact of the context or a constant of the model, and checkFigures() measures that for
// any answer text, a language model's included.

import { REGIONS, getRegion, TECH, GRID, VALUE_OF_LOST_LOAD, EMISSIONS_T_PER_MWH, FINANCE } from "./model/regions";
import { annualisedCosts, gridPriceAt, impliedCarbonPrice, DIESEL_BACKUP_T_PER_MWH } from "./model/lp";
import { lcoe } from "./model/baseline";
import type { Allowed, Capacity } from "./model/types";
import type { PlanResult } from "./model/planner";

// ---- The context ------------------------------------------------------------------------------------

/** Rs crore a year, by what the money pays for. */
export interface CostBreakdown { solar: number; wind: number; battery: number; grid: number; hydro: number; backup: number }

export interface WeekFigures { label: string; renewablePct: number; curtailmentPct: number }

export interface MentorContext {
  // Saved by the planner (client/src/lib/plan-store.ts): keep these names and units.
  region?: string;
  optimizedCost?: number;          // Rs per MWh
  baselineCost?: number;           // Rs per MWh
  optimizedEmissions?: number;     // t CO2 a year
  baselineEmissions?: number;      // t CO2 a year
  renewableShare?: number;         // % of demand
  baselineRenewableShare?: number; // % of demand
  reliability?: number;            // % of demand met without diesel backup
  newSolarMW?: number;
  newWindMW?: number;
  batteryMWh?: number;
  batteryMW?: number;
  curtailment?: number;            // % of the solar and wind that could be produced
  carbonPriceRsPerTonne?: number;

  // Added from the full plan by buildMentorContext. All optional: answers use what is there.
  state?: string;
  year?: number;
  costWeight?: number;
  allowed?: Allowed;
  peakDemandMW?: number;
  demandGWh?: number;
  gridImportLimitMW?: number;
  existing?: { solarMW: number; windMW: number; hydroMW: number };
  maxNew?: { solarMW: number; windMW: number; batteryMWh: number };
  baselineSolarMW?: number;
  baselineWindMW?: number;
  baselineReliability?: number;
  baselineCurtailment?: number;
  costBreakdown?: CostBreakdown;
  baselineCostBreakdown?: CostBreakdown;
  gridImportGWh?: number;
  baselineGridImportGWh?: number;
  peakGridImportMW?: number;
  /** Hours a year imports sit at the connection limit (modelled hours scaled to the year). */
  hoursAtImportLimit?: number;
  /** Share of imported energy that arrives 18:00 to 23:00, %. */
  gridEveningSharePct?: number;
  batteryCyclesPerYear?: number;
  /** Share of battery charging while the sun is up, %. */
  batteryChargeSunPct?: number;
  /** Share of battery output when there is no sun, %. */
  batteryDischargeDarkPct?: number;
  /** Hour of the day (0-23) with the most battery output. */
  batteryPeakDischargeHour?: number;
  /** Battery output as a share of demand, %. */
  batteryShareOfDemandPct?: number;
  /** Full-year capacity factors, %. */
  solarCFPct?: number;
  windCFPct?: number;
  /** Levelised cost of new solar and wind at those capacity factors, Rs per MWh. */
  solarLcoe?: number;
  windLcoe?: number;
  /** Share of the wind the plan uses that arrives with no sun, %. */
  windNightSharePct?: number;
  curtailedGWh?: number;
  /** Share of curtailed energy that falls 10:00 to 16:00, %. */
  curtailmentMiddaySharePct?: number;
  weekly?: WeekFigures[];
  backupHours?: number;
  baselineBackupHours?: number;
  baselineBackupMWh?: number;
  lp?: { variables: number; constraints: number; solveMs: number; hours: number; weeks: number };
  /** Where the demand series comes from, as the data describes it (quoted, never paraphrased). */
  demandSource?: string;
}

/** The part of a region's prepared inputs the context reads (client/public/data/inputs/<region>.json). */
export interface MentorInputs {
  year?: number;
  solarCF?: number[];
  annualSolarCF?: number;
  annualWindCF?: number;
  region?: { maxNew?: { solarMW: number; windMW: number; batteryMWh: number } };
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const sum = (xs: number[]) => xs.reduce((s, v) => s + v, 0);
const hourOf = (timestamp: string) => Number(timestamp.slice(11, 13));
const pct = (part: number, whole: number) => (whole > 1e-9 ? (100 * part) / whole : undefined);

/** The cost weight (0..1) whose implied carbon price this is: the planner saves only the price. */
export function weightFromCarbonPrice(price: number): number {
  if (!finite(price) || price <= 0) return 1;
  // impliedCarbonPrice falls as the weight rises; bisect for the weight that gives this price.
  let lo = 0, hi = 1;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (impliedCarbonPrice(mid) > price) lo = mid; else hi = mid;
  }
  return Math.round(((lo + hi) / 2) * 1000) / 1000;
}

type Rows = PlanResult["dispatch"]["optimized"];

function breakdown(cap: Capacity, rows: Rows, hourWeight: number): CostBreakdown {
  const a = annualisedCosts();
  let grid = 0, hydro = 0, backup = 0;
  for (const r of rows) {
    grid += r.grid * gridPriceAt(hourOf(r.timestamp));
    hydro += r.hydro * TECH.hydro.variablePerMWh;
    backup += r.backup * VALUE_OF_LOST_LOAD;
  }
  const cr = (rs: number) => rs / 1e7;
  return {
    solar: cr(cap.newSolarMW * a.solar),
    wind: cr(cap.newWindMW * a.wind),
    battery: cr(cap.batteryMWh * a.batteryEnergy + cap.batteryMW * a.batteryPower),
    grid: cr(grid * hourWeight),
    hydro: cr(hydro * hourWeight),
    backup: cr(backup * hourWeight),
  };
}

/** The headline figures the planner saves (the same fields as plan-store's rememberPlan). */
export function headlineContext(plan: PlanResult): MentorContext {
  const o = plan.metrics.optimized, b = plan.metrics.baseline;
  return {
    region: plan.region.name,
    optimizedCost: o.costPerMWh,
    baselineCost: b.costPerMWh,
    optimizedEmissions: o.emissionsTonnesPerYear,
    baselineEmissions: b.emissionsTonnesPerYear,
    renewableShare: o.renewableSharePct,
    baselineRenewableShare: b.renewableSharePct,
    reliability: o.reliabilityPct,
    newSolarMW: plan.plan.optimized.newSolarMW,
    newWindMW: plan.plan.optimized.newWindMW,
    batteryMWh: plan.plan.optimized.batteryMWh,
    batteryMW: plan.plan.optimized.batteryMW,
    curtailment: o.curtailmentPct,
    carbonPriceRsPerTonne: plan.solver.impliedCarbonPriceRsPerTonne,
  };
}

/**
 * Everything EnerJeePT may quote about a solved plan: the headline figures plus what the plan's own
 * hourly rows show (when the battery charges, when imports arrive, where curtailment falls). Pass the
 * region's inputs for capacity factors and the hours with sun.
 */
export function buildMentorContext(
  plan: PlanResult,
  opts: { costWeight?: number; allowed?: Allowed; inputs?: MentorInputs } = {},
): MentorContext {
  const ctx = headlineContext(plan);
  const rows = plan.dispatch.optimized;
  const base = plan.dispatch.baseline;
  const n = rows.length;
  if (n === 0) return ctx;
  const w = 8760 / n;
  const o = plan.metrics.optimized, b = plan.metrics.baseline;
  const cap = plan.plan.optimized;
  const region = plan.region;
  const limit = region.gridImportLimitMW;
  const inputs = opts.inputs;
  const sun = inputs?.solarCF && inputs.solarCF.length === n ? inputs.solarCF : undefined;
  const meta = getRegion(region.name);

  const demand = sum(rows.map((r) => r.demand));
  const charge = sum(rows.map((r) => r.batteryCharge));
  const discharge = sum(rows.map((r) => r.batteryDischarge));
  const grid = sum(rows.map((r) => r.grid));
  const wind = sum(rows.map((r) => r.wind));
  const curtailed = sum(rows.map((r) => r.curtailed));
  const atLimit = (v: number) => v >= limit - Math.max(0.5, limit * 1e-3);

  const dischargeByHour = new Array(24).fill(0);
  let gridEvening = 0, curtMidday = 0, chargeSun = 0, dischargeDark = 0, windDark = 0, hoursAtLimit = 0;
  let backupHours = 0, baseBackupHours = 0, baseBackupMWh = 0;
  rows.forEach((r, t) => {
    const h = hourOf(r.timestamp);
    dischargeByHour[h] += r.batteryDischarge;
    if (h >= 18 && h < 23) gridEvening += r.grid;
    if (h >= 10 && h < 16) curtMidday += r.curtailed;
    if (atLimit(r.grid)) hoursAtLimit++;
    if (r.backup > 0.5) backupHours++;
    if (sun) {
      if (sun[t] > 1e-3) chargeSun += r.batteryCharge;
      else { dischargeDark += r.batteryDischarge; windDark += r.wind; }
    }
  });
  base.forEach((r) => {
    if (r.backup > 0.5) baseBackupHours++;
    baseBackupMWh += r.backup;
  });

  const weekly: WeekFigures[] = plan.weeks.map((wk, i) => {
    const rs = rows.filter((r) => r.week === i);
    const d = sum(rs.map((r) => r.demand));
    const ren = sum(rs.map((r) => r.solar + r.wind + r.hydro - r.batteryCharge + r.batteryDischarge));
    const avail = sum(rs.map((r) => r.solar + r.wind + r.curtailed));
    return {
      label: wk.label,
      renewablePct: pct(ren, d) ?? 0,
      curtailmentPct: Math.max(0, pct(sum(rs.map((r) => r.curtailed)), avail) ?? 0),
    };
  });

  const solarCF = inputs?.annualSolarCF;
  const windCF = inputs?.annualWindCF;
  const year = finite(inputs?.year) ? inputs!.year : Number(rows[0].timestamp.slice(0, 4));
  const peakHour = discharge > 1e-6 ? dischargeByHour.indexOf(Math.max(...dischargeByHour)) : undefined;

  return {
    ...ctx,
    state: region.state,
    year: finite(year) ? year : undefined,
    costWeight: finite(opts.costWeight) ? opts.costWeight : weightFromCarbonPrice(plan.solver.impliedCarbonPriceRsPerTonne),
    allowed: opts.allowed,
    peakDemandMW: region.peakDemandMW,
    demandGWh: (demand * w) / 1000,
    gridImportLimitMW: limit,
    existing: { ...region.existing },
    maxNew: inputs?.region?.maxNew ?? meta?.maxNew,
    baselineSolarMW: plan.plan.baseline.newSolarMW,
    baselineWindMW: plan.plan.baseline.newWindMW,
    baselineReliability: b.reliabilityPct,
    baselineCurtailment: b.curtailmentPct,
    costBreakdown: breakdown(cap, rows, w),
    baselineCostBreakdown: breakdown(plan.plan.baseline, base, w),
    gridImportGWh: o.gridImportGWh,
    baselineGridImportGWh: b.gridImportGWh,
    peakGridImportMW: o.peakGridImportMW,
    hoursAtImportLimit: hoursAtLimit * w,
    gridEveningSharePct: pct(gridEvening, grid),
    batteryCyclesPerYear: o.batteryCyclesPerYear,
    batteryChargeSunPct: sun ? pct(chargeSun, charge) : undefined,
    batteryDischargeDarkPct: sun ? pct(dischargeDark, discharge) : undefined,
    batteryPeakDischargeHour: peakHour,
    batteryShareOfDemandPct: pct(discharge, demand),
    solarCFPct: finite(solarCF) ? solarCF * 100 : undefined,
    windCFPct: finite(windCF) ? windCF * 100 : undefined,
    solarLcoe: finite(solarCF) && solarCF > 0 ? lcoe("solar", solarCF) : undefined,
    windLcoe: finite(windCF) && windCF > 0 ? lcoe("wind", windCF) : undefined,
    windNightSharePct: sun ? pct(windDark, wind) : undefined,
    curtailedGWh: (curtailed * w) / 1000,
    curtailmentMiddaySharePct: pct(curtMidday, curtailed),
    weekly,
    backupHours: backupHours * w,
    baselineBackupHours: baseBackupHours * w,
    baselineBackupMWh: baseBackupMWh * w,
    lp: {
      variables: plan.solver.variables, constraints: plan.solver.constraints, solveMs: plan.solver.solveMs,
      hours: plan.solver.hoursModelled, weeks: plan.weeks.length,
    },
    demandSource: plan.demandSource || undefined,
  };
}

// ---- Facts: every figure an answer may quote, formatted once -----------------------------------------

/** The side-panel element that shows a figure, so the page can light it when the figure is hovered. */
export type PanelKey =
  | "cost" | "co2" | "renewables" | "solar" | "wind" | "battery" | "soc" | "grid" | "dispatch"
  | "reliability" | "curtailment" | "weight";

export interface Fact {
  id: string;
  /** What the figure is, in words (for the language model's fact sheet). */
  label: string;
  /** The value in the unit it is quoted in. */
  value: number;
  /** As quoted: "₹3,042", "1,352 MW", "82.6%". */
  text: string;
  panel?: PanelKey;
}

type Facts = Record<string, Fact>;

const NF0 = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const NF1 = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const NF2 = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const clean = (v: number) => (Math.abs(v) < 1e-9 ? 0 : v);
const n0 = (v: number) => NF0.format(clean(v));
const n1 = (v: number) => NF1.format(clean(v));
const n2 = (v: number) => NF2.format(clean(v));
const round10 = (v: number) => Math.round(v / 10) * 10;
/** Small counts in words, larger ones in figures. */
const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const count = (k: number) => (Number.isInteger(k) && k >= 0 && k < WORDS.length ? WORDS[k] : n0(k));
const clock = (h: number) => `${String(h).padStart(2, "0")}:00`;

const ROUND_TRIP = TECH.battery.chargeEff * TECH.battery.dischargeEff;
/** Cost weights the what-if answers quote a carbon price for. */
const WEIGHT_STEPS = [0, 0.25, 0.5, 0.75, 1];

export const COST_PARTS: { key: keyof CostBreakdown; label: string; short: string }[] = [
  { key: "solar", label: "the new solar", short: "New solar" },
  { key: "wind", label: "the new wind", short: "New wind" },
  { key: "battery", label: "the batteries", short: "Batteries" },
  { key: "grid", label: "energy imported from the grid", short: "Grid energy" },
  { key: "hydro", label: "running the existing hydro", short: "Hydro running cost" },
  { key: "backup", label: "diesel backup", short: "Diesel backup" },
];

/** Every figure the context supports, plus the model constants answers may cite. */
export function mentorFacts(ctx: MentorContext): Record<string, Fact> {
  const F: Record<string, Fact> = {};
  const add = (id: string, label: string, value: number | undefined, text: (v: number) => string, panel?: PanelKey) => {
    if (finite(value)) F[id] = { id, label, value, text: text(value), panel };
  };
  const rs = (v: number) => `₹${n0(v)}`;
  const kt = (v: number) => `${n1(v)} kt`;
  const p1 = (v: number) => `${n1(v)}%`;
  const p0 = (v: number) => `${n0(v)}%`;
  const mw = (v: number) => `${n0(v)} MW`;
  const mwh = (v: number) => `${n0(v)} MWh`;
  const gwh = (v: number) => `${v < 10 ? n1(v) : n0(v)} GWh`;
  const crore = (v: number) => `₹${n0(v)} crore`;
  const hrs = (v: number) => `${n0(v)} hours`;

  // Headline figures
  add("year", "Weather year", ctx.year, (v) => String(v));
  add("weight", "Cost weight (0 = CO₂ only, 1 = cost only)", ctx.costWeight, (v) => v.toFixed(2), "weight");
  if (finite(ctx.carbonPriceRsPerTonne)) add("carbonPrice", "CO₂ price implied by the cost weight, Rs a tonne", round10(ctx.carbonPriceRsPerTonne), rs, "weight");
  add("cost", "Cost per MWh, optimised plan", ctx.optimizedCost, rs, "cost");
  add("baselineCost", "Cost per MWh, rule of thumb", ctx.baselineCost, rs, "cost");
  if (finite(ctx.optimizedCost) && finite(ctx.baselineCost) && ctx.baselineCost > 0) {
    add("costDiffPct", "Cost difference from the rule of thumb, %", (100 * Math.abs(ctx.baselineCost - ctx.optimizedCost)) / ctx.baselineCost, p1, "cost");
  }
  if (finite(ctx.optimizedEmissions)) add("co2", "CO₂ a year, optimised plan, kt", ctx.optimizedEmissions / 1000, kt, "co2");
  if (finite(ctx.baselineEmissions)) add("baselineCo2", "CO₂ a year, rule of thumb, kt", ctx.baselineEmissions / 1000, kt, "co2");
  if (finite(ctx.optimizedEmissions) && finite(ctx.baselineEmissions)) {
    add("co2Diff", "CO₂ difference from the rule of thumb, kt a year", Math.abs(ctx.baselineEmissions - ctx.optimizedEmissions) / 1000, kt, "co2");
    if (ctx.baselineEmissions > 0) add("co2DiffPct", "CO₂ difference from the rule of thumb, %", (100 * Math.abs(ctx.baselineEmissions - ctx.optimizedEmissions)) / ctx.baselineEmissions, p1, "co2");
  }
  add("renewables", "Share of demand met by solar, wind and hydro, optimised plan", ctx.renewableShare, p1, "renewables");
  add("baselineRenewables", "Share of demand met by solar, wind and hydro, rule of thumb", ctx.baselineRenewableShare, p1, "renewables");
  add("reliability", "Share of demand met without diesel backup, optimised plan", ctx.reliability, (v) => `${n2(v)}%`, "reliability");
  add("baselineReliability", "Share of demand met without diesel backup, rule of thumb", ctx.baselineReliability, (v) => `${n2(v)}%`, "reliability");

  // What it builds
  add("solarNew", "New solar, optimised plan", ctx.newSolarMW, mw, "solar");
  add("windNew", "New wind, optimised plan", ctx.newWindMW, mw, "wind");
  add("batteryMWh", "Battery energy, optimised plan", ctx.batteryMWh, mwh, "battery");
  add("batteryMW", "Battery power, optimised plan", ctx.batteryMW, mw, "battery");
  if (finite(ctx.batteryMWh) && finite(ctx.batteryMW) && ctx.batteryMW > 1e-6) {
    add("batteryHours", "Hours a full battery lasts at full power", ctx.batteryMWh / ctx.batteryMW, (v) => `${n1(v)} hours`, "battery");
  }
  add("baselineSolarNew", "New solar, rule of thumb", ctx.baselineSolarMW, mw, "solar");
  add("baselineWindNew", "New wind, rule of thumb", ctx.baselineWindMW, mw, "wind");
  add("solarExisting", "Solar already installed", ctx.existing?.solarMW, mw);
  add("windExisting", "Wind already installed", ctx.existing?.windMW, mw);
  add("hydroExisting", "Hydro already installed", ctx.existing?.hydroMW, mw);
  add("solarLimit", "Most new solar the region allows", ctx.maxNew?.solarMW, mw, "solar");
  add("windLimit", "Most new wind the region allows", ctx.maxNew?.windMW, mw, "wind");
  add("batteryLimit", "Most battery energy the region allows", ctx.maxNew?.batteryMWh, mwh, "battery");
  add("solarCF", "Solar capacity factor over the year", ctx.solarCFPct, p1, "solar");
  add("windCF", "Wind capacity factor over the year", ctx.windCFPct, p1, "wind");
  add("solarLcoe", "Levelised cost of new solar, Rs per MWh", ctx.solarLcoe, rs, "solar");
  add("windLcoe", "Levelised cost of new wind, Rs per MWh", ctx.windLcoe, rs, "wind");
  add("windNightPct", "Share of the wind used that arrives with no sun", ctx.windNightSharePct, p0, "wind");

  // Demand, cost and its parts
  add("demandGWh", "Demand a year", ctx.demandGWh, gwh);
  add("peakDemand", "Peak demand", ctx.peakDemandMW, mw);
  const cb = ctx.costBreakdown, bb = ctx.baselineCostBreakdown;
  if (cb) {
    const total = sum(Object.values(cb));
    add("totalCost", "Cost a year, optimised plan, Rs crore", total, crore, "cost");
    for (const part of COST_PARTS) {
      add(`cost.${part.key}`, `${part.short}, Rs crore a year`, cb[part.key], crore, "cost");
      add(`share.${part.key}`, `${part.short}, share of the plan's cost`, pct(cb[part.key], total), p0, "cost");
    }
    add("batteryCostShare", "Batteries' share of the plan's cost", pct(cb.battery, total), p1, "battery");
    if (bb) {
      add("baselineTotalCost", "Cost a year, rule of thumb, Rs crore", sum(Object.values(bb)), crore, "cost");
      const capex = (x: CostBreakdown) => x.solar + x.wind + x.battery;
      const opex = (x: CostBreakdown) => x.grid + x.hydro + x.backup;
      add("capexDelta", "Difference in yearly spending on new plant against the rule of thumb, Rs crore", Math.abs(capex(cb) - capex(bb)), crore, "cost");
      add("opexDelta", "Difference in yearly spending on grid energy, hydro and backup against the rule of thumb, Rs crore", Math.abs(opex(cb) - opex(bb)), crore, "cost");
    }
  }
  if (finite(ctx.optimizedCost) && finite(ctx.baselineCost) && finite(ctx.optimizedEmissions) && finite(ctx.baselineEmissions) && finite(ctx.demandGWh)) {
    const tonnes = ctx.baselineEmissions - ctx.optimizedEmissions;
    const extra = (ctx.optimizedCost - ctx.baselineCost) * ctx.demandGWh * 1000;
    if (tonnes > 1 && extra > 0) add("abatement", "Extra cost per tonne of CO₂ avoided against the rule of thumb, Rs", round10(extra / tonnes), rs, "co2");
  }

  // Grid
  add("gridGWh", "Grid imports a year, optimised plan", ctx.gridImportGWh, gwh, "grid");
  add("baselineGridGWh", "Grid imports a year, rule of thumb", ctx.baselineGridImportGWh, gwh, "grid");
  if (finite(ctx.gridImportGWh) && finite(ctx.demandGWh)) add("gridShare", "Grid imports as a share of demand", pct(ctx.gridImportGWh, ctx.demandGWh), p1, "grid");
  add("gridPeak", "Highest import in any hour", ctx.peakGridImportMW, mw, "grid");
  add("gridLimit", "Import connection limit", ctx.gridImportLimitMW, mw, "grid");
  if (finite(ctx.peakGridImportMW) && finite(ctx.gridImportLimitMW)) add("gridPeakPct", "Peak import as a share of the limit", pct(ctx.peakGridImportMW, ctx.gridImportLimitMW), p0, "grid");
  if (finite(ctx.hoursAtImportLimit)) add("hoursAtLimit", "Hours a year at the import limit", round10(ctx.hoursAtImportLimit), hrs, "grid");
  add("gridEvening", "Share of imported energy arriving 18:00 to 23:00", ctx.gridEveningSharePct, p0, "grid");
  if (finite(ctx.gridImportGWh) && finite(ctx.optimizedEmissions) && ctx.optimizedEmissions > 0) {
    add("gridCo2Share", "Grid imports' share of the plan's CO₂", pct(ctx.gridImportGWh * 1000 * EMISSIONS_T_PER_MWH.grid, ctx.optimizedEmissions), p0, "co2");
  }

  // Battery
  add("cycles", "Full battery cycles a year", ctx.batteryCyclesPerYear, n0, "soc");
  add("chargeSun", "Share of battery charging while the sun is up", ctx.batteryChargeSunPct, p0, "soc");
  add("dischargeDark", "Share of battery output with no sun", ctx.batteryDischargeDarkPct, p0, "soc");
  add("batteryShare", "Battery output as a share of demand", ctx.batteryShareOfDemandPct, p1, "soc");

  // Curtailment
  add("curtailment", "Share of possible solar and wind output not used, optimised plan", ctx.curtailment, p1, "curtailment");
  add("baselineCurtailment", "Share of possible solar and wind output not used, rule of thumb", ctx.baselineCurtailment, p1, "curtailment");
  add("curtailedGWh", "Solar and wind not used, a year", ctx.curtailedGWh, gwh, "curtailment");
  add("curtailMidday", "Share of unused output falling 10:00 to 16:00", ctx.curtailmentMiddaySharePct, p0, "curtailment");
  ctx.weekly?.forEach((wk, i) => {
    add(`week${i}.renewables`, `Renewable share in the ${wk.label} week`, wk.renewablePct, p0, "dispatch");
    add(`week${i}.curtailment`, `Share of output not used in the ${wk.label} week`, wk.curtailmentPct, p1, "curtailment");
  });

  // Reliability
  if (finite(ctx.backupHours)) add("backupHours", "Hours a year needing diesel backup, optimised plan", Math.round(ctx.backupHours), hrs, "reliability");
  if (finite(ctx.baselineBackupHours)) add("baselineBackupHours", "Hours a year needing diesel backup, rule of thumb", round10(ctx.baselineBackupHours), hrs, "reliability");
  add("baselineBackupMWh", "Diesel backup a year, rule of thumb", ctx.baselineBackupMWh, mwh, "reliability");

  // The model
  add("lpVariables", "Variables in the linear program", ctx.lp?.variables, n0);
  add("lpConstraints", "Constraints in the linear program", ctx.lp?.constraints, n0);
  add("solveMs", "Time HiGHS took to solve it", ctx.lp?.solveMs, (v) => `${n0(Math.max(1, v))} ms`);
  add("hoursModelled", "Hours modelled", ctx.lp?.hours, n0);
  if (finite(ctx.lp?.hours) && ctx.lp!.hours > 0) add("weekSpan", "Weeks of the year each modelled week stands for", 8760 / ctx.lp!.hours, n0);
  add("regions", "Regions in the model", REGIONS.length, n0);

  // Constants of the model (shared/model/regions.ts and lp.ts)
  add("k.gridCo2", "Grid emission factor, t CO₂ per MWh", EMISSIONS_T_PER_MWH.grid, (v) => `${v} t`);
  add("k.dieselCo2", "Diesel backup emission factor, t CO₂ per MWh", DIESEL_BACKUP_T_PER_MWH, (v) => `${v} t`);
  add("k.voll", "Cost of diesel backup, Rs per MWh", VALUE_OF_LOST_LOAD, rs);
  add("k.roundTrip", "Battery round-trip efficiency, %", ROUND_TRIP * 100, p0);
  add("k.roundTripMWh", "MWh returned per MWh stored", ROUND_TRIP, (v) => `${v.toFixed(2)} MWh`);
  add("k.batteryCapex", "Battery capital cost, Rs crore per MWh", TECH.battery.capexPerMWh / 1e7, (v) => `₹${v.toFixed(1)} crore`);
  add("k.solarCapex", "Solar capital cost, Rs crore per MW", TECH.solar.capexPerMW / 1e7, (v) => `₹${v.toFixed(1)} crore`);
  add("k.windCapex", "Wind capital cost, Rs crore per MW", TECH.wind.capexPerMW / 1e7, (v) => `₹${v.toFixed(1)} crore`);
  add("k.tariffEvening", "Grid tariff 18:00 to 23:00, Rs per MWh", gridPriceAt(19), rs);
  add("k.tariffMidday", "Grid tariff 10:00 to 16:00, Rs per MWh", gridPriceAt(12), rs);
  add("k.tariffBase", "Grid tariff at other hours, Rs per MWh", GRID.basePricePerMWh, rs);
  add("k.lifeSolar", "Solar and wind life, years", TECH.solar.lifeYears, n0);
  add("k.lifeBattery", "Battery life, years", TECH.battery.lifeYears, n0);
  add("k.wacc", "Cost of capital, %", FINANCE.waccPct, p0);
  for (const w of WEIGHT_STEPS) {
    add(`weightAt${w}`, `Cost weight ${w.toFixed(2)}`, w, (v) => v.toFixed(2), "weight");
    add(`carbonPriceAt${w}`, `CO₂ price at cost weight ${w.toFixed(2)}, Rs a tonne`, round10(impliedCarbonPrice(w)), rs, "weight");
  }
  return F;
}

// ---- Answers ---------------------------------------------------------------------------------------

export type Intent =
  | "summary" | "cost" | "mix" | "battery" | "emissions" | "curtailment" | "grid" | "reliability"
  | "compare" | "whatif" | "method" | "help" | "outside";

export type MentorAction =
  | { type: "region"; region: string }
  | { type: "weight"; weight: number }
  | { type: "allow"; tech: keyof Allowed };

export type Segment =
  | { kind: "text"; text: string }
  | { kind: "fig"; text: string; fact: string; panel?: PanelKey }
  | { kind: "link"; text: string; href: string }
  | { kind: "action"; text: string; action: MentorAction };

/** A small figure drawn from the plan's hourly rows, under the answer. */
export type AnswerFigure = "cost-split" | "mix-day" | "battery-day" | "grid-duration" | "curtailment-weeks";

export interface MentorAnswer {
  intent: Intent;
  outside: boolean;
  paragraphs: Segment[][];
  figure?: AnswerFigure;
  followUps: string[];
}

type Part = string | number | Fact | Segment | Segment[] | undefined | null | false;

/** A sentence as segments: strings become text, facts become quoted figures. */
function t(strings: TemplateStringsArray, ...parts: Part[]): Segment[] {
  const out: Segment[] = [];
  const push = (p: Part) => {
    if (p === undefined || p === null || p === false) return;
    if (Array.isArray(p)) { p.forEach(push); return; }
    if (typeof p === "string" || typeof p === "number") { if (String(p)) out.push({ kind: "text", text: String(p) }); return; }
    if ("kind" in p) { out.push(p); return; }
    out.push({ kind: "fig", text: p.text, fact: p.id, panel: p.panel });
  };
  strings.forEach((s, i) => { push(s); if (i < parts.length) push(parts[i]); });
  return out;
}

/** Sentences into one paragraph. */
function para(...sentences: (Segment[] | false | undefined | null)[]): Segment[] {
  const out: Segment[] = [];
  for (const s of sentences) {
    if (!s || s.length === 0) continue;
    if (out.length) out.push({ kind: "text", text: " " });
    out.push(...s);
  }
  return out;
}

/** Items into "a, b and c". */
function list(items: Segment[][]): Segment[] {
  const out: Segment[] = [];
  items.forEach((it, i) => {
    if (i > 0) out.push({ kind: "text", text: i === items.length - 1 ? " and " : ", " });
    out.push(...it);
  });
  return out;
}

const link = (text: string, href: string): Segment => ({ kind: "link", text, href });
const act = (text: string, action: MentorAction): Segment => ({ kind: "action", text, action });

/** "1,352 MW of solar, 1,445 MW of wind and 1,826 MWh of batteries", from what the plan builds. */
function buildList(F: Record<string, Fact>, ctx: MentorContext): Segment[] | undefined {
  const items: Segment[][] = [];
  if (F.solarNew && ctx.newSolarMW! >= 1) items.push(t`${F.solarNew} of solar`);
  if (F.windNew && ctx.newWindMW! >= 1) items.push(t`${F.windNew} of wind`);
  if (F.batteryMWh && ctx.batteryMWh! >= 1) items.push(t`${F.batteryMWh} of batteries`);
  return items.length ? list(items) : undefined;
}

/** What the rule of thumb builds: "2,366 MW of solar and no wind". */
function baselineBuild(ctx: MentorContext, F: Facts): Segment[] {
  const solar = (ctx.baselineSolarMW ?? 0) >= 1, wind = (ctx.baselineWindMW ?? 0) >= 1;
  if (solar && wind) return t`${F.baselineSolarNew} of solar and ${F.baselineWindNew} of wind`;
  if (solar) return t`${F.baselineSolarNew} of solar and no wind`;
  if (wind) return t`${F.baselineWindNew} of wind and no solar`;
  return t`no new solar or wind`;
}

const weekName = (label: string) => label.split(" (")[0].toLowerCase();

const SUGGEST = {
  cost: "What drives the cost?",
  mix: "Why this mix of solar and wind?",
  battery: "What does the battery do?",
  noBattery: "Why does it build no battery?",
  emissions: "How much CO₂ does it save?",
  curtailment: "How much solar and wind is curtailed?",
  grid: "When does it import from the grid?",
  reliability: "How reliable is it?",
  compare: "How does it compare with the rule of thumb?",
  whatifBattery: "What if batteries cost more?",
  whatifCo2: "What if CO₂ counted for more?",
  method: "How is the plan worked out?",
} as const;

const batteryQuestion = (ctx?: MentorContext) => (ctx && finite(ctx.batteryMWh) && ctx.batteryMWh < 1 ? SUGGEST.noBattery : SUGGEST.battery);

/** Questions worth asking about this plan, in the order a newcomer might ask them. */
export function suggestedQuestions(ctx?: MentorContext): string[] {
  return [SUGGEST.cost, SUGGEST.mix, batteryQuestion(ctx), SUGGEST.emissions, SUGGEST.curtailment, SUGGEST.grid, SUGGEST.reliability, SUGGEST.compare, SUGGEST.whatifBattery];
}

function followUpsFor(intent: Intent, ctx: MentorContext): string[] {
  const battery = batteryQuestion(ctx);
  const map: Record<Intent, string[]> = {
    summary: [SUGGEST.cost, battery, SUGGEST.compare],
    cost: [SUGGEST.compare, SUGGEST.grid, SUGGEST.whatifBattery],
    mix: [battery, SUGGEST.curtailment, SUGGEST.emissions],
    battery: [SUGGEST.curtailment, SUGGEST.whatifBattery, SUGGEST.grid],
    emissions: [SUGGEST.whatifCo2, SUGGEST.grid, SUGGEST.cost],
    curtailment: [battery, SUGGEST.mix],
    grid: [SUGGEST.reliability, SUGGEST.emissions],
    reliability: [SUGGEST.grid, battery],
    compare: [SUGGEST.cost, SUGGEST.mix],
    whatif: [SUGGEST.cost, battery],
    method: [SUGGEST.compare, SUGGEST.cost],
    help: [SUGGEST.cost, SUGGEST.mix, battery],
    outside: [SUGGEST.cost, battery, SUGGEST.emissions],
  };
  return map[intent];
}

// ---- Which question is it? ------------------------------------------------------------------------------

/** Topics the model does not have, with the reason in words. */
const OUTSIDE_TOPICS: { test: RegExp; why: string }[] = [
  { test: /\b(nuclear|coal|gas[- ]fired|gas plant|gas turbine|thermal (plant|power|station)|hydrogen|geothermal|biomass|biogas|tidal|wave power|wave energy|pumped (hydro|storage)|new dams?)\b/, why: "It can only add solar, wind and batteries; the existing hydro is fixed, and other ways of making power are not in it." },
  { test: /\b(forecast|predict|future price|next (year|decade|month)|in 20[3-9]\d|by 20[3-9]\d|tomorrow|weather (today|tonight))\b/, why: "It uses one year of hourly weather and fixed costs; it does not forecast prices, demand or weather." },
  { test: /\b(my (house|home|roof|bill|flat|apartment|family)|household|residential bill|electricity bill)\b/, why: "It plans a region's supply, not a household's. The Smart City page adds rooftop solar to a whole city's demand." },
  { test: /\b(transmission lines?|substations?|voltage|frequency|inertia|network model|power flow|load flow)\b/, why: "It treats the wider grid as one connection with an import limit; it has no network, voltage or frequency model." },
  { test: /\b(jobs?|employment|land use|land|acres?|hectares?|water use|subsid(y|ies)|policy|policies|regulation|politic\w*|election|government)\b/, why: "It counts cost and CO₂ only; jobs, land, water and policy are not in it." },
];

/** Never about the plan, whatever else the question mentions. */
const ALWAYS_OFF = /\b(joke|poem|essay|story|song|lyrics|recipe|homework|translate|write (me )?(an? )?(code|program|email|letter))\b/;
/** Off topic unless the question is also about energy. */
const OFF_TOPIC = /\b(stocks?|sensex|nifty|share price|crypto|bitcoin|ethereum|cricket|football|ipl|match score|cook(ing)?|bake|bread|movie|film|horoscope|holiday|hotel|flights?|visa|doctor|medicine|disease|covid|python|javascript|programming|capital of|celebrity|news|dating)\b/;

const WHATIF = /\b(what if|what happens if|what would happen|suppose|imagine|if (i|we|you|the|there)\b.*\b(were|was|had|did|doubled|halved|changed|added|removed|increased|decreased|cost|costs)\b|could (it|the plan|we)\b|would (it|the plan) (change|look)|cheaper batteries|battery prices?|price of batteries|double|halve)/;

const KEYWORDS: Record<Exclude<Intent, "summary" | "whatif" | "help" | "outside">, [RegExp, number][]> = {
  curtailment: [[/curtail/, 3], [/\b(spill|spilled|spilt|wasted?|unused|surplus|excess|thrown away|dump)/, 2]],
  battery: [[/batter|storage|\bstore|stored|\bcharg|discharg|state of charge|\bsoc\b|cycles?\b/, 2]],
  grid: [[/\bimport/, 3], [/\bgrid\b|connection|interconnect|buy(ing)? power|purchase/, 2]],
  reliability: [[/reliab|backup|back-up|diesel|blackout|outage|shortfall|shortage|unmet|lights on|loss of load|secure|security of supply/, 3]],
  emissions: [[/emission|co2|carbon|greenhouse|\bghg\b|pollut|climate|footprint|tonnes?\b|\bclean(er)?\b|\bgreen(er)?\b|abatement/, 2]],
  compare: [[/rule of thumb|baseline|heuristic|naive/, 3], [/compar|versus|\bvs\b|better than|worse than|the other plan|without (an )?optimi/, 2]],
  mix: [[/\bmix\b|solar|\bsun\b|wind|turbine|panel|\bpv\b|capacity factor|renewable|hydro|\bbuild|\bbuilt|capacity|generat|season|monsoon|winter|summer|week/, 2]],
  cost: [[/cost|cheap|expens|price|rupee|₹|crore|afford|spend|money|tariff|per mwh|budget|\bbill\b|lcoe|dear(er)?\b/, 2]],
  method: [[/how (does|do|is|was) (it|this|the (model|optimi[sz]er|plan|planner|solver)) (work|computed|calculated|solved|made|worked out|decided)|linear program|\blp\b|highs|solver|methodolog|assumption|representative weeks?|variables|constraints|nasa|weather data|data source/, 3]],
};

/** Ties go to the more specific topic. */
const PRIORITY: Intent[] = ["curtailment", "battery", "grid", "reliability", "emissions", "compare", "method", "mix", "cost"];

export interface Classified {
  intent: Intent;
  /** For "outside": why, in words, when the topic is a known gap of the model. */
  why?: string;
  /** A region named in the question other than the one on screen. */
  otherRegion?: string;
}

function normalise(q: string) {
  return q.toLowerCase().replace(/co₂/g, "co2").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** Which region, if any, a question names (by region, or by a state with only one region). */
function namedRegion(q: string): string | undefined {
  for (const r of REGIONS) {
    if (new RegExp(`\\b${escape(r.name.toLowerCase())}\\b`).test(q)) return r.name;
  }
  for (const r of REGIONS) {
    const sameState = REGIONS.filter((x) => x.state === r.state);
    if (sameState.length === 1 && new RegExp(`\\b${escape(r.state.toLowerCase())}\\b`).test(q)) return r.name;
  }
  return undefined;
}

export function classify(question: string, ctx?: MentorContext): Classified {
  const q = normalise(question);
  if (!q) return { intent: "help" };
  if (ALWAYS_OFF.test(q)) return { intent: "outside" };

  const scores = new Map<Intent, number>();
  for (const [intent, rules] of Object.entries(KEYWORDS) as [Intent, [RegExp, number][]][]) {
    let s = 0;
    for (const [re, w] of rules) if (re.test(q)) s += w;
    if (s > 0) scores.set(intent, s);
  }
  const domain = scores.size > 0 || /\b(energy|power|electric\w*|mw|mwh|gwh|plan|planner|model|optimi[sz]\w*|results?)\b/.test(q);
  if (OFF_TOPIC.test(q) && !domain) return { intent: "outside" };

  for (const topic of OUTSIDE_TOPICS) {
    // Coal and gas behind the grid connection belong to a question about imports, not a new plant.
    if (topic.test.test(q) && !(/\b(coal|gas)\b/.test(q) && /\bgrid|import/.test(q))) return { intent: "outside", why: topic.why };
  }

  const other = namedRegion(q);
  if (other && ctx?.region && other !== ctx.region) return { intent: "whatif", otherRegion: other };

  if (/^(hi|hello|hey|thanks|thank you|good (morning|afternoon|evening))\b/.test(q) && scores.size === 0) return { intent: "help" };
  if (/\b(what can you|who are you|what are you|help me|how do i use|what should i ask)\b/.test(q)) return { intent: "help" };

  if (WHATIF.test(q)) return { intent: "whatif" };

  if (scores.size) {
    const best = Math.max(...scores.values());
    return { intent: PRIORITY.find((i) => scores.get(i) === best)! };
  }
  if (/\b(explain|summar\w*|overview|tell me about|what does (this|the) plan|results?|this plan|the plan|in short|describe|why)\b/.test(q)) return { intent: "summary" };
  if (domain) return { intent: "summary" };
  return { intent: "outside" };
}

/** Whether a question is about the plan at all (the server sends only these to a language model). */
export function isInScope(question: string): boolean {
  return classify(question).intent !== "outside";
}

// ---- The answers ------------------------------------------------------------------------------------

function scopeLine(F: Facts): Segment[] {
  const weather = F.year ? t`, on hourly weather for ${F.year}` : t``;
  const regions = REGIONS.length < WORDS.length ? count(REGIONS.length) : F.regions;
  return t`EnerJee plans how much solar, wind and battery storage to add in ${regions} Indian regions and how to run them hour by hour against grid imports and existing hydro${weather}.`;
}

/** "{subject} costs ₹3,042 per MWh against ₹3,152 for the rule of thumb, 3.5% cheaper." */
function costSentence(ctx: MentorContext, F: Facts, subject: string): Segment[] | undefined {
  if (!F.cost || !F.baselineCost) return undefined;
  if (!F.costDiffPct || F.costDiffPct.value < 0.05) return t`${subject} costs ${F.cost} per MWh, the same as the rule of thumb.`;
  if (ctx.optimizedCost! < ctx.baselineCost!) return t`${subject} costs ${F.cost} per MWh against ${F.baselineCost} for the rule of thumb, ${F.costDiffPct} cheaper.`;
  const why = F.weight && F.carbonPrice && ctx.costWeight! < 1
    ? t`, because the cost weight of ${F.weight} also prices CO₂ at ${F.carbonPrice} a tonne`
    : t`, because it also weighs CO₂`;
  return t`${subject} costs ${F.cost} per MWh, ${F.costDiffPct} more than the rule of thumb (${F.baselineCost})${why}.`;
}

function co2Sentence(ctx: MentorContext, F: Facts, lead: string): Segment[] | undefined {
  if (!F.co2 || !F.baselineCo2 || !F.co2Diff) return undefined;
  const less = ctx.optimizedEmissions! <= ctx.baselineEmissions!;
  return t`${lead} ${F.co2Diff} CO₂ a year ${less ? "less" : "more"} than the rule of thumb (${F.co2} against ${F.baselineCo2}).`;
}

function answerSummary(ctx: MentorContext, F: Facts, region: string): Segment[][] {
  const build = buildList(F, ctx);
  const weight = F.weight ? t` at cost weight ${F.weight}` : t``;
  return [
    para(
      build ? t`${region}'s plan${weight} adds ${build}.` : t`${region}'s plan${weight} adds no new plant.`,
      costSentence(ctx, F, "It"),
    ),
    para(
      co2Sentence(ctx, F, "It emits"),
      F.renewables && F.baselineRenewables && t`Solar, wind and hydro meet ${F.renewables} of demand, against ${F.baselineRenewables} for the rule of thumb.`,
      F.reliability && t`It meets ${F.reliability} of demand without diesel backup.`,
    ),
  ];
}

interface Body { paras: Segment[][]; figure?: AnswerFigure }

function answerCost(ctx: MentorContext, F: Facts, region: string): Body {
  const paras: Segment[][] = [para(costSentence(ctx, F, `In ${region} the optimised plan`))];
  const cb = ctx.costBreakdown;
  if (cb && F.totalCost) {
    const ranked = COST_PARTS.filter((p) => cb[p.key] > 0.5 && F[`share.${p.key}`]).sort((a, b) => cb[b.key] - cb[a.key]);
    const [a, b, c] = ranked;
    const share = (k: string) => F[`share.${k}`];
    const parts = a && [
      ...t`The largest part is ${a.label} at ${share(a.key)} (${F[`cost.${a.key}`]} a year)`,
      ...(b ? (c ? t`, then ${b.label} at ${share(b.key)} and ${c.label} at ${share(c.key)}` : t`, then ${b.label} at ${share(b.key)}`) : []),
      { kind: "text" as const, text: "." },
    ];
    paras.push(para(
      F.demandGWh ? t`That comes to ${F.totalCost} a year for ${F.demandGWh} of demand.` : t`That comes to ${F.totalCost} a year.`,
      parts,
    ));
    const bb = ctx.baselineCostBreakdown;
    if (bb && F.capexDelta && F.opexDelta) {
      const dCap = cb.solar + cb.wind + cb.battery - (bb.solar + bb.wind + bb.battery);
      const dOp = cb.grid + cb.hydro + cb.backup - (bb.grid + bb.hydro + bb.backup);
      paras.push(t`Against the rule of thumb it spends ${F.capexDelta} a year ${dCap >= 0 ? "more" : "less"} on new plant and ${F.opexDelta} ${dOp <= 0 ? "less" : "more"} on grid energy, hydro and backup.`);
    }
  }
  paras.push(para(co2Sentence(ctx, F, "It also emits")));
  return { paras, figure: cb && ctx.baselineCostBreakdown ? "cost-split" : undefined };
}

function answerMix(ctx: MentorContext, F: Facts, region: string): Body {
  const paras: Segment[][] = [];
  const solar = ctx.newSolarMW ?? 0, wind = ctx.newWindMW ?? 0;
  const ex = ctx.existing;
  const existing: Segment[][] = [];
  if (ex && F.solarExisting && ex.solarMW > 0) existing.push(t`${F.solarExisting} of solar`);
  if (ex && F.windExisting && ex.windMW > 0) existing.push(t`${F.windExisting} of wind`);
  const already = existing.length ? t` to the ${list(existing)} already there` : t``;
  const hydro = ex && F.hydroExisting && ex.hydroMW > 0 ? t`, and keeps its ${F.hydroExisting} of hydro running` : t``;
  if (F.solarNew && F.windNew) {
    const adds = solar >= 1 && wind >= 1 ? t`${F.solarNew} of solar and ${F.windNew} of wind`
      : solar >= 1 ? t`${F.solarNew} of solar and no wind` : wind >= 1 ? t`${F.windNew} of wind and no solar` : t`no new solar or wind`;
    paras.push(t`In ${region} the plan adds ${adds}${already}${hydro}.`);
  }

  if (F.solarCF && F.windCF && F.solarLcoe && F.windLcoe) {
    const cheaper = ctx.solarLcoe! <= ctx.windLcoe! ? "solar" : "wind";
    const lead = F.year ? t`Over ${F.year}, a` : t`A`;
    paras.push(para(
      t`${lead} MW of solar here produced ${F.solarCF} of its rating on average and a MW of wind ${F.windCF}, so new solar costs about ${F.solarLcoe} per MWh and new wind ${F.windLcoe}.`,
      F.baselineSolarNew && F.baselineWindNew && t`On cost per MWh alone ${cheaper} wins, and that is all the rule of thumb looks at: it builds ${baselineBuild(ctx, F)}.`,
    ));
  }

  const why: (Segment[] | undefined | false)[] = [];
  if (solar >= 1 && wind >= 1) {
    why.push(F.windNightPct
      ? t`The optimiser also counts when the energy comes: ${F.windNightPct} of the wind the plan uses arrives when there is no sun, in hours solar could reach only through a battery.`
      : t`The optimiser also counts when the energy comes, and wind blows in hours without sun.`);
  } else if (solar >= 1) {
    why.push(ctx.allowed && !ctx.allowed.wind
      ? t`Wind was not allowed in this run.`
      : t`The optimiser adds no wind: at this cost weight a MW of wind would cost more a year than its output is worth here, even counting the hours without sun.`);
  } else if (wind >= 1) {
    why.push(ctx.allowed && !ctx.allowed.solar
      ? t`Solar was not allowed in this run.`
      : t`The optimiser adds no solar: at this cost weight a MW of solar would cost more a year than its output is worth here.`);
  }
  if (F.solarLimit && ctx.maxNew && solar > 0 && solar >= ctx.maxNew.solarMW * 0.995) why.push(t`Solar stops at the region's limit of ${F.solarLimit} of new capacity.`);
  if (F.windLimit && ctx.maxNew && wind > 0 && wind >= ctx.maxNew.windMW * 0.995) why.push(t`Wind stops at the region's limit of ${F.windLimit} of new capacity.`);
  paras.push(para(...why));

  const weeks = ctx.weekly?.length ? ctx.weekly : undefined;
  paras.push(para(
    F.renewables && F.baselineRenewables && t`Together, solar, wind and hydro meet ${F.renewables} of demand, against ${F.baselineRenewables} for the rule of thumb.`,
    weeks && t`By season the share is ${list(weeks.map((wk, i) => t`${F[`week${i}.renewables`]} in the ${weekName(wk.label)} week`))}.`,
  ));
  return { paras, figure: ctx.costBreakdown ? "mix-day" : undefined };
}

function answerBattery(ctx: MentorContext, F: Facts, region: string): Body {
  if (!F.batteryMWh) return { paras: [t`This run's numbers do not include the battery.`] };
  if (ctx.batteryMWh! < 1) {
    if (ctx.allowed && !ctx.allowed.storage) {
      return { paras: [t`Battery storage was not allowed in this run, so the plan stores nothing. Allow it and the plan re-solves with storage.`, [act("Allow battery storage", { type: "allow", tech: "storage" })]] };
    }
    const weight = F.weight ? t`at cost weight ${F.weight} ` : t``;
    return {
      paras: [
        para(
          t`This plan builds no battery: ${weight}the optimiser found that storing energy in ${region} would cost more than it saves.`,
          ctx.existing && F.hydroExisting && ctx.existing.hydroMW > 0 && t`Its ${F.hydroExisting} of hydro already does much of a battery's work, because each day's water can be held for the hours that need it most.`,
        ),
        t`The rule of thumb never builds storage either.`,
      ],
    };
  }
  const p1 = para(
    F.batteryMW && F.batteryHours
      ? t`${region}'s plan builds ${F.batteryMWh} of batteries that charge and discharge at up to ${F.batteryMW}, so a full battery lasts about ${F.batteryHours} at full power.`
      : t`${region}'s plan builds ${F.batteryMWh} of batteries.`,
    F.chargeSun && F.dischargeDark && t`Of its charging, ${F.chargeSun} happens while the sun is up, and ${F.dischargeDark} of what it gives back comes after dark${finite(ctx.batteryPeakDischargeHour) ? `, most of all around ${clock(ctx.batteryPeakDischargeHour)}` : ""}.`,
  );
  const p2 = para(
    F.cycles && F.batteryShare && t`It runs about ${F.cycles} full cycles a year and supplies ${F.batteryShare} of demand; every MWh stored comes back as ${F["k.roundTripMWh"]}.`,
    F["cost.battery"] && F.batteryCostShare && t`Its capital and upkeep come to ${F["cost.battery"]} a year, ${F.batteryCostShare} of the plan's cost.`,
  );
  const p3 = t`The rule of thumb builds no storage: it ranks technologies by levelised cost, which says nothing about when energy arrives.`;
  return { paras: [p1, p2, p3], figure: "battery-day" };
}

function answerEmissions(ctx: MentorContext, F: Facts, region: string): Segment[][] {
  const paras: Segment[][] = [];
  if (F.co2 && F.baselineCo2 && F.co2Diff && F.co2DiffPct) {
    const less = ctx.optimizedEmissions! <= ctx.baselineEmissions!;
    paras.push(t`In ${region} the optimised plan emits ${F.co2} CO₂ a year against ${F.baselineCo2} for the rule of thumb, ${F.co2Diff} (${F.co2DiffPct}) ${less ? "less" : "more"}.`);
  } else if (F.co2) {
    paras.push(t`In ${region} the optimised plan emits ${F.co2} CO₂ a year.`);
  }
  paras.push(para(
    F.gridCo2Share && t`Grid imports, counted at ${F["k.gridCo2"]} CO₂ per MWh, make up ${F.gridCo2Share} of what remains; solar, wind and hydro carry only their life-cycle emissions.`,
  ));
  const w = ctx.costWeight;
  if (F.weight && finite(w)) {
    const cheaperAndCleaner = finite(ctx.optimizedCost) && finite(ctx.baselineCost) && finite(ctx.optimizedEmissions) && finite(ctx.baselineEmissions)
      && ctx.optimizedCost <= ctx.baselineCost && ctx.optimizedEmissions < ctx.baselineEmissions;
    paras.push(para(
      w < 1 && F.carbonPrice
        ? t`The cost weight of ${F.weight} prices CO₂ at about ${F.carbonPrice} a tonne inside the optimiser: it will pay up to that much more to avoid a tonne.`
        : t`At cost weight ${F.weight} the optimiser ignores CO₂, so any cut here comes from clean energy being the cheaper choice.`,
      F.abatement ? t`Against the rule of thumb, each tonne avoided costs about ${F.abatement}.`
        : cheaperAndCleaner ? t`Here the cleaner plan is also the cheaper one, so it saves money and CO₂ together.` : undefined,
    ));
  }
  return paras;
}

function answerCurtailment(ctx: MentorContext, F: Facts, region: string): Body {
  if (!F.curtailment) return { paras: [t`This run's numbers do not include curtailment.`] };
  if (ctx.curtailment! < 0.05) {
    return { paras: [t`In ${region} the plan uses practically all the solar and wind it can produce: ${F.curtailment} is curtailed.`] };
  }
  const paras: Segment[][] = [
    t`In ${region} the plan leaves ${F.curtailment} of the solar and wind it could produce unused${F.curtailedGWh ? t`, about ${F.curtailedGWh} a year` : t``}${F.baselineCurtailment ? t`, against ${F.baselineCurtailment} for the rule of thumb` : t``}.`,
  ];
  const weeks = ctx.weekly;
  const worst = weeks?.length ? weeks.reduce((bi, wk, i) => (wk.curtailmentPct > weeks[bi].curtailmentPct ? i : bi), 0) : -1;
  paras.push(para(
    F.curtailMidday && (ctx.curtailmentMiddaySharePct! >= 99.5
      ? t`All of it falls between 10:00 and 16:00, when solar output peaks and demand plus battery charging cannot take it all.`
      : t`Of that, ${F.curtailMidday} falls between 10:00 and 16:00, when solar output peaks and demand plus battery charging cannot take it all.`),
    worst >= 0 && t`The worst of the modelled weeks is the ${weekName(weeks![worst].label)} week, when ${F[`week${worst}.curtailment`]} of the available output goes unused.`,
  ));
  paras.push(ctx.allowed && !ctx.allowed.storage
    ? t`Storage was not allowed in this run, so surplus hours have nowhere to go.`
    : t`Spilling it is the cheaper choice: keeping more would take more battery, and the optimiser found more battery not worth its cost at this weighting.`);
  return { paras, figure: worst >= 0 ? "curtailment-weeks" : undefined };
}

function answerGrid(ctx: MentorContext, F: Facts, region: string): Body {
  if (!F.gridGWh) return { paras: [t`This run's numbers do not include grid imports. The planner shows them hour by hour.`] };
  const paras: Segment[][] = [
    t`${region}'s plan imports ${F.gridGWh} a year from the wider grid${F.gridShare ? t`, ${F.gridShare} of demand` : t``}${F.baselineGridGWh ? t`, against ${F.baselineGridGWh} for the rule of thumb` : t``}.`,
  ];
  if (F.gridPeak && F.gridLimit) {
    const full = ctx.peakGridImportMW! >= ctx.gridImportLimitMW! - Math.max(0.5, ctx.gridImportLimitMW! * 1e-3);
    paras.push(para(
      full
        ? t`Imports peak at ${F.gridPeak}, the whole ${F.gridLimit} connection${F.hoursAtLimit ? t`, and sit at that limit for about ${F.hoursAtLimit} a year` : t``}.`
        : t`Imports peak at ${F.gridPeak}, ${F.gridPeakPct} of the ${F.gridLimit} connection.`,
      F.gridEvening && (ctx.gridEveningSharePct! < 0.5
        ? t`None of it arrives between 18:00 and 23:00, when the model's tariff is highest at ${F["k.tariffEvening"]} per MWh.`
        : t`Of the imported energy, ${F.gridEvening} arrives between 18:00 and 23:00, when the model's tariff is highest at ${F["k.tariffEvening"]} per MWh, against ${F["k.tariffMidday"]} from 10:00 to 16:00.`),
    ));
  }
  if (F.weight && finite(ctx.costWeight) && ctx.costWeight < 1 && F.carbonPrice) {
    paras.push(t`Each imported MWh also counts ${F["k.gridCo2"]} of CO₂, which the cost weight of ${F.weight} prices at ${F.carbonPrice} a tonne, so the optimiser imports only what local supply cannot cover more cheaply.`);
  }
  return { paras, figure: ctx.costBreakdown && ctx.gridImportGWh! > 0.01 ? "grid-duration" : undefined };
}

function answerReliability(ctx: MentorContext, F: Facts, region: string): Segment[][] {
  const paras: Segment[][] = [];
  if (F.reliability) {
    paras.push(!F.baselineReliability
      ? t`In ${region}, ${F.reliability} of demand is met without diesel backup.`
      : F.reliability.text === F.baselineReliability.text
        ? t`In ${region} both plans meet ${F.reliability} of demand without diesel backup.`
        : t`In ${region}, ${F.reliability} of demand is met without diesel backup, against ${F.baselineReliability} for the rule of thumb.`);
  }
  if (finite(ctx.backupHours)) {
    paras.push(ctx.backupHours < 0.5
      ? t`In the modelled hours the plan never calls on backup${F.baselineBackupHours && ctx.baselineBackupHours! >= 1 ? t`; the rule of thumb needs it for about ${F.baselineBackupHours} a year, ${F.baselineBackupMWh} in all` : t``}.`
      : F.baselineBackupHours && ctx.baselineBackupHours! >= 1
        ? t`It calls on backup for about ${F.backupHours} a year, against about ${F.baselineBackupHours} for the rule of thumb.`
        : t`It calls on backup for about ${F.backupHours} a year.`);
  }
  paras.push(F.gridLimit
    ? t`Backup is costed at ${F["k.voll"]} per MWh, so the optimiser uses it only when local supply, the battery and the ${F.gridLimit} grid connection together fall short.`
    : t`Backup is costed at ${F["k.voll"]} per MWh, so the optimiser uses it only when local supply, the battery and the grid connection together fall short.`);
  const weeks = ctx.lp?.weeks;
  paras.push(t`This is an energy balance over ${finite(weeks) ? count(weeks) : "a few"} representative weeks${F.year ? t` of ${F.year} weather` : t``}. The model has no network, outages or frequency, so it cannot show whether the lights stay on minute by minute.`);
  return paras;
}

function answerCompare(ctx: MentorContext, F: Facts, region: string): Segment[][] {
  const paras: Segment[][] = [
    t`The rule of thumb is what a planner might do without an optimiser: rank solar and wind by levelised cost at this site, build the cheaper until the new plant makes as much renewable energy in a year as the optimised plan uses, add no storage, and run each hour without looking ahead.`,
  ];
  const build = buildList(F, ctx);
  if (F.baselineSolarNew && F.baselineWindNew) {
    paras.push(t`In ${region} it builds ${baselineBuild(ctx, F)}${build ? t`, where the optimised plan builds ${build}` : t``}.`);
  }
  const parts: Segment[][] = [];
  if (F.cost && F.baselineCost) parts.push(t`costs ${F.baselineCost} per MWh against ${F.cost}`);
  if (F.co2 && F.baselineCo2) parts.push(t`emits ${F.baselineCo2} CO₂ a year against ${F.co2}`);
  if (F.renewables && F.baselineRenewables) parts.push(t`meets ${F.baselineRenewables} of demand from renewables against ${F.renewables}`);
  if (F.reliability && F.baselineReliability && F.reliability.text !== F.baselineReliability.text) parts.push(t`meets ${F.baselineReliability} without backup against ${F.reliability}`);
  if (parts.length) {
    const s: Segment[] = [{ kind: "text", text: "It " }];
    parts.forEach((p, i) => {
      if (i > 0) s.push({ kind: "text", text: i === parts.length - 1 ? ", and " : ", " });
      s.push(...p);
    });
    s.push({ kind: "text", text: "." });
    paras.push(s);
  }
  paras.push(t`The difference is timing: the optimiser sees every modelled hour at once, so it can store midday energy for the evening and size each technology for the hours it covers.`);
  return paras;
}

function answerMethod(ctx: MentorContext, F: Facts): Segment[][] {
  const paras: Segment[][] = [];
  if (F.lpVariables && F.lpConstraints) {
    paras.push(t`EnerJee writes this plan as one linear program with ${F.lpVariables} variables and ${F.lpConstraints} constraints${F.solveMs ? t`, and HiGHS solved it in your browser in ${F.solveMs}` : t``}.`);
  }
  const weeks = ctx.lp?.weeks;
  if (F.hoursModelled && F.weekSpan && finite(weeks)) {
    paras.push(t`It covers ${F.hoursModelled} hours: ${count(weeks)} representative weeks of${F.year ? t` ${F.year}` : t``} hourly weather from NASA POWER, each standing for about ${F.weekSpan} weeks of the year.`);
  }
  const demand = ctx.demandSource?.trim();
  if (demand) {
    // The data's own description of its demand series, quoted rather than retold.
    const lead = /^[A-Z][a-z-]/.test(demand) ? demand[0].toLowerCase() + demand.slice(1) : demand;
    paras.push(t`For demand it uses ${lead}${/[.!?]$/.test(lead) ? "" : "."}`);
  }
  paras.push(para(
    t`It chooses what to build and how to run every hour together, minimising cost plus CO₂ priced by the cost weight.`,
    t`The Methods page sets out the model, its data and its tests.`,
  ));
  paras.push([link("Open the methods", "/methods")]);
  return paras;
}

function plannerHref(ctx: MentorContext) {
  const p = new URLSearchParams();
  if (ctx.region) p.set("region", ctx.region);
  if (finite(ctx.costWeight)) p.set("w", ctx.costWeight.toFixed(2));
  if (ctx.allowed) p.set("build", `${ctx.allowed.solar ? "s" : ""}${ctx.allowed.wind ? "w" : ""}${ctx.allowed.storage ? "b" : ""}`);
  return `/planner?${p.toString()}`;
}

const TECH_NAMES: Record<keyof Allowed, string> = { solar: "solar", wind: "wind", storage: "battery storage" };

function answerWhatIf(question: string, ctx: MentorContext, F: Facts, region: string, other?: string): Segment[][] {
  const q = normalise(question);
  const planner = link("Open the planner at this plan", plannerHref(ctx));
  const oneRun = t`This answer comes from one solved plan, so it cannot re-run the model with a different assumption.`;
  if (other) {
    return [
      t`This conversation can only use the plan on screen, which is for ${region}. Switch to ${other} and the plan re-solves in your browser for its weather and demand; then ask again.`,
      [act(`Switch to ${other}`, { type: "region", region: other })],
    ];
  }
  if (/batter|storage/.test(q) && /(cost|price|cheap|expens|dear)/.test(q)) {
    return [
      para(oneRun, t`The planner can: its table "If batteries cost more or less" re-solves ${region} at half to one and a half times the assumed ${F["k.batteryCapex"]} per MWh.`),
      [planner],
    ];
  }
  const only = /only (build |built |building |use |used |using )?(solar|wind)/.exec(q);
  if (only) {
    const keep = only[2] as "solar" | "wind";
    const drop = (["solar", "wind", "storage"] as (keyof Allowed)[]).filter((k) => k !== keep && (ctx.allowed?.[k] ?? true));
    return [
      para(oneRun, t`You can run it: leave the others out under "May build" and the plan re-solves at once.`),
      drop.map((k) => act(`Leave out ${TECH_NAMES[k]}`, { type: "allow", tech: k })),
    ];
  }
  const without = /\b(without|no|not allow\w*|remove\w*|exclude\w*|leave out)\b.*\b(battery|batteries|storage|wind|solar)/.exec(q);
  if (without) {
    const tech: keyof Allowed = /batter|storage/.test(without[2]) ? "storage" : without[2] === "wind" ? "wind" : "solar";
    const on = ctx.allowed?.[tech] ?? true;
    return [
      para(oneRun, t`You can run it: switch ${TECH_NAMES[tech]} ${on ? "off" : "on"} under "May build" and the plan re-solves at once.`),
      [act(`${on ? "Leave out" : "Allow"} ${TECH_NAMES[tech]}`, { type: "allow", tech })],
    ];
  }
  if (/(co2|carbon|emission|clean|green|weight|priorit|cheapest|cheaper plan)/.test(q)) {
    const w = finite(ctx.costWeight) ? ctx.costWeight : 0.5;
    const lower = Math.max(0, Math.round((w - 0.25) * 4) / 4);
    const higher = Math.min(1, Math.round((w + 0.25) * 4) / 4);
    const target = lower < w - 0.01 ? lower : higher;
    return [
      para(oneRun, t`The cost weight is the control for that: move it toward CO₂ and the optimiser pays more to cut emissions; move it toward cost and it pays less.`),
      para(
        F.weight && F.carbonPrice && t`At the current weight of ${F.weight} CO₂ is priced at ${F.carbonPrice} a tonne.`,
        t`At cost weight ${F[`weightAt${lower}`]} it would be ${F[`carbonPriceAt${lower}`]}, and at ${F[`weightAt${higher}`]} it would be ${F[`carbonPriceAt${higher}`]}.`,
      ),
      [act(`Try cost weight ${target.toFixed(2)}`, { type: "weight", weight: target })],
    ];
  }
  if (/(demand|city|\bevs?\b|electric (car|vehicle)|vehicle|rooftop|efficien|demand response|shift)/.test(q)) {
    return [
      para(oneRun, t`The Smart City page changes how a city uses power (rooftop solar, electric-vehicle charging, demand response and efficiency) and re-solves the same plan for the new demand.`),
      [link("Open Smart City", "/smart-city")],
    ];
  }
  if (/(more|less|double|halve|increase|decrease|add)\b.*\b(solar|wind|batter)/.test(q)) {
    return [
      para(oneRun, t`The optimiser decides how much to build, so capacities are not set by hand. To push it toward more clean plant, move the cost weight toward CO₂; the most each region may add is a planning assumption in the model's region table.`),
      [planner],
    ];
  }
  if (/(limit|connection|weather|year|cost of|price of|tariff|interest|capital)/.test(q)) {
    return [
      para(oneRun, t`The import limit${F.gridLimit ? t` (${F.gridLimit} here)` : t``}, the costs and the${F.year ? t` ${F.year}` : t``} weather are fixed assumptions of the model, not controls. The Methods page sets them out.`),
      [link("Open the methods", "/methods")],
    ];
  }
  return [
    para(oneRun, t`To see a change, use a control: the region and cost weight above this conversation, what may be built, battery prices in the planner's sensitivity table, or a city's demand on the Smart City page.`),
    [planner],
  ];
}

function answerHelp(F: Facts, region: string): Segment[][] {
  const weight = F.weight ? t` at cost weight ${F.weight}` : t``;
  return [
    t`I answer questions about the plan on screen (${region}${weight}) from its own numbers: what it costs and why, the mix of solar and wind, the battery, CO₂ and the carbon price, curtailment, grid imports, reliability, and how it compares with the rule of thumb.`,
    t`If a question goes beyond the model, I say so.`,
  ];
}

function answerOutside(F: Facts, why?: string): Segment[][] {
  return [
    para(t`That is outside what this model covers.`, why ? t`${why}` : undefined),
    para(scopeLine(F), t`Ask about this plan's cost, CO₂, mix of solar and wind, battery, curtailment, grid imports or reliability.`),
  ];
}

const NO_RUN = "Run an optimisation in the planner first, then ask again: EnerJeePT answers from that run's numbers.";

/** The demo-mode answer, as paragraphs of text and quoted figures. Deterministic. */
export function mentorAnswer(question: string, ctx?: MentorContext): MentorAnswer {
  const c = classify(question, ctx);
  const context = ctx ?? {};
  const F = mentorFacts(context);
  if (c.intent === "outside") {
    return { intent: "outside", outside: true, paragraphs: answerOutside(F, c.why), followUps: followUpsFor("outside", context) };
  }
  if (!ctx || !finite(ctx.optimizedCost) || !finite(ctx.baselineCost)) {
    return { intent: c.intent, outside: false, paragraphs: [[{ kind: "text", text: NO_RUN }]], followUps: [] };
  }
  const region = ctx.region ?? "this region";
  let body: Body;
  switch (c.intent) {
    case "cost": body = answerCost(ctx, F, region); break;
    case "mix": body = answerMix(ctx, F, region); break;
    case "battery": body = answerBattery(ctx, F, region); break;
    case "emissions": body = { paras: answerEmissions(ctx, F, region) }; break;
    case "curtailment": body = answerCurtailment(ctx, F, region); break;
    case "grid": body = answerGrid(ctx, F, region); break;
    case "reliability": body = { paras: answerReliability(ctx, F, region) }; break;
    case "compare": body = { paras: answerCompare(ctx, F, region) }; break;
    case "method": body = { paras: answerMethod(ctx, F) }; break;
    case "whatif": body = { paras: answerWhatIf(question, ctx, F, region, c.otherRegion) }; break;
    case "help": body = { paras: answerHelp(F, region) }; break;
    default: body = { paras: answerSummary(ctx, F, region) };
  }
  return {
    intent: c.intent,
    outside: false,
    paragraphs: body.paras.filter((p) => p.length),
    figure: body.figure,
    followUps: followUpsFor(c.intent, ctx),
  };
}

export function answerText(answer: Pick<MentorAnswer, "paragraphs">): string {
  return answer.paragraphs.map((p) => p.map((s) => s.text).join("")).join("\n\n");
}

export const DEMO_NOTE = "(Demo mode: worked out from this run's numbers, without a language model.)";

/** Demo mode as plain text (the server's fallback and the home page preview). */
export function offlineMentorResponse(question = "", context?: MentorContext): string {
  const answer = mentorAnswer(question, context);
  const text = answerText(answer);
  return answer.outside || text === NO_RUN ? text : `${text}\n\n${DEMO_NOTE}`;
}

// ---- Checking an answer's figures against the plan ---------------------------------------------------------

const NUMBER = /(?<![\w.,])₹?\d[\d,]*(?:\.\d+)?/g;

export interface FigureCheck {
  /** Figures found in the text. */
  total: number;
  matched: number;
  /** Figures that match nothing in the plan or the model's constants, as written. */
  unmatched: string[];
}

function findFact(token: string, facts: Fact[]): Fact | undefined {
  const raw = token.replace(/[₹,]/g, "");
  const value = Number(raw);
  if (!finite(value)) return undefined;
  const decimals = raw.includes(".") ? raw.length - raw.indexOf(".") - 1 : 0;
  const tol = 0.5 * 10 ** -decimals + 1e-9;
  const exact = facts.find((f) => Math.abs(Math.abs(f.value) - value) <= tol);
  if (exact) return exact;
  // A rounded quote of a large figure ("about 3,000" for 3,042) matches at the precision given.
  if (decimals === 0 && value >= 1000) {
    const zeros = /0+$/.exec(raw)?.[0].length ?? 0;
    if (zeros >= 2) return facts.find((f) => Math.round(Math.abs(f.value) / 10 ** zeros) * 10 ** zeros === value);
  }
  return undefined;
}

/** Strips times of day ("18:00") and list numbering, which are not figures of the plan. */
function figureText(text: string) {
  return text.replace(/\b\d{1,2}:\d{2}\b/g, " ").replace(/^\s*\d+[.)]\s/gm, " ");
}

/** Measures whether every figure in an answer is one of this plan's figures or a model constant. */
export function checkFigures(text: string, ctx: MentorContext): FigureCheck {
  const facts = Object.values(mentorFacts(ctx));
  const tokens = figureText(text).match(NUMBER) ?? [];
  const unmatched = tokens.filter((tok) => !findFact(tok, facts));
  return { total: tokens.length, matched: tokens.length - unmatched.length, unmatched };
}

/**
 * Splits a language model's answer into paragraphs and marks each figure it can trace to the plan,
 * so the page can tie it to the side panels as it does a demo answer.
 */
export function linkFigures(text: string, ctx: MentorContext): Segment[][] {
  const facts = Object.values(mentorFacts(ctx)).filter((f) => !f.id.startsWith("k.") && !f.id.startsWith("weightAt") && !f.id.startsWith("carbonPriceAt"));
  const cleaned = text.replace(/\*\*|__/g, "").replace(/^\s*[-*•]\s+/gm, "").trim();
  return cleaned.split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean).map((p) => {
    const out: Segment[] = [];
    let last = 0;
    const re = /(?<![\w.,:])₹?\d[\d,]*(?:\.\d+)?(?![\d:])(?:\s?(?:%|kt|MWh|MW|GWh|hours|crore))?/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(p))) {
      const num = /₹?\d[\d,]*(?:\.\d+)?/.exec(m[0])![0];
      const fact = facts.find((f) => f.text === m![0]) ?? findFact(num, facts);
      if (!fact) continue;
      if (m.index > last) out.push({ kind: "text", text: p.slice(last, m.index) });
      out.push({ kind: "fig", text: m[0], fact: fact.id, panel: fact.panel });
      last = m.index + m[0].length;
    }
    if (last < p.length) out.push({ kind: "text", text: p.slice(last) });
    return out;
  });
}

/** The fact sheet a language model is given: one line per figure, as it should be quoted. */
export function factSheet(ctx: MentorContext): string {
  return Object.values(mentorFacts(ctx)).map((f) => `- ${f.label}: ${f.text}`).join("\n");
}
