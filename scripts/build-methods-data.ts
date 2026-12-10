// Writes the Methods page's data, so the page can let people play with the model without
// re-implementing it:
//   client/public/data/methods/models.json  the PV and wind models on a grid, each region's weather
//                                           as the models see it, and the rule of thumb worked through
//   client/public/data/methods/tests.json   the result of one `vitest run`: every test, grouped
// Every number is computed by the model's own functions and constants (server/model/profiles.ts,
// shared/model) on the model year's weather files; the year and the regions come from the model.
// Run with: npx tsx scripts/build-methods-data.ts   (--skip-tests keeps tests.json; --tests-json=<file> records an earlier run)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { REGIONS, TECH, annualisedCost } from "../shared/model/regions";
import { lcoe } from "../shared/model/baseline";
import { runPlan } from "../shared/model/planner";
// A namespace import: the weather side of the model is being extended, and a missing export
// should fail with a clear message below rather than at load time.
import * as profiles from "../server/model/profiles";
import { getHighs } from "../server/model/planner";

const round = (v: number, d = 3) => Math.round(v * 10 ** d) / 10 ** d;
const steps = (start: number, end: number, step: number) =>
  Array.from({ length: Math.round((end - start) / step) + 1 }, (_, i) => round(start + i * step, 4));
const quantile = (sorted: number[], q: number) => {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
};
const mean = (a: ArrayLike<number>) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s / a.length; };
function check(ok: boolean, what: string) { if (!ok) throw new Error(`Check failed: ${what}`); }
function need<T>(v: T | undefined, name: string): T {
  if (v === undefined) throw new Error(`server/model/profiles.ts no longer exports ${name}; update this script`);
  return v;
}

const P = profiles as unknown as Record<string, unknown>;
type Hour = { timestamp: string; ghi: number; t2m: number; ws50m: number };
const PV = need(P.PV as { noctC: number; tempCoeff: number; systemLosses: number; inverterLoadingRatio: number } | undefined, "PV");
const WIND = need(P.WIND as { shearExponent: number; hubHeightM: number; cutInMS: number; ratedMS: number; cutOutMS: number; losses: number } | undefined, "WIND");
const solarPerMW = need(P.solarPerMW as ((h: Hour) => number) | undefined, "solarPerMW");
const windPerMW = need(P.windPerMW as ((h: Hour) => number) | undefined, "windPerMW");
const loadWeather = need(P.loadWeather as ((r: (typeof REGIONS)[number], year?: number) => Hour[]) | undefined, "loadWeather");
// The weather side of a region's year (solar and wind per MW); full-year demand is not needed here.
type WeatherYearFn = (r: (typeof REGIONS)[number], year?: number) => { solarCF: ArrayLike<number>; windCF: ArrayLike<number> };
const buildWeatherYear = need((P.buildWeatherYear ?? P.buildRegionYear) as WeatherYearFn | undefined, "buildWeatherYear");
const buildPlanningInputs = need(P.buildPlanningInputs as ((r: (typeof REGIONS)[number], year?: number) => import("../shared/model/types").PlanningInputs) | undefined, "buildPlanningInputs");

/** NASA POWER gives wind at 50 m; the model lifts it to the hub with a power law. */
const MEASURED_AT_M = 50;
const BRIGHT_WM2 = 500;
const HOURS_IN_YEAR = 8760;

// ---- PV: output per MW (AC) over irradiance and cell temperature ------------------------------
// solarPerMW takes air temperature; the cell runs (NOCT - 20) / 800 degrees warmer per W/m2, so the
// air temperature that gives a chosen cell temperature is passed in.
const cellRisePerWm2 = (PV.noctC - 20) / 800;
const PV_GHI = steps(0, 1100, 20);
const PV_CELL = steps(0, 80, 5);
const pvAt = (year: number, ghi: number, cellC: number) =>
  solarPerMW({ timestamp: `${year}-06-01T12:00`, ghi, t2m: cellC - cellRisePerWm2 * ghi, ws50m: 0 });
const pvTempFactor = PV_CELL.map((c) => 1 + PV.tempCoeff * (c - 25));
// Irradiance above which the inverter clips (DC output would pass 1 MW per MW of inverter).
const pvClipGhi = pvTempFactor.map((f) => 1000 / (f * PV.systemLosses * PV.inverterLoadingRatio));

// ---- Wind: output per MW over wind speed at hub height ----------------------------------------
const shear = (WIND.hubHeightM / MEASURED_AT_M) ** WIND.shearExponent;
const WIND_V = steps(0, 30, 0.1);

/** Regions are read from shared/model/regions.ts; their names can prefix test titles. */
const NAMES = REGIONS.map((r) => r.name).sort((a, b) => b.length - a.length);

interface Assertion { ancestorTitles: string[]; title: string; status: string }
interface VitestJson { numTotalTests: number; numPassedTests: number; numFailedTests: number; numPendingTests: number; numTodoTests: number; startTime: number; success: boolean; testResults: { name: string; assertionResults: Assertion[] }[] }

/**
 * Records one run of the test suite and groups the results: tests repeated for each region share a
 * row. With --tests-json=<file> it records a run already made with
 * `npx vitest run --reporter=default --reporter=json --outputFile=<file>`; otherwise it runs the suite.
 */
function recordTests(dir: string, from?: string) {
  let run: VitestJson;
  if (from) {
    run = JSON.parse(fs.readFileSync(from, "utf8")) as VitestJson;
  } else {
    const tmp = path.join(os.tmpdir(), `enerjee-vitest-${process.pid}.json`);
    console.log("Running the tests (npx vitest run)...");
    // Vitest's own command-line entry, run by this Node: no shell, so no quoting of the paths.
    const cli = path.resolve("node_modules", "vitest", "vitest.mjs");
    spawnSync(process.execPath, [cli, "run", "--reporter=json", `--outputFile=${tmp}`], { cwd: process.cwd(), stdio: "ignore" });
    if (!fs.existsSync(tmp)) throw new Error("vitest wrote no results");
    run = JSON.parse(fs.readFileSync(tmp, "utf8")) as VitestJson;
    fs.rmSync(tmp, { force: true });
  }

  const groups: { suite: string; title: string; file: string; perRegion: boolean; results: { region: string | null; status: string }[] }[] = [];
  const index = new Map<string, number>();
  const files: { path: string; tests: number; passed: number }[] = [];
  for (const f of run.testResults) {
    // Paths relative to the repository, so no local folder names leave this machine.
    const rel = path.relative(process.cwd(), f.name).split(path.sep).join("/");
    files.push({ path: rel, tests: f.assertionResults.length, passed: f.assertionResults.filter((a) => a.status === "passed").length });
    for (const a of f.assertionResults) {
      const suite = a.ancestorTitles.join(" / ");
      let region: string | null = null;
      let title = a.title;
      for (const name of NAMES) {
        if (title.startsWith(`${name}: `)) { region = name; title = title.slice(name.length + 2); break; }
        if (title.startsWith(`${name} `)) { region = name; title = title.slice(name.length + 1); break; }
        // A region named inside the title ("... for Jodhpur is ...") reads as "each region" on its row.
        const inside = new RegExp(`(^|\\s)${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=[\\s.,:;]|$)`);
        if (inside.test(title)) { region = name; title = title.replace(inside, "$1each region"); break; }
      }
      title = title.charAt(0).toUpperCase() + title.slice(1);
      const key = `${rel}|${suite}|${title}|${region !== null}`;
      let gi = index.get(key);
      if (gi === undefined) {
        gi = groups.length;
        index.set(key, gi);
        groups.push({ suite, title, file: rel, perRegion: region !== null, results: [] });
      }
      groups[gi].results.push({ region, status: a.status });
    }
  }
  const out = {
    runner: "Vitest",
    command: "npx vitest run",
    ranAt: new Date(run.startTime).toISOString(),
    total: run.numTotalTests,
    passed: run.numPassedTests,
    failed: run.numFailedTests,
    skipped: run.numPendingTests + run.numTodoTests,
    files,
    groups,
  };
  const file = path.join(dir, "tests.json");
  fs.writeFileSync(file, JSON.stringify(out));
  console.log(`${out.passed} of ${out.total} tests passed (${out.failed} failed) -> ${path.relative(process.cwd(), file)}`);
}

async function main() {
  const highs = await getHighs();
  const first = buildPlanningInputs(REGIONS[0]);
  const year = first.year;
  const modelled = first.demandMW.length;
  const hourWeight = first.hourWeight;

  // The PV clipping points must be where the model's own function reaches 1.
  pvClipGhi.forEach((g, i) => {
    check(pvAt(year, g * 0.995, PV_CELL[i]) < 1 && pvAt(year, Math.min(2000, g * 1.005), PV_CELL[i]) === 1, `PV clipping point at ${PV_CELL[i]} C`);
  });
  const windAtHub = (v: number) => windPerMW({ timestamp: `${year}-06-01T12:00`, ghi: 0, t2m: 25, ws50m: v / shear });
  check(windAtHub(WIND.cutInMS - 0.05) === 0 && windAtHub(WIND.ratedMS + 0.05) === WIND.losses && windAtHub(WIND.cutOutMS + 0.05) === 0,
    "the power curve's cut-in, rated and cut-out speeds are where the model says");

  const pvRegions: Record<string, unknown> = {};
  const windRegions: Record<string, unknown> = {};
  const ruleRegions: Record<string, unknown> = {};

  for (const region of REGIONS) {
    const weather = loadWeather(region, year);
    const yearData = buildWeatherYear(region, year);
    const n = weather.length;

    // PV: cell temperatures in bright hours, and how often the inverter clipped.
    const brightCell = weather.filter((h) => h.ghi >= BRIGHT_WM2).map((h) => h.t2m + cellRisePerWm2 * h.ghi).sort((a, b) => a - b);
    let clipped = 0;
    for (let i = 0; i < n; i++) if (yearData.solarCF[i] >= 1) clipped++;
    const cellQ = brightCell.length
      ? { p10: quantile(brightCell, 0.1), p50: quantile(brightCell, 0.5), p90: quantile(brightCell, 0.9), max: brightCell[brightCell.length - 1] }
      : null;
    pvRegions[region.name] = {
      brightHours: brightCell.length,
      brightCellC: cellQ && { p10: round(cellQ.p10, 1), p50: round(cellQ.p50, 1), p90: round(cellQ.p90, 1), max: round(cellQ.max, 1) },
      clippedHours: clipped,
      maxGhi: round(Math.max(...weather.map((h) => h.ghi)), 0),
      annualCF: round(mean(yearData.solarCF), 4),
    };

    // Wind: hours at each hub-height speed, and in each part of the power curve.
    const hub = weather.map((h) => h.ws50m * shear);
    const bins = new Array(21).fill(0); // 1 m/s bins; the last holds 20 m/s and above
    const regimes = { below: 0, ramp: 0, rated: 0, cutOut: 0 };
    for (const v of hub) {
      bins[Math.min(20, Math.floor(v))]++;
      if (v < WIND.cutInMS) regimes.below++;
      else if (v < WIND.ratedMS) regimes.ramp++;
      else if (v < WIND.cutOutMS) regimes.rated++;
      else regimes.cutOut++;
    }
    windRegions[region.name] = {
      meanHubMS: round(mean(hub), 2),
      maxHubMS: round(Math.max(...hub), 1),
      hourShare: bins.map((b) => round(b / n, 4)),
      regimeShare: {
        below: round(regimes.below / n, 4), ramp: round(regimes.ramp / n, 4),
        rated: round(regimes.rated / n, 4), cutOut: round(regimes.cutOut / n, 4),
      },
      annualCF: round(mean(yearData.windCF), 4),
    };

    // Rule of thumb, worked through: the steps of shared/model/baseline.ts, with the target taken
    // from the optimised plan at the middle of the slider (as the planner does).
    const inputs = buildPlanningInputs(region, year);
    const plan = runPlan(highs, inputs, { costWeight: 0.5, allowed: { solar: true, wind: true, storage: true } });
    const target = plan.dispatch.optimized.reduce((s, h) => s + h.solar + h.wind, 0) * inputs.hourWeight;
    const cf = { solar: inputs.annualSolarCF, wind: inputs.annualWindCF };
    const existingMWh = region.existing.solarMW * cf.solar * HOURS_IN_YEAR + region.existing.windMW * cf.wind * HOURS_IN_YEAR;
    const order = (["solar", "wind"] as const).filter((t) => cf[t] > 0).sort((a, b) => lcoe(a, cf[a]) - lcoe(b, cf[b]));
    const built = plan.plan.baseline;
    const builtMWh = built.newSolarMW * cf.solar * HOURS_IN_YEAR + built.newWindMW * cf.wind * HOURS_IN_YEAR;
    const keys = ["demand", "hydro", "solar", "wind", "grid", "batteryDischarge", "backup", "batteryCharge", "curtailed"] as const;
    const averageDay = (rows: typeof plan.dispatch.optimized) => {
      const out: Record<string, number[]> = {};
      for (const k of keys) {
        const sum = new Array(24).fill(0), cnt = new Array(24).fill(0);
        rows.forEach((row, t) => { const h = inputs.hourOfDay[t]; sum[h] += row[k]; cnt[h]++; });
        out[k] = sum.map((s, h) => round(s / Math.max(1, cnt[h]), 1));
      }
      return out;
    };
    const metrics = (m: typeof plan.metrics.optimized) => ({
      costPerMWh: Math.round(m.costPerMWh), emissionsKt: round(m.emissionsTonnesPerYear / 1000, 1),
      renewableSharePct: round(m.renewableSharePct, 1), curtailmentPct: round(m.curtailmentPct, 1),
      gridImportGWh: round(m.gridImportGWh, 1), reliabilityPct: round(m.reliabilityPct, 2),
    });
    ruleRegions[region.name] = {
      annualCF: { solar: round(cf.solar, 4), wind: round(cf.wind, 4) },
      annualisedRsPerMW: {
        solar: Math.round(annualisedCost(TECH.solar.capexPerMW, TECH.solar.lifeYears, TECH.solar.fixedOMPct)),
        wind: Math.round(annualisedCost(TECH.wind.capexPerMW, TECH.wind.lifeYears, TECH.wind.fixedOMPct)),
      },
      lcoeRsPerMWh: { solar: cf.solar > 0 ? Math.round(lcoe("solar", cf.solar)) : null, wind: cf.wind > 0 ? Math.round(lcoe("wind", cf.wind)) : null },
      order,
      existingMWh: Math.round(existingMWh),
      targetMWh: Math.round(target),
      gapMWh: Math.round(Math.max(0, target - existingMWh)),
      builtMWh: Math.round(builtMWh),
      unmetMWh: Math.round(Math.max(0, target - existingMWh - builtMWh)),
      built: { solarMW: round(built.newSolarMW, 1), windMW: round(built.newWindMW, 1) },
      limits: { solarMW: region.maxNew.solarMW, windMW: region.maxNew.windMW },
      optimizedBuild: {
        solarMW: round(plan.plan.optimized.newSolarMW, 1), windMW: round(plan.plan.optimized.newWindMW, 1),
        batteryMWh: round(plan.plan.optimized.batteryMWh, 1), batteryMW: round(plan.plan.optimized.batteryMW, 1),
      },
      metrics: { optimized: metrics(plan.metrics.optimized), baseline: metrics(plan.metrics.baseline) },
      averageDay: { optimized: averageDay(plan.dispatch.optimized), baseline: averageDay(plan.dispatch.baseline) },
    };
    console.log(`${region.name}: rule builds ${built.newSolarMW.toFixed(0)} MW solar, ${built.newWindMW.toFixed(0)} MW wind; ${clipped} clipped hours`);
  }

  const out = {
    year,
    regions: REGIONS.map((r) => r.name),
    source: `scripts/build-methods-data.ts, from server/model/profiles.ts and shared/model on the ${year} weather files`,
    horizon: {
      weeks: first.weeks.map((w) => ({ id: w.id, label: w.label, startDay: w.startDay, startISO: w.startISO })),
      modelledHours: modelled,
      hourWeight: round(hourWeight, 4),
      hoursInYear: round(hourWeight * modelled, 0),
    },
    pv: {
      noctC: PV.noctC, tempCoeff: PV.tempCoeff, systemLosses: PV.systemLosses, inverterLoadingRatio: PV.inverterLoadingRatio,
      cellRisePerWm2, brightWm2: BRIGHT_WM2,
      ghi: PV_GHI,
      cellC: PV_CELL,
      out: PV_CELL.map((c) => PV_GHI.map((g) => round(pvAt(year, g, c), 4))),
      tempFactor: pvTempFactor.map((f) => round(f, 4)),
      clipGhi: pvClipGhi.map((g) => Math.round(g)),
      regions: pvRegions,
    },
    wind: {
      cutInMS: WIND.cutInMS, ratedMS: WIND.ratedMS, cutOutMS: WIND.cutOutMS, losses: WIND.losses,
      shearExponent: round(WIND.shearExponent, 6), hubHeightM: WIND.hubHeightM, measuredAtM: MEASURED_AT_M, shear: round(shear, 4),
      hubMS: { start: 0, step: 0.1, n: WIND_V.length },
      out: WIND_V.map((v) => round(windAtHub(v), 4)),
      regions: windRegions,
    },
    ruleOfThumb: { costWeight: 0.5, regions: ruleRegions },
  };

  const dir = path.resolve("client", "public", "data", "methods");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "models.json");
  fs.writeFileSync(file, JSON.stringify(out));
  console.log(`${(fs.statSync(file).size / 1024).toFixed(1)} KB -> ${path.relative(process.cwd(), file)}`);

  const from = process.argv.find((a) => a.startsWith("--tests-json="))?.slice("--tests-json=".length);
  if (!process.argv.includes("--skip-tests")) recordTests(dir, from);
}

main().catch((e) => { console.error(e); process.exit(1); });
