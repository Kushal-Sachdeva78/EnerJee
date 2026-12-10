// Turns a year of hourly NASA POWER weather and the national hourly demand into what the planner
// needs, hour by hour: solar and wind output per MW installed, demand, and each day's hydro water
// budget. All conversions are simple physical models; their parameters are listed next to them.

import fs from "node:fs";
import path from "node:path";
import { type Region, HYDRO_MONTHLY_CF, getRegion } from "@shared/model/regions";
import type { PlanningInputs } from "@shared/model/types";

/** The weather and demand year the planner uses. */
export const MODEL_YEAR = 2025;
/** Years of weather behind each region's trend, the model year last. */
export const TREND_YEARS = [2021, 2022, 2023, 2024, 2025] as const;

export interface WeatherHour {
  timestamp: string; // local solar time, "2025-07-10T19:00"
  ghi: number;       // global horizontal irradiance, W/m2
  t2m: number;       // air temperature at 2 m, C
  ws50m: number;     // wind speed at 50 m, m/s
  wd50m?: number;    // direction the wind blows from at 50 m, degrees clockwise from north
}

/** Where a region-year of weather is: the model year is committed in data/weather, the other
 *  trend years sit in the git-ignored data/weather/cache (scripts/fetch-nasa-power.ts writes both). */
export function weatherPath(region: Region, year: number): string {
  const name = `${region.name.toLowerCase()}-${year}.csv`;
  const committed = path.resolve(process.cwd(), "data", "weather", name);
  return fs.existsSync(committed) ? committed : path.resolve(process.cwd(), "data", "weather", "cache", name);
}

const cache = new Map<string, WeatherHour[]>();

export function loadWeather(region: Region, year = MODEL_YEAR): WeatherHour[] {
  const key = `${region.name}-${year}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const file = weatherPath(region, year);
  if (!fs.existsSync(file)) {
    throw new Error(`No weather for ${region.name} in ${year} (${file}). Run: npx tsx scripts/fetch-nasa-power.ts --years ${year}`);
  }
  const lines = fs.readFileSync(file, "utf8").trim().split(/\r?\n/).slice(1);
  const rows: WeatherHour[] = lines.map((line) => {
    const [timestamp, ghi, t2m, ws50m, wd50m] = line.split(",");
    const row: WeatherHour = { timestamp, ghi: parseFloat(ghi), t2m: parseFloat(t2m), ws50m: parseFloat(ws50m) };
    if (wd50m !== undefined) row.wd50m = parseFloat(wd50m);
    return row;
  });
  fillGaps(rows);
  cache.set(key, rows);
  return rows;
}

// NASA POWER marks missing values; replace any with the previous valid hour. (The 2021-2025 files
// downloaded for this version have none.)
function fillGaps(rows: WeatherHour[]) {
  for (const k of ["ghi", "t2m", "ws50m", "wd50m"] as const) {
    let last = 0;
    for (const r of rows) {
      const v = r[k];
      if (v === undefined) continue;
      if (Number.isFinite(v)) last = v;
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

// ---- Demand: the all-India hourly profile, scaled to each region's peak --------------------
//
// ASSUMPTION. Every region's hourly demand has the shape of all-India demand met in the model year,
// scaled so that the year's busiest hour equals the region's assumed peak (Region.peakDemandMW):
//
//     demand(region, t) = peakDemandMW(region) x national(t) / max over the year of national
//
// No public hourly series exists that a script can download for these cities or their states, so
// this is the stated simplification: regional shapes differ (flatter in the south, a winter-evening
// peak in the hills and in Ladakh), and the national peak falls on a June afternoon.
//
// Source: CSEP Electricity & Carbon Tracker (https://carbontracker.in/), all-India 5-minute demand
// met from MERIT India (Ministry of Power), which takes it from the NLDC/RLDC SCADA of Grid Controller
// of India; scripts/fetch-demand.mjs averages it to hourly means and removes stale and glitched
// readings (data/demand/README.md). The raw series is not published: it stays in the git-ignored
// data/demand/cache. What the planner needs from it, national demand in the 672 modelled hours as a
// share of the year's peak, is committed in data/demand/india-<year>-modelled-hours.json.
//
// Time: demand hours are Indian Standard Time (UTC+05:30, hour beginning); weather hours are NASA
// POWER local solar time. The two are paired by clock label (hour h of day d with hour h of day d),
// which keeps them within an hour of each other everywhere in India.
//
// Blank hours: where the tracker has no valid reading, the hour takes the value of the same hour one
// week earlier (one week later in the first week of the year). The modelled weeks are chosen so that
// none of their hours needed filling (see REPRESENTATIVE_WEEKS).

export const NATIONAL_DEMAND = {
  source:
    "CSEP Electricity & Carbon Tracker: all-India demand met, 5-minute values from MERIT India (Ministry of Power; " +
    "NLDC/RLDC SCADA, Grid Controller of India), averaged to hourly means in Indian Standard Time",
  citation:
    "Centre for Social and Economic Progress (CSEP). CSEP Electricity & Carbon Tracker: all-India 5-minute demand met, " +
    "1 January to 31 December 2025. https://carbontracker.in/. Underlying data: MERIT India, Ministry of Power, " +
    "Government of India (NLDC/RLDC SCADA, Grid Controller of India Ltd). Retrieved 10 December 2026.",
  fillMethod:
    "Hours with no valid tracker reading take the value of the same hour one week earlier (one week later in the " +
    "first week of the year), so a long gap repeats the last measured week. No modelled hour needed filling.",
};

/** The hourly CSV written by scripts/fetch-demand.mjs (git-ignored, not published). */
export function nationalDemandFile(year = MODEL_YEAR): string {
  return path.resolve(process.cwd(), "data", "demand", "cache", `india_hourly_demand_${year}.csv`);
}

/** True when the raw national series is on this machine (needed for full-year demand, not for planning). */
export function hasNationalDemand(year = MODEL_YEAR): boolean {
  return fs.existsSync(nationalDemandFile(year));
}

export interface NationalDemand {
  year: number;
  /** Hour-beginning labels in IST, "2025-06-12T15:00". */
  timestamps: string[];
  /** All-India demand met, MW, with blank hours filled. */
  mw: Float64Array;
  /** 1 where the hour was blank in the tracker and has been filled. */
  filled: Uint8Array;
  filledHours: number;
  peakMW: number;
  peakIndex: number;
  minMW: number;
  minIndex: number;
  meanMW: number;
}

const WEEK_HOURS = 168;

/** The fill rule stated above: the same hour a week earlier, chaining back through long gaps. */
function fillFromWeekBefore(mw: Float64Array): Uint8Array {
  const filled = new Uint8Array(mw.length);
  for (let i = 0; i < mw.length; i++) {
    if (Number.isFinite(mw[i])) continue;
    filled[i] = 1;
    if (i >= WEEK_HOURS) { mw[i] = mw[i - WEEK_HOURS]; continue; }
    let j = i + WEEK_HOURS; // first week of the year: the same hour a week (or more) later
    while (j < mw.length && !Number.isFinite(mw[j])) j += WEEK_HOURS;
    if (j >= mw.length) throw new Error("national demand: no measured week to fill from");
    mw[i] = mw[j];
  }
  return filled;
}

const nationalCache = new Map<number, NationalDemand>();

export function loadNationalDemand(year = MODEL_YEAR): NationalDemand {
  const hit = nationalCache.get(year);
  if (hit) return hit;
  const file = nationalDemandFile(year);
  if (!fs.existsSync(file)) {
    throw new Error(
      `The ${year} national demand series is not on this machine (${file}). It is not published with the code; ` +
      `download it with: node scripts/fetch-demand.mjs --year ${year}`,
    );
  }
  const lines = fs.readFileSync(file, "utf8").trim().split(/\r?\n/).slice(1);
  const hours = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 3.6e6;
  if (lines.length !== hours) throw new Error(`${file}: expected ${hours} hours, found ${lines.length}`);
  const timestamps: string[] = [];
  const mw = new Float64Array(hours);
  lines.forEach((line, i) => {
    const [t, v] = line.split(",");
    timestamps.push(t);
    mw[i] = v === "" || v === undefined ? NaN : parseFloat(v);
  });
  if (timestamps[0] !== `${year}-01-01T00:00`) throw new Error(`${file}: the series must start at ${year}-01-01T00:00 IST`);
  const filled = fillFromWeekBefore(mw);
  let peakIndex = 0, minIndex = 0, sum = 0, filledHours = 0;
  for (let i = 0; i < hours; i++) {
    if (mw[i] > mw[peakIndex]) peakIndex = i;
    if (mw[i] < mw[minIndex]) minIndex = i;
    sum += mw[i];
    filledHours += filled[i];
  }
  const result: NationalDemand = {
    year, timestamps, mw, filled, filledHours,
    peakMW: mw[peakIndex], peakIndex, minMW: mw[minIndex], minIndex, meanMW: sum / hours,
  };
  nationalCache.set(year, result);
  return result;
}

/** National demand as a share of the year's busiest hour (1 at the peak), every hour of the year. */
export function nationalDemandShape(year = MODEL_YEAR): Float64Array {
  const d = loadNationalDemand(year);
  return d.mw.map((v) => v / d.peakMW);
}

// The temperature-driven demand model of earlier versions, kept for reference and for the Methods
// page. The planner no longer uses it: demand is the national profile above.
export const DEMAND = {
  coolingPerC: 0.022,  // +2.2% load per C above the comfort temperature
  coolingBaseC: 24,
  heatingPerC: 0.015,  // +1.5% per C below 12 C (only matters in the hills)
  heatingBaseC: 12,
  weekendFactor: 0.93,
};

// ---- A full year of hourly inputs for one region -------------------------------------------
export interface WeatherYear {
  region: Region;
  timestamps: string[];
  hourOfDay: number[];
  month: number[];          // 0-11
  solarCF: Float64Array;    // MW out per MW installed
  windCF: Float64Array;
  hydroDailyBudgetMWh: Float64Array; // one entry per day of the year
  temperatureC: Float64Array;
}

export interface RegionYear extends WeatherYear {
  /** The national profile scaled to the region's peak (needs the raw national series). */
  demandMW: Float64Array;
}

const weatherYearCache = new Map<string, WeatherYear>();

/** Everything that comes from the weather: available for every year in data/weather and its cache. */
export function buildWeatherYear(region: Region, year = MODEL_YEAR): WeatherYear {
  const key = `${region.name}-${year}`;
  const hit = weatherYearCache.get(key);
  if (hit) return hit;

  const weather = loadWeather(region, year);
  const n = weather.length;
  const solarCF = new Float64Array(n);
  const windCF = new Float64Array(n);
  const temperatureC = new Float64Array(n);
  const hourOfDay: number[] = [];
  const month: number[] = [];
  weather.forEach((h, i) => {
    solarCF[i] = solarPerMW(h);
    windCF[i] = windPerMW(h);
    temperatureC[i] = h.t2m;
    hourOfDay.push(Number(h.timestamp.slice(11, 13)));
    month.push(Number(h.timestamp.slice(5, 7)) - 1);
  });

  const days = Math.ceil(n / 24);
  const hydroDailyBudgetMWh = new Float64Array(days);
  for (let d = 0; d < days; d++) {
    const m = month[Math.min(d * 24, n - 1)];
    hydroDailyBudgetMWh[d] = region.existing.hydroMW * 24 * HYDRO_MONTHLY_CF[m];
  }

  const result: WeatherYear = {
    region, timestamps: weather.map((h) => h.timestamp), hourOfDay, month,
    solarCF, windCF, hydroDailyBudgetMWh, temperatureC,
  };
  weatherYearCache.set(key, result);
  return result;
}

const yearCache = new Map<string, RegionYear>();

/** The weather year plus hourly demand: the national profile scaled to the region's assumed peak. */
export function buildRegionYear(region: Region, year = MODEL_YEAR): RegionYear {
  const key = `${region.name}-${year}`;
  const hit = yearCache.get(key);
  if (hit) return hit;
  const weatherYear = buildWeatherYear(region, year);
  const shape = nationalDemandShape(year);
  if (shape.length !== weatherYear.timestamps.length) {
    throw new Error(`${region.name} ${year}: ${weatherYear.timestamps.length} weather hours but ${shape.length} demand hours`);
  }
  const demandMW = shape.map((s) => s * region.peakDemandMW);
  const result: RegionYear = { ...weatherYear, demandMW };
  yearCache.set(key, result);
  return result;
}

// ---- Representative weeks -----------------------------------------------------------------
// The plan is optimised over four weeks of the model year, one per season, each running Monday to
// Sunday. Each is the week containing the 10th of January, April, July or October (the rule of earlier
// versions), unless the national demand series has blank hours in it; then it is the nearest week with
// none. For 2025 that moves summer from 7-13 to 14-20 April (two blank hours on 7 April) and the monsoon
// from 7-13 July to 23-29 June (the tracker has no data from 30 June to 29 July), so no modelled hour
// uses filled demand. Every modelled hour stands for 8760 / 672 hours of the year.
export const REPRESENTATIVE_WEEKS = [
  { id: "winter", label: "Winter (6-12 Jan)", startDay: 5 },
  { id: "summer", label: "Summer (14-20 Apr)", startDay: 103 },
  { id: "monsoon", label: "Monsoon (23-29 Jun)", startDay: 173 },
  { id: "postmonsoon", label: "Post-monsoon (6-12 Oct)", startDay: 278 },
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

// ---- The demand the planner reads: committed with the code -----------------------------------
/** National demand in the modelled hours, as written to data/demand/india-<year>-modelled-hours.json. */
export interface ModelledDemand {
  year: number;
  source: string;
  citation: string;
  timezone: string;
  /** The year's busiest hour of the national series, which every region's peak is pinned to. */
  peakMW: number;
  peakAtIST: string;
  hours: number;
  filledHours: number;
  fillMethod: string;
  /** Modelled hours whose national value was filled (the weeks are chosen so that this is 0). */
  filledInModelledHours: number;
  weeks: { id: string; startIST: string }[];
  /** One value per modelled hour, in planningHorizon() order: national demand / peakMW. */
  shareOfPeak: number[];
}

export function modelledDemandFile(year = MODEL_YEAR): string {
  return path.resolve(process.cwd(), "data", "demand", `india-${year}-modelled-hours.json`);
}

/** Builds the committed file's contents from the raw national series (scripts/build-inputs.ts). */
export function buildModelledDemand(year = MODEL_YEAR): ModelledDemand {
  const d = loadNationalDemand(year);
  const h = planningHorizon();
  return {
    year,
    source: NATIONAL_DEMAND.source,
    citation: NATIONAL_DEMAND.citation,
    timezone: "IST (UTC+05:30); each value is the mean of the hour that begins at its label",
    peakMW: d.peakMW,
    peakAtIST: d.timestamps[d.peakIndex],
    hours: d.mw.length,
    filledHours: d.filledHours,
    fillMethod: NATIONAL_DEMAND.fillMethod,
    filledInModelledHours: h.index.reduce((s, i) => s + d.filled[i], 0),
    weeks: REPRESENTATIVE_WEEKS.map((w) => ({ id: w.id, startIST: d.timestamps[w.startDay * 24] })),
    shareOfPeak: h.index.map((i) => d.mw[i] / d.peakMW),
  };
}

const modelledCache = new Map<number, ModelledDemand>();

/** Reads the committed modelled-hours file, so planning works without the raw series. */
export function loadModelledDemand(year = MODEL_YEAR): ModelledDemand {
  const hit = modelledCache.get(year);
  if (hit) return hit;
  const file = modelledDemandFile(year);
  if (!fs.existsSync(file)) {
    throw new Error(`${file} is missing. Rebuild it with node scripts/fetch-demand.mjs, then npx tsx scripts/build-inputs.ts`);
  }
  const d = JSON.parse(fs.readFileSync(file, "utf8")) as ModelledDemand;
  const h = planningHorizon();
  const stale =
    d.year !== year || d.shareOfPeak.length !== h.index.length ||
    REPRESENTATIVE_WEEKS.some((w, i) => d.weeks[i]?.id !== w.id || d.weeks[i]?.startIST !== `${year}-${isoDay(year, w.startDay)}T00:00`);
  if (stale) throw new Error(`${file} does not match the modelled weeks; rebuild it with npx tsx scripts/build-inputs.ts`);
  modelledCache.set(year, d);
  return d;
}

/** "MM-DD" of a 0-based day of the year. */
function isoDay(year: number, dayOfYear: number): string {
  return new Date(Date.UTC(year, 0, 1 + dayOfYear)).toISOString().slice(5, 10);
}

/** Where the demand series comes from, as the app and the inputs files state it. */
export function demandSourceFor(region: Region, year = MODEL_YEAR): string {
  const mw = String(region.peakDemandMW).replace(/\B(?=(\d{3})+(?!\d))/g, ","); // no locale: same text on every machine
  return (
    `All-India hourly demand met in ${year} (CSEP Electricity & Carbon Tracker; underlying data MERIT India and ` +
    `Grid-India SCADA), scaled so that the year's busiest hour equals ${region.name}'s assumed peak of ${mw} MW. ` +
    `An assumption: the region's load is taken to have the national shape.`
  );
}

/** @deprecated The temperature model's description; the planner now uses the national profile. */
export const DEMAND_SOURCE_MODELLED =
  "Modelled: a daily load shape for an Indian distribution zone, raised by cooling and heating load from " +
  "NASA POWER temperature, scaled to the region's peak (a stated assumption).";

/** Reduces a region's year to the four representative weeks the linear program uses. */
export function buildPlanningInputs(regionOrName: Region | string, year = MODEL_YEAR): PlanningInputs {
  const region = typeof regionOrName === "string" ? getRegion(regionOrName) : regionOrName;
  if (!region) throw Object.assign(new Error(`Unknown region "${regionOrName}"`), { status: 400 });
  const y = buildWeatherYear(region, year);
  const demand = loadModelledDemand(year);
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
    demandMW: demand.shareOfPeak.map((s) => s * region.peakDemandMW),
    hydroBudgetMWh: h.dayOfYear.map((d) => y.hydroDailyBudgetMWh[d]),
    annualSolarCF: annualCapacityFactor(y.solarCF),
    annualWindCF: annualCapacityFactor(y.windCF),
    demandSource: demandSourceFor(region, year),
  };
}
