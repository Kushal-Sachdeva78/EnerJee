// Talks to the solver workers. Plans run on their own worker so dragging the slider stays live;
// the trade-off curve and the sensitivity (several solves each) run on a second one.
import type { Allowed } from "@shared/model/types";
import type { PlanResult, runFrontier, runBatterySensitivity } from "@shared/model/planner";
import type { SolveKind, SolveRequest } from "./solver.worker";
import type { ScenarioRequest, ScenarioJobResult } from "./solver.worker";
import type { ScenarioLevers } from "@shared/model/scenario";

export type FrontierResult = ReturnType<typeof runFrontier>;
export type SensitivityResult = ReturnType<typeof runBatterySensitivity>;
type ResultOf<K extends SolveKind> = K extends "plan" ? PlanResult : K extends "frontier" ? FrontierResult : SensitivityResult;

export interface SolveParams { region: string; costWeight: number; allowed: Allowed }

class SolverChannel {
  private worker: Worker | null = null;
  private seq = 0;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

  private get w(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL("./solver.worker.ts", import.meta.url), { type: "module" });
      this.worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
        const p = this.pending.get(e.data.id);
        if (!p) return;
        this.pending.delete(e.data.id);
        if (e.data.ok) p.resolve(e.data.result);
        else p.reject(new Error(e.data.error ?? "The solver failed"));
      };
      this.worker.onerror = (e) => {
        for (const p of this.pending.values()) p.reject(new Error(e.message || "The solver stopped"));
        this.pending.clear();
      };
    }
    return this.worker;
  }

  send<K extends SolveKind>(kind: K, params: SolveParams): Promise<ResultOf<K>> {
    const id = ++this.seq;
    const message: SolveRequest = { id, kind, base: import.meta.env.BASE_URL, ...params };
    return new Promise<ResultOf<K>>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.w.postMessage(message);
    });
  }

  /** Smart City: re-plan a region whose demand the levers have changed (see solveScenario). */
  sendScenario(params: ScenarioParams): Promise<ScenarioResult> {
    const id = ++this.seq;
    const message: ScenarioRequest = { id, kind: "scenario", base: import.meta.env.BASE_URL, ...params };
    return new Promise<ScenarioResult>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.w.postMessage(message);
    });
  }
}

const planChannel = new SolverChannel();
const analysisChannel = new SolverChannel();

// While the slider moves, only the newest request matters: hold at most one queued behind the
// one in flight, and drop the ones in between.
let inFlight: Promise<PlanResult> | null = null;
let queued: { params: SolveParams; resolve: (v: PlanResult | null) => void } | null = null;

export function solvePlan(params: SolveParams): Promise<PlanResult | null> {
  if (inFlight) {
    queued?.resolve(null); // superseded
    return new Promise((resolve) => { queued = { params, resolve }; });
  }
  const run = (p: SolveParams): Promise<PlanResult> => {
    inFlight = planChannel.send("plan", p);
    return inFlight.finally(() => {
      inFlight = null;
      if (queued) {
        const next = queued;
        queued = null;
        run(next.params).then(next.resolve, () => next.resolve(null));
      }
    });
  };
  return run(params);
}

export const solveFrontier = (params: SolveParams) => analysisChannel.send("frontier", params);
export const solveSensitivity = (params: SolveParams) => analysisChannel.send("sensitivity", params);

// ---- Smart City ------------------------------------------------------------------------------------
// The city as it is and the city with the levers' changes, planned by the same linear program. Runs on
// the plan worker (HiGHS is often warm there already) with the same latest-wins rule as solvePlan:
// one in flight, at most one queued, the ones in between resolve null.

export interface ScenarioParams extends SolveParams { levers: ScenarioLevers }
export type ScenarioResult = ScenarioJobResult;

let scenarioInFlight: Promise<ScenarioResult> | null = null;
let scenarioQueued: { params: ScenarioParams; resolve: (v: ScenarioResult | null) => void; reject: (e: Error) => void } | null = null;

export function solveScenario(params: ScenarioParams): Promise<ScenarioResult | null> {
  if (scenarioInFlight) {
    scenarioQueued?.resolve(null); // superseded
    return new Promise((resolve, reject) => { scenarioQueued = { params, resolve, reject }; });
  }
  const run = (p: ScenarioParams): Promise<ScenarioResult> => {
    scenarioInFlight = planChannel.sendScenario(p);
    return scenarioInFlight.finally(() => {
      scenarioInFlight = null;
      if (scenarioQueued) {
        const next = scenarioQueued;
        scenarioQueued = null;
        run(next.params).then(next.resolve, next.reject);
      }
    });
  };
  return run(params);
}
