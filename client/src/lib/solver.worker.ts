/// <reference lib="webworker" />
// Runs the planning model in the browser: loads HiGHS (WebAssembly) and a region's prepared
// inputs, then calls the same shared model the server and the tests use.
import highsLoader from "highs";
import wasmUrl from "highs/runtime?url";
import { runPlan, runFrontier, runBatterySensitivity } from "@shared/model/planner";
import type { Allowed, HighsLike, PlanningInputs } from "@shared/model/types";
import type { PlanResult } from "@shared/model/planner";
import type { Region } from "@shared/model/regions";
import { applyScenario, type ScenarioLevers, type ScenarioTotals } from "@shared/model/scenario";

export type SolveKind = "plan" | "frontier" | "sensitivity";
export interface SolveRequest {
  id: number;
  kind: SolveKind;
  base: string;
  region: string;
  costWeight: number;
  allowed: Allowed;
}

let highsPromise: Promise<HighsLike> | null = null;
const getHighs = () =>
  (highsPromise ??= highsLoader({ locateFile: () => wasmUrl }) as unknown as Promise<HighsLike>);

const inputs = new Map<string, Promise<PlanningInputs>>();
function loadInputs(base: string, region: string): Promise<PlanningInputs> {
  const key = region.toLowerCase();
  let p = inputs.get(key);
  if (!p) {
    p = fetch(`${base}data/inputs/${key}.json`).then((r) => {
      if (!r.ok) throw new Error(`Could not load the inputs for ${region} (HTTP ${r.status})`);
      return r.json() as Promise<PlanningInputs>;
    });
    inputs.set(key, p);
    p.catch(() => inputs.delete(key));
  }
  return p;
}

// ---- Smart City: the same plan for a city whose demand has changed ---------------------------------

/** Re-plan a region after the Smart City levers have rewritten its hourly demand. */
export interface ScenarioRequest {
  id: number;
  kind: "scenario";
  base: string;
  region: string;
  costWeight: number;
  allowed: Allowed;
  levers: ScenarioLevers;
}

/** The scenario's hourly series, one entry per modelled hour (the same hours as the plans' rows). */
export interface ScenarioSeries {
  /** Demand as it is, and with the changes (what the changed plan serves), MW. */
  baseMW: number[];
  demandMW: number[];
  /** What each lever did to the hour, MW. */
  efficiencyMW: number[];
  shiftMW: number[];
  evMW: number[];
  rooftopOutputMW: number[];
  rooftopUsedMW: number[];
  rooftopLostMW: number[];
  /** The weather: output per MW installed, 0 to 1. */
  solarCF: number[];
  windCF: number[];
}

export interface ScenarioJobResult {
  /** The region as the inputs describe it: fleet today, import limit and build limits. */
  region: Region;
  /** Weather year of the inputs, and the hours of the year each modelled hour stands for. */
  year: number;
  hourWeight: number;
  weeks: PlanningInputs["weeks"];
  costWeight: number;
  allowed: Allowed;
  /** The levers as applied (cleaned by the model). */
  levers: ScenarioLevers;
  /** The city as it is and the city with the changes: same weather, costs, limits and weighting. */
  before: PlanResult;
  after: PlanResult;
  series: ScenarioSeries;
  /** MWh over the modelled hours, and a year's worth (scaled as the planner scales hours). */
  modelled: ScenarioTotals;
  annual: ScenarioTotals;
  /** Wall time of the changed city's plan in the worker: LP build, HiGHS solve and metrics, ms. */
  replanMs: number;
  /** Whether the city as it is came from this worker's cache rather than a fresh solve. */
  beforeReused: boolean;
}

// The city as it is depends only on the region, the weighting and what may be built: keep the last few.
const originalPlans = new Map<string, PlanResult>();
function originalPlan(highs: HighsLike, data: PlanningInputs, costWeight: number, allowed: Allowed) {
  const key = `${data.region.name}|${data.year}|${costWeight.toFixed(4)}|${allowed.solar}${allowed.wind}${allowed.storage}`;
  const hit = originalPlans.get(key);
  if (hit) return { plan: hit, reused: true };
  const plan = runPlan(highs, data, { costWeight, allowed });
  originalPlans.set(key, plan);
  if (originalPlans.size > 12) originalPlans.delete(originalPlans.keys().next().value as string);
  return { plan, reused: false };
}

async function runScenarioJob(req: ScenarioRequest): Promise<ScenarioJobResult> {
  const [highs, data] = await Promise.all([getHighs(), loadInputs(req.base, req.region)]);
  const { plan: before, reused } = originalPlan(highs, data, req.costWeight, req.allowed);
  const scenario = applyScenario(data, req.levers);
  const started = performance.now();
  const after = runPlan(highs, scenario.inputs, { costWeight: req.costWeight, allowed: req.allowed });
  const replanMs = performance.now() - started;
  const h = scenario.hourly;
  return {
    region: data.region, year: data.year, hourWeight: data.hourWeight, weeks: data.weeks,
    costWeight: req.costWeight, allowed: req.allowed, levers: scenario.levers,
    before, after,
    series: {
      baseMW: h.baseMW, demandMW: h.demandMW, efficiencyMW: h.efficiencyMW, shiftMW: h.shiftMW, evMW: h.evMW,
      rooftopOutputMW: h.rooftopOutputMW, rooftopUsedMW: h.rooftopUsedMW, rooftopLostMW: h.rooftopLostMW,
      solarCF: data.solarCF, windCF: data.windCF,
    },
    modelled: scenario.modelled, annual: scenario.annual,
    replanMs, beforeReused: reused,
  };
}

self.onmessage = async (event: MessageEvent<SolveRequest | ScenarioRequest>) => {
  if (event.data.kind === "scenario") {
    const req = event.data;
    try {
      (self as unknown as Worker).postMessage({ id: req.id, ok: true, result: await runScenarioJob(req) });
    } catch (error) {
      (self as unknown as Worker).postMessage({ id: req.id, ok: false, error: error instanceof Error ? error.message : String(error) });
    }
    return;
  }
  const { id, kind, base, region, costWeight, allowed } = event.data;
  try {
    const [highs, data] = await Promise.all([getHighs(), loadInputs(base, region)]);
    const result =
      kind === "plan" ? runPlan(highs, data, { costWeight, allowed })
      : kind === "frontier" ? runFrontier(highs, data, allowed)
      : runBatterySensitivity(highs, data, { costWeight, allowed });
    (self as unknown as Worker).postMessage({ id, ok: true, result });
  } catch (error) {
    (self as unknown as Worker).postMessage({ id, ok: false, error: error instanceof Error ? error.message : String(error) });
  }
};
