// Keeps a summary of the latest plan so EnerJeePT can answer from its numbers.
import type { MentorContext } from "@shared/mentor";
import type { PlanResult } from "@shared/model/planner";
import type { Allowed } from "@shared/model/types";

const KEY = "enerjee:last-plan";

/** Saves the plan's figures, with the settings that produced it so EnerJeePT can solve the same plan. */
export function rememberPlan(plan: PlanResult, settings?: { costWeight: number; allowed: Allowed }) {
  const o = plan.metrics.optimized;
  const b = plan.metrics.baseline;
  const context: MentorContext = {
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
    ...(settings ? { costWeight: settings.costWeight, allowed: settings.allowed } : {}),
  };
  try { localStorage.setItem(KEY, JSON.stringify(context)); } catch { /* private mode */ }
}

export function lastPlan(): MentorContext | undefined {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as MentorContext) : undefined;
  } catch {
    return undefined;
  }
}
