// Server-side entry points: load HiGHS in Node, build a region's inputs from the weather files and
// run the shared model (shared/model). The browser runs the same model in a Web Worker.

import highsLoader from "highs";
import { runPlan as runPlanOn, runFrontier as runFrontierOn, runBatterySensitivity as runSensitivityOn } from "@shared/model/planner";
import type { Allowed, HighsLike } from "@shared/model/types";
import { buildPlanningInputs } from "./profiles";

export { computeMetrics, type PlanMetrics } from "@shared/model/planner";

let highsPromise: Promise<HighsLike> | null = null;
export function getHighs(): Promise<HighsLike> {
  highsPromise ??= highsLoader() as unknown as Promise<HighsLike>;
  return highsPromise;
}

export interface PlanRequest {
  region: string;
  costWeight: number;
  allowed: Allowed;
}

export async function runPlan(req: PlanRequest) {
  return runPlanOn(await getHighs(), buildPlanningInputs(req.region), req);
}

export async function runFrontier(region: string, allowed: Allowed, steps?: number[]) {
  return runFrontierOn(await getHighs(), buildPlanningInputs(region), allowed, steps);
}

export async function runBatterySensitivity(req: PlanRequest) {
  return runSensitivityOn(await getHighs(), buildPlanningInputs(req.region), req);
}
