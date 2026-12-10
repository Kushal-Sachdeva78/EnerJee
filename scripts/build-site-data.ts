// Writes the site's precomputed data in client/public/data/site, for the pages that show a region
// without running the solver. Every number comes from the data files and the model:
//
//   regions.json           each region's weather and default plan in the model year (2025), its
//                          2021-2025 trend and its wind rose
//   demand.json            the all-India demand profile behind every region's hourly demand
//   carpet/<region>.json   every hour of the model year: solar and wind output and air temperature
//
// Needs the raw national demand (node scripts/fetch-demand.mjs) and the 2021-2024 weather in the
// cache (npx tsx scripts/fetch-nasa-power.ts). Neither is published; these summaries are.
// Run with: npx tsx scripts/build-site-data.ts
import fs from "node:fs";
import path from "node:path";
import { REGIONS, HYDRO_MONTHLY_CF, type Region } from "../shared/model/regions";
import {
  MODEL_YEAR, TREND_YEARS, NATIONAL_DEMAND, annualCapacityFactor, buildPlanningInputs, buildRegionYear,
  buildWeatherYear, loadNationalDemand, loadWeather, type WeatherHour, type WeatherYear,
} from "../server/model/profiles";
import { getHighs } from "../server/model/planner";
import { runPlan } from "../shared/model/planner";

const round = (v: number, d = 3) => Math.round(v * 10 ** d) / 10 ** d;
const rel = (file: string) => path.relative(process.cwd(), file);

function dailyMeans(series: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let d = 0; d * 24 < series.length; d++) {
    let s = 0;
    for (let h = 0; h < 24; h++) s += series[d * 24 + h];
    out.push(round(s / 24));
  }
  return out;
}

function hourOfDayMeans(series: ArrayLike<number>, hourOfDay: number[]): number[] {
  const sum = new Array(24).fill(0), n = new Array(24).fill(0);
  for (let i = 0; i < series.length; i++) { sum[hourOfDay[i]] += series[i]; n[hourOfDay[i]]++; }
  return sum.map((s, h) => round(s / n[h]));
}

function monthlyMeans(series: ArrayLike<number>, month: number[]): number[] {
  const sum = new Array(12).fill(0), n = new Array(12).fill(0);
  for (let i = 0; i < series.length; i++) { sum[month[i]] += series[i]; n[month[i]]++; }
  return sum.map((s, m) => round(s / n[m]));
}

const mean = (a: ArrayLike<number>) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s / a.length; };

// ---- Trend: the same physical models run on each year's hourly weather --------------------------
function trend(region: Region) {
  const years = [...TREND_YEARS];
  const ys = years.map((y) => buildWeatherYear(region, y));
  return {
    years,
    solarCF: ys.map((y) => round(annualCapacityFactor(y.solarCF), 4)),
    windCF: ys.map((y) => round(annualCapacityFactor(y.windCF), 4)),
  };
}

// ---- Wind rose: 16 sectors of 22.5 degrees centred on N, NNE, ... by where the wind comes from ----
const SECTORS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];

function windRose(weather: WeatherHour[], windCF: Float64Array) {
  const hours = new Array(16).fill(0), speed = new Array(16).fill(0), output = new Array(16).fill(0);
  let n = 0, totalOutput = 0;
  weather.forEach((h, i) => {
    if (h.wd50m === undefined || !Number.isFinite(h.wd50m)) return;
    const sector = Math.floor((((h.wd50m % 360) + 360 + 11.25) % 360) / 22.5);
    hours[sector]++; speed[sector] += h.ws50m; output[sector] += windCF[i];
    n++; totalOutput += windCF[i];
  });
  if (n !== weather.length) throw new Error(`wind rose: ${weather.length - n} hours without a direction`);
  return {
    sectors: SECTORS,
    /** Share of the year's hours with the wind from each sector (sums to 1). */
    hourShare: hours.map((c) => round(c / n, 4)),
    /** Mean wind speed at 50 m in those hours, m/s. */
    meanSpeedMS: speed.map((v, s) => (hours[s] ? round(v / hours[s], 2) : 0)),
    /** Share of the year's wind output (the model's power curve) that came from each sector. */
    outputShare: output.map((v) => (totalOutput > 0 ? round(v / totalOutput, 4) : 0)),
  };
}

// ---- Carpet: 365 x 24 grids, two hexadecimal digits per hour so a region fits in under 60 KB -------
const TEMP_OFFSET = 64;

function carpet(region: Region, year: WeatherYear) {
  const days = year.timestamps.length / 24;
  const grid = (value: (i: number) => number) =>
    Array.from({ length: days }, (_, d) => {
      let s = "";
      for (let h = 0; h < 24; h++) {
        const v = Math.round(value(d * 24 + h));
        if (!(v >= 0 && v <= 255)) throw new Error(`${region.name}: ${v} does not fit two hex digits`);
        s += v.toString(16).padStart(2, "0");
      }
      return s;
    });
  return {
    region: region.name,
    year: MODEL_YEAR,
    days,
    hoursPerDay: 24,
    time: "Local solar time. Row d is day d of the year (1 January is row 0); hour h is the hour that starts at h:00.",
    encoding:
      "Each grid holds one string per day of 48 hexadecimal digits, two per hour, 00:00 first: hour h of day d is " +
      "parseInt(grid[d].slice(2 * h, 2 * h + 2), 16). solarPct and windPct are output per MW installed in whole " +
      `percent (0-100), from the model's PV and wind models. tempC is air temperature at 2 m in whole degrees C plus ${TEMP_OFFSET}.`,
    tempOffset: TEMP_OFFSET,
    solarPct: grid((i) => 100 * year.solarCF[i]),
    windPct: grid((i) => 100 * year.windCF[i]),
    tempC: grid((i) => Math.round(year.temperatureC[i]) + TEMP_OFFSET),
  };
}

// ---- The national demand profile ---------------------------------------------------------------
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const dayLabel = (ts: string) => `${Number(ts.slice(8, 10))} ${MONTHS[Number(ts.slice(5, 7)) - 1]}`;

function nationalProfile() {
  const d = loadNationalDemand(MODEL_YEAR);
  const n = d.mw.length;
  const hod = new Array(24).fill(0), hodN = new Array(24).fill(0);
  const mon = new Array(12).fill(0), monN = new Array(12).fill(0);
  const wd = new Array(7).fill(0), wdN = new Array(7).fill(0);
  let total = 0;
  d.timestamps.forEach((t, i) => {
    const v = d.mw[i];
    const h = Number(t.slice(11, 13)), m = Number(t.slice(5, 7)) - 1;
    const w = new Date(`${t.slice(0, 10)}T00:00:00Z`).getUTCDay(); // IST calendar date, Sunday = 0
    hod[h] += v; hodN[h]++; mon[m] += v; monN[m]++; wd[w] += v; wdN[w]++;
    total += v;
  });
  const meanMW = total / n;
  const hodMean = hod.map((s, h) => s / hodN[h]);
  const hodAvg = mean(hodMean);
  // Runs of filled hours of two days or more, for the note on where the gaps were.
  const long: string[] = [];
  for (let i = 0; i < n;) {
    if (!d.filled[i]) { i++; continue; }
    let e = i;
    while (e < n && d.filled[e]) e++;
    if (e - i >= 48) long.push(`${dayLabel(d.timestamps[i])} to ${dayLabel(d.timestamps[e - 1])}`);
    i = e;
  }
  const fmtInt = (v: number) => String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return {
    source: NATIONAL_DEMAND.source,
    citation: NATIONAL_DEMAND.citation,
    year: MODEL_YEAR,
    hours: n,
    filledHours: d.filledHours,
    fillMethod:
      `${NATIONAL_DEMAND.fillMethod} ${fmtInt(d.filledHours)} of ${fmtInt(n)} hours were filled` +
      (long.length ? `, most of them in the tracker's longest gaps (${long.join("; ")})` : "") +
      ". The figures here include the filled hours.",
    averageDay: hodMean.map((v) => round(v / hodAvg, 4)),
    monthlyMean: mon.map((s, m) => round(s / monN[m] / meanMW, 4)),
    weekday: wd.map((s, w) => round(s / wdN[w] / meanMW, 4)),
    peakGW: round(d.peakMW / 1000, 2),
    peakAt: `${d.timestamps[d.peakIndex]}+05:30`,
    minGW: round(d.minMW / 1000, 2),
    meanGW: round(meanMW / 1000, 2),
    annualTWh: round(total / 1e6, 1),
  };
}

async function main() {
  const highs = await getHighs();
  const dir = path.resolve("client", "public", "data", "site");
  const carpetDir = path.join(dir, "carpet");
  fs.mkdirSync(carpetDir, { recursive: true });

  const regions = [];
  for (const region of REGIONS) {
    const weather = loadWeather(region);
    const year = buildRegionYear(region);
    const inputs = buildPlanningInputs(region);
    const plan = runPlan(highs, inputs, { costWeight: 0.5, allowed: { solar: true, wind: true, storage: true } });
    const demand = Array.from(year.demandMW);
    const t = trend(region);
    regions.push({
      name: region.name, state: region.state, lat: region.lat, lon: region.lon, note: region.note,
      peakDemandMW: region.peakDemandMW, gridImportLimitMW: region.gridImportLimitMW,
      existing: region.existing, maxNew: region.maxNew,
      weather: {
        // kWh per m2 per day: the hourly W/m2 values summed over the year
        ghiKWhPerM2Day: round(weather.reduce((s, h) => s + h.ghi, 0) / 1000 / (weather.length / 24), 2),
        windSpeed50mMS: round(mean(weather.map((h) => h.ws50m)), 2),
        meanTempC: round(mean(weather.map((h) => h.t2m)), 1),
        maxTempC: round(Math.max(...weather.map((h) => h.t2m)), 1),
        minTempC: round(Math.min(...weather.map((h) => h.t2m)), 1),
        hours: weather.length,
      },
      annualCF: { solar: round(mean(year.solarCF), 4), wind: round(mean(year.windCF), 4) },
      daily: { solarCF: dailyMeans(year.solarCF), windCF: dailyMeans(year.windCF), demandMW: dailyMeans(demand).map((v) => Math.round(v)) },
      averageDay: {
        solarCF: hourOfDayMeans(year.solarCF, year.hourOfDay),
        windCF: hourOfDayMeans(year.windCF, year.hourOfDay),
        demandMW: hourOfDayMeans(demand, year.hourOfDay).map((v) => Math.round(v)),
      },
      monthly: {
        solarCF: monthlyMeans(year.solarCF, year.month),
        windCF: monthlyMeans(year.windCF, year.month),
        hydroCF: region.existing.hydroMW > 0 ? HYDRO_MONTHLY_CF : null,
      },
      weeks: inputs.weeks.map((w) => ({ id: w.id, label: w.label, startDay: w.startDay, startISO: w.startISO })),
      plan: {
        costWeight: 0.5,
        optimized: { capacity: plan.plan.optimized, metrics: plan.metrics.optimized },
        baseline: { capacity: plan.plan.baseline, metrics: plan.metrics.baseline },
        variables: plan.solver.variables, constraints: plan.solver.constraints,
      },
      trend: t,
      windRose: windRose(weather, year.windCF),
    });

    const carpetFile = path.join(carpetDir, `${region.name.toLowerCase()}.json`);
    fs.writeFileSync(carpetFile, JSON.stringify(carpet(region, year)));
    const o = plan.plan.optimized, m = plan.metrics.optimized;
    console.log(
      `${region.name}: solar CF ${(100 * mean(year.solarCF)).toFixed(1)}%, wind CF ${(100 * mean(year.windCF)).toFixed(1)}%; ` +
      `trend solar ${t.solarCF.map((v) => (100 * v).toFixed(1)).join("/")}, wind ${t.windCF.map((v) => (100 * v).toFixed(1)).join("/")}; ` +
      `plan +${o.newSolarMW.toFixed(0)} MW solar, +${o.newWindMW.toFixed(0)} MW wind, ${o.batteryMWh.toFixed(0)} MWh battery, ` +
      `RE ${m.renewableSharePct.toFixed(1)}%, Rs ${m.costPerMWh.toFixed(0)}/MWh, curtailed ${m.curtailmentPct.toFixed(1)}%; ` +
      `carpet ${(fs.statSync(carpetFile).size / 1024).toFixed(1)} KB`,
    );
  }

  const file = path.join(dir, "regions.json");
  fs.writeFileSync(file, JSON.stringify({
    year: MODEL_YEAR,
    weatherSource: "NASA POWER hourly (GHI, T2M, WS50M, WD50M), local solar time",
    demandSource: `All-India hourly demand met in ${MODEL_YEAR} (CSEP Electricity & Carbon Tracker), scaled to each region's assumed peak`,
    trendYears: [...TREND_YEARS],
    regions,
  }));
  console.log(`${(fs.statSync(file).size / 1024).toFixed(0)} KB -> ${rel(file)}`);

  const demandFile = path.join(dir, "demand.json");
  const profile = nationalProfile();
  fs.writeFileSync(demandFile, JSON.stringify(profile));
  console.log(
    `National demand ${profile.year}: peak ${profile.peakGW} GW at ${profile.peakAt}, mean ${profile.meanGW} GW, ` +
    `min ${profile.minGW} GW, ${profile.annualTWh} TWh, ${profile.filledHours} hours filled -> ${rel(demandFile)}`,
  );
  console.log(profile.fillMethod);
}

main().catch((e) => { console.error(e); process.exit(1); });
