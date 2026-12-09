// Turns a year of hourly NASA POWER weather into what the planner needs, hour by hour:
// solar and wind output per MW installed, demand, and each day's hydro water budget.
// All conversions are simple physical models; their parameters are listed next to them.

import fs from "node:fs";
import path from "node:path";
import { type Region, HYDRO_MONTHLY_CF, getRegion } from "@shared/model/regions";
import type { PlanningInputs } from "@shared/model/types";

export interface WeatherHour {
  timestamp: string; // local solar time, "2023-07-10T19:00"
  ghi: number;       // global horizontal irradiance, W/m2
  t2m: number;       // air temperature at 2 m, C
  ws50m: number;     // wind speed at 50 m, m/s
}

const cache = new Map<string, WeatherHour[]>();

export function loadWeather(region: Region, year = 2023): WeatherHour[] {
  const key = `${region.name}-${year}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const file = path.resolve(process.cwd(), "data", "weather", `${region.name.toLowerCase()}-${year}.csv`);
  const lines = fs.readFileSync(file, "utf8").trim().split(/\r?\n/).slice(1);
  const rows: WeatherHour[] = lines.map((line) => {
    const [timestamp, ghi, t2m, ws50m] = line.split(",");
    return { timestamp, ghi: parseFloat(ghi), t2m: parseFloat(t2m), ws50m: parseFloat(ws50m) };
  });
  fillGaps(rows);
  cache.set(key, rows);
  return rows;
}

// NASA POWER marks missing values; replace any with the previous valid hour.
function fillGaps(rows: WeatherHour[]) {
  for (const k of ["ghi", "t2m", "ws50m"] as const) {
    let last = 0;
    for (const r of rows) {
      if (Number.isFinite(r[k])) last = r[k];
      else r[k] = last;
    }
  }
}

// ---- Solar PV: output per MW (AC) of installed capacity ------------------------------------
export const PV = {
  noctC: 45,          // nominal operating cell temperature
  tempCoeff: -0.0035, // per C above 25 C (mono PERC modules)
  systemLosses: 0.86, // soiling, wiring, mismatch and inverter losses
  inverterLoadingRatio: 1.3, // DC modules per AC MW, as is common in Indian plants
};

export function solarPerMW(h: WeatherHour): number {
  if (h.ghi <= 0) return 0;
  const cellTemp = h.t2m + ((PV.noctC - 20) / 800) * h.ghi;
  const tempFactor = 1 + PV.tempCoeff * (cellTemp - 25);
  const dc = (h.ghi / 1000) * tempFactor * PV.systemLosses * PV.inverterLoadingRatio;
  return Math.max(0, Math.min(1, dc)); // the inverter clips at its AC rating
}

// ---- Wind: output per MW of a generic 3 MW-class turbine at 100 m hub height ---------------
export const WIND = {
  shearExponent: 1 / 7, // power law from 50 m to the hub
  hubHeightM: 100,
  cutInMS: 3.0,
  ratedMS: 11.0,
  cutOutMS: 25.0,
  losses: 0.873, // 97% availability x 90% wake and electrical losses
};

export function windPerMW(h: WeatherHour): number {
  const v = h.ws50m * (WIND.hubHeightM / 50) ** WIND.shearExponent;
  if (v < WIND.cutInMS || v >= WIND.cutOutMS) return 0;
  if (v >= WIND.ratedMS) return WIND.losses;
  const frac = (v ** 3 - WIND.cutInMS ** 3) / (WIND.ratedMS ** 3 - WIND.cutInMS ** 3);
  return frac * WIND.losses;
}

// ---- Demand: a daily load shape, raised by cooling (and, in the hills, heating) ------------
// Hour-of-day shape of an Indian distribution zone: low at night, a morning ramp, a midday
// plateau and the evening peak once lights and air conditioners are on.
const LOAD_SHAPE = [
  0.70, 0.67, 0.65, 0.64, 0.65, 0.69, 0.76, 0.83, 0.87, 0.88, 0.89, 0.90,
  0.90, 0.89, 0.88, 0.88, 0.90, 0.94, 0.99, 1.00, 0.98, 0.93, 0.85, 0.77,
];
export const DEMAND = {
  coolingPerC: 0.022,  // +2.2% load per C above the comfort temperature
  coolingBaseC: 24,
  heatingPerC: 0.015,  // +1.5% per C below 12 C (only matters in the hills)
  heatingBaseC: 12,
  weekendFactor: 0.93,
};

function rawDemand(h: WeatherHour): number {
  const date = new Date(h.timestamp + ":00Z");
  const hour = date.getUTCHours();
  const weekday = date.getUTCDay(); // 0 = Sunday
  let load = LOAD_SHAPE[hour];
  load *= 1 + DEMAND.coolingPerC * Math.max(0, h.t2m - DEMAND.coolingBaseC);
  load *= 1 + DEMAND.heatingPerC * Math.max(0, DEMAND.heatingBaseC - h.t2m);
  if (weekday === 0 || weekday === 6) load *= DEMAND.weekendFactor;
  return load;
}

// ---- A full year of hourly inputs for one region -------------------------------------------
export interface RegionYear {
  region: Region;
  timestamps: string[];
  hourOfDay: number[];
  month: number[];          // 0-11
  solarCF: Float64Array;    // MW out per MW installed
  windCF: Float64Array;
  demandMW: Float64Array;
  hydroDailyBudgetMWh: Float64Array; // one entry per day of the year
  temperatureC: Float64Array;
}

const yearCache = new Map<string, RegionYear>();

export function buildRegionYear(region: Region, year = 2023): RegionYear {
  const key = `${region.name}-${year}`;
  const hit = yearCache.get(key);
  if (hit) return hit;

  const weather = loadWeather(region, year);
  const n = weather.length;
  const solarCF = new Float64Array(n);
  const windCF = new Float64Array(n);
  const raw = new Float64Array(n);
  const temperatureC = new Float64Array(n);
  const hourOfDay: number[] = [];
  const month: number[] = [];
  let rawMax = 0;
  weather.forEach((h, i) => {
    solarCF[i] = solarPerMW(h);
    windCF[i] = windPerMW(h);
    raw[i] = rawDemand(h);
    temperatureC[i] = h.t2m;
    rawMax = Math.max(rawMax, raw[i]);
    hourOfDay.push(Number(h.timestamp.slice(11, 13)));
    month.push(Number(h.timestamp.slice(5, 7)) - 1);
  });
  const demandMW = raw.map((v) => (v / rawMax) * region.peakDemandMW);

  const days = Math.ceil(n / 24);
  const hydroDailyBudgetMWh = new Float64Array(days);
  for (let d = 0; d < days; d++) {
    const m = month[Math.min(d * 24, n - 1)];
    hydroDailyBudgetMWh[d] = region.existing.hydroMW * 24 * HYDRO_MONTHLY_CF[m];
  }

  const result: RegionYear = {
    region, timestamps: weather.map((h) => h.timestamp), hourOfDay, month,
    solarCF, windCF, demandMW, hydroDailyBudgetMWh, temperatureC,
  };
  yearCache.set(key, result);
  return result;
}

// ---- Representative weeks -----------------------------------------------------------------
// The plan is optimised over four weeks of real weather, one per season, each starting on a
// Monday. Every modelled hour stands for 8760 / 672 hours of the year.
export const REPRESENTATIVE_WEEKS = [
  { id: "winter", label: "Winter (9-15 Jan)", startDay: 8 },
  { id: "summer", label: "Summer (10-16 Apr)", startDay: 99 },
  { id: "monsoon", label: "Monsoon (10-16 Jul)", startDay: 190 },
  { id: "postmonsoon", label: "Post-monsoon (9-15 Oct)", startDay: 281 },
] as const;

export const HOURS_PER_WEEK = 168;

export interface PlanningHorizon {
  weeks: typeof REPRESENTATIVE_WEEKS;
  hourWeight: number;          // hours of the year each modelled hour represents
  index: number[];             // year-hour index of each modelled hour
  week: number[];              // which representative week (0-3)
  dayKey: number[];            // which modelled day (0-27), for hydro budgets
  dayOfYear: number[];         // calendar day of each modelled day
}

export function planningHorizon(): PlanningHorizon {
  const index: number[] = [];
  const week: number[] = [];
  const dayKey: number[] = [];
  const dayOfYear: number[] = [];
  REPRESENTATIVE_WEEKS.forEach((w, wi) => {
    for (let d = 0; d < 7; d++) dayOfYear.push(w.startDay + d);
    for (let t = 0; t < HOURS_PER_WEEK; t++) {
      index.push(w.startDay * 24 + t);
      week.push(wi);
      dayKey.push(wi * 7 + Math.floor(t / 24));
    }
  });
  return {
    weeks: REPRESENTATIVE_WEEKS,
    hourWeight: 8760 / index.length,
    index, week, dayKey, dayOfYear,
  };
}

/** Mean capacity factor over the whole year, used by the rule-of-thumb baseline. */
export function annualCapacityFactor(series: Float64Array): number {
  let s = 0;
  for (const v of series) s += v;
  return s / series.length;
}

export const DEMAND_SOURCE_MODELLED =
  "Modelled: a daily load shape for an Indian distribution zone, raised by cooling and heating load from " +
  "NASA POWER temperature, scaled to the region's peak (a stated assumption).";

/** Reduces a region's year to the four representative weeks the linear program uses. */
export function buildPlanningInputs(regionOrName: Region | string, year = 2023): PlanningInputs {
  const region = typeof regionOrName === "string" ? getRegion(regionOrName) : regionOrName;
  if (!region) throw Object.assign(new Error(`Unknown region "${regionOrName}"`), { status: 400 });
  const y = buildRegionYear(region, year);
  const h = planningHorizon();
  const pick = (series: ArrayLike<number>) => h.index.map((i) => series[i]);
  return {
    region,
    year,
    hourWeight: h.hourWeight,
    weeks: REPRESENTATIVE_WEEKS.map((w) => ({
      id: w.id, label: w.label, startDay: w.startDay,
      startISO: y.timestamps[w.startDay * 24].slice(0, 10),
    })),
    timestamps: h.index.map((i) => y.timestamps[i]),
    hourOfDay: h.index.map((i) => y.hourOfDay[i]),
    week: h.week,
    dayKey: h.dayKey,
    solarCF: pick(y.solarCF),
    windCF: pick(y.windCF),
    demandMW: pick(y.demandMW),
    hydroBudgetMWh: h.dayOfYear.map((d) => y.hydroDailyBudgetMWh[d]),
    annualSolarCF: annualCapacityFactor(y.solarCF),
    annualWindCF: annualCapacityFactor(y.windCF),
    demandSource: DEMAND_SOURCE_MODELLED,
  };
}
