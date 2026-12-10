// One plan told in full on the home page: data/site/story.json, built by scripts/build-story-data.ts.
import { useEffect, useState } from "react";
import type { Capacity } from "@shared/model/types";
import type { PlanMetrics, PlanResult } from "@shared/model/planner";
import { KAPPA, effectiveCostWeight } from "@shared/model/lp";
import type { FrontierResult } from "@/lib/solver";

export interface StoryRow {
  t: string; demand: number; solar: number; wind: number; hydro: number; grid: number;
  charge: number; discharge: number; soc: number; backup: number; curtailed: number;
}

export interface FrontierPoint { w: number; cost: number; co2: number; re: number; carbonPrice: number | null; solar: number; wind: number; battery: number }

export interface StoryData {
  region: { name: string; state: string; gridImportLimitMW: number; peakDemandMW: number; existing: { solarMW: number; windMW: number; hydroMW: number } };
  costWeight: number;
  week: { id: string; label: string; startISO: string; rows: StoryRow[] };
  capacity: Capacity;
  baselineCapacity: Capacity;
  metrics: { optimized: PlanMetrics; baseline: PlanMetrics };
  frontier: FrontierPoint[];
  checks: {
    hours: number; worstBalanceMW: number; minSocMWh: number; maxSocShare: number; maxImportMW: number;
    importLimitMW: number; backupHours: number; objectiveLp: number; objectiveBaseline: number;
  };
  solver: { variables: number; constraints: number; solveMs: number; impliedCarbonPriceRsPerTonne: number };
}

let cache: Promise<StoryData> | null = null;
export function useStoryData(): StoryData | null {
  const [d, setD] = useState<StoryData | null>(null);
  useEffect(() => {
    let live = true;
    cache ??= fetch(`${import.meta.env.BASE_URL}data/site/story.json`).then((r) => r.json());
    cache.then((x) => { if (live) setD(x); }).catch(() => {});
    return () => { live = false; };
  }, []);
  return d;
}

/** The plan's objective, rebuilt from its own metrics (the same terms the linear program minimises). */
function objectiveOf(m: PlanMetrics, costWeight: number) {
  const wc = effectiveCostWeight(costWeight);
  return wc * m.totalCostCrorePerYear + (1 - wc) * KAPPA * (m.emissionsTonnesPerYear / 1000);
}

/** Builds the home page's story for any region from a plan and its trade-off curve solved in the browser. */
export function storyFromPlan(plan: PlanResult, frontier: FrontierResult, costWeight: number, weekIndex = 1): StoryData {
  const rows = plan.dispatch.optimized.filter((r) => r.week === weekIndex).map((r) => ({
    t: r.timestamp, demand: r.demand, solar: r.solar, wind: r.wind, hydro: r.hydro, grid: r.grid,
    charge: r.batteryCharge, discharge: r.batteryDischarge, soc: r.soc, backup: r.backup, curtailed: r.curtailed,
  }));
  let gap = 0, minSoc = Infinity, maxSoc = -Infinity, peak = 0, backupHours = 0;
  for (const r of plan.dispatch.optimized) {
    const supply = r.solar + r.wind + r.hydro + r.grid + r.batteryDischarge + r.backup;
    gap = Math.max(gap, Math.abs(supply - r.batteryCharge - r.demand));
    minSoc = Math.min(minSoc, r.soc);
    maxSoc = Math.max(maxSoc, r.soc);
    peak = Math.max(peak, r.grid);
    if (r.backup > 1e-6) backupHours++;
  }
  const cap = plan.plan.optimized;
  return {
    region: { name: plan.region.name, state: plan.region.state, gridImportLimitMW: plan.region.gridImportLimitMW, peakDemandMW: plan.region.peakDemandMW, existing: plan.region.existing },
    costWeight,
    week: { id: plan.weeks[weekIndex].id, label: plan.weeks[weekIndex].label, startISO: rows[0]?.t.slice(0, 10) ?? "", rows },
    capacity: cap,
    baselineCapacity: plan.plan.baseline,
    metrics: plan.metrics,
    frontier: frontier.points.map((p) => ({
      w: p.costWeight, cost: Math.round(p.costPerMWh), co2: Math.round(p.emissionsTonnesPerYear), re: Math.round(p.renewableSharePct * 10) / 10,
      carbonPrice: Number.isFinite(p.impliedCarbonPriceRsPerTonne) ? Math.round(p.impliedCarbonPriceRsPerTonne) : null,
      solar: Math.round(p.capacity.newSolarMW), wind: Math.round(p.capacity.newWindMW), battery: Math.round(p.capacity.batteryMWh),
    })),
    checks: {
      hours: plan.dispatch.optimized.length,
      worstBalanceMW: gap,
      minSocMWh: Math.max(0, minSoc),
      maxSocShare: cap.batteryMWh > 0 ? maxSoc / cap.batteryMWh : 0,
      maxImportMW: peak,
      importLimitMW: plan.region.gridImportLimitMW,
      backupHours,
      objectiveLp: objectiveOf(plan.metrics.optimized, costWeight),
      objectiveBaseline: objectiveOf(plan.metrics.baseline, costWeight),
    },
    solver: { variables: plan.solver.variables, constraints: plan.solver.constraints, solveMs: plan.solver.solveMs, impliedCarbonPriceRsPerTonne: plan.solver.impliedCarbonPriceRsPerTonne },
  };
}
