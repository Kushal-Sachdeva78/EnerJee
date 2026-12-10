// Writes client/public/data/site/story.json: one plan told in full for the home page. Kutch at the
// default weight in the model year (2025 weather and national demand): its summer week of hourly
// dispatch, the cost-versus-CO2 curve, and the constraint checks measured on all modelled hours.
// Every number is computed here from the model.
// Run with: npx tsx scripts/build-story-data.ts
import fs from "node:fs";
import path from "node:path";
import { buildPlanningInputs } from "../server/model/profiles";
import { getHighs } from "../server/model/planner";
import { runPlan, runFrontier } from "../shared/model/planner";
import { solvePlan, evaluateObjective } from "../shared/model/lp";
import { ruleOfThumbPlan } from "../shared/model/baseline";

const REGION = "Kutch";
const WEIGHT = 0.5;
const WEEK_ID = "summer";
const r1 = (v: number) => Math.round(v * 10) / 10;

async function main() {
  const highs = await getHighs();
  const inputs = buildPlanningInputs(REGION);
  const allowed = { solar: true, wind: true, storage: true };
  const plan = runPlan(highs, inputs, { costWeight: WEIGHT, allowed });
  const lp = solvePlan(highs, inputs, WEIGHT, allowed);

  const weekIndex = inputs.weeks.findIndex((w) => w.id === WEEK_ID);
  if (weekIndex < 0) throw new Error(`No modelled week with id "${WEEK_ID}"`);
  const week = inputs.weeks[weekIndex];
  const rows = plan.dispatch.optimized
    .filter((r) => r.week === weekIndex)
    .map((r) => ({
      t: r.timestamp, demand: r1(r.demand), solar: r1(r.solar), wind: r1(r.wind), hydro: r1(r.hydro), grid: r1(r.grid),
      charge: r1(r.batteryCharge), discharge: r1(r.batteryDischarge), soc: r1(r.soc), backup: r1(r.backup), curtailed: r1(r.curtailed),
    }));

  // Checks over every modelled hour (4 weeks x 168 h)
  const cap = lp.capacity;
  let worstBalance = 0, minSoc = Infinity, maxSoc = -Infinity, maxImport = 0, backupHours = 0;
  for (const h of lp.hours) {
    const supply = h.solar + h.wind + h.hydro + h.grid + h.discharge + h.backup;
    worstBalance = Math.max(worstBalance, Math.abs(supply - h.charge - h.demand));
    minSoc = Math.min(minSoc, h.soc);
    maxSoc = Math.max(maxSoc, h.soc);
    maxImport = Math.max(maxImport, h.grid);
    if (h.backup > 1e-6) backupHours++;
  }
  const lpRenewableMWh = lp.hours.reduce((s, h) => s + h.solar + h.wind, 0) * inputs.hourWeight;
  const base = ruleOfThumbPlan(inputs, allowed, lpRenewableMWh);
  const objLp = evaluateObjective(inputs, WEIGHT, lp.capacity, lp.hours);
  const objBase = evaluateObjective(inputs, WEIGHT, base.capacity, base.hours);

  const frontier = runFrontier(highs, inputs, allowed, [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]);

  const out = {
    region: { name: REGION, state: plan.region.state, gridImportLimitMW: plan.region.gridImportLimitMW, peakDemandMW: plan.region.peakDemandMW, existing: plan.region.existing },
    costWeight: WEIGHT,
    week: { id: week.id, label: week.label, startISO: week.startISO, rows },
    capacity: plan.plan.optimized,
    baselineCapacity: plan.plan.baseline,
    metrics: plan.metrics,
    frontier: frontier.points.map((p) => ({
      w: p.costWeight, cost: Math.round(p.costPerMWh), co2: Math.round(p.emissionsTonnesPerYear), re: r1(p.renewableSharePct),
      carbonPrice: Number.isFinite(p.impliedCarbonPriceRsPerTonne) ? Math.round(p.impliedCarbonPriceRsPerTonne) : null,
      solar: Math.round(p.capacity.newSolarMW), wind: Math.round(p.capacity.newWindMW), battery: Math.round(p.capacity.batteryMWh),
    })),
    checks: {
      hours: lp.hours.length,
      worstBalanceMW: worstBalance,
      minSocMWh: minSoc,
      maxSocShare: cap.batteryMWh > 0 ? maxSoc / cap.batteryMWh : 0,
      maxImportMW: maxImport,
      importLimitMW: plan.region.gridImportLimitMW,
      backupHours,
      objectiveLp: objLp,
      objectiveBaseline: objBase,
    },
    solver: plan.solver,
  };
  const file = path.resolve("client", "public", "data", "site", "story.json");
  fs.writeFileSync(file, JSON.stringify(out));
  console.log(`${(fs.statSync(file).size / 1024).toFixed(0)} KB -> ${path.relative(process.cwd(), file)}`);
  console.log("checks", out.checks);
  console.log("frontier", out.frontier.map((p) => `${p.w}:${p.cost}/${p.co2}`).join(" "));
}

main().catch((e) => { console.error(e); process.exit(1); });
