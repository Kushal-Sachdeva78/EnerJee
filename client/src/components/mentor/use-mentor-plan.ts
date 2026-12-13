// The plan EnerJeePT talks about. It is never empty: the page opens on the plan saved by the planner
// (re-solved here so the side panels can draw its hours), or, with nothing saved, on the default plan
// solved in the browser. Changing the region, the cost weight or what may be built re-solves it and
// saves it again in the planner's format.
import { startTransition, useEffect, useMemo, useRef, useState } from "react";
import { REGIONS } from "@shared/model/regions";
import type { Allowed } from "@shared/model/types";
import type { PlanResult } from "@shared/model/planner";
import { buildMentorContext, weightFromCarbonPrice, type MentorContext, type MentorInputs } from "@shared/mentor";
import { solvePlan } from "@/lib/solver";
import { lastPlan, rememberPlan } from "@/lib/plan-store";
import { loadSiteData } from "@/lib/site-data";

const ALL: Allowed = { solar: true, wind: true, storage: true };
const base = import.meta.env.BASE_URL;

/** The plan the page opens on when nothing is saved (the brief's default: Kutch at weight 0.5). */
const DEFAULT_REGION = REGIONS.find((r) => r.name === "Kutch")?.name ?? REGIONS[0].name;
const DEFAULT_WEIGHT = 0.5;

export interface PlanRequest { region: string; weight: number; allowed: Allowed }
export interface SolvedPlan extends PlanRequest { plan: PlanResult }

const round2 = (v: number) => Math.round(v * 100) / 100;
const allowedKey = (a: Allowed) => `${a.solar ? "s" : ""}${a.wind ? "w" : ""}${a.storage ? "b" : ""}`;

function readStart(): PlanRequest & { stored?: MentorContext; fromUrl: boolean } {
  const p = new URLSearchParams(window.location.search);
  const stored = lastPlan();
  const urlRegion = REGIONS.find((r) => r.name.toLowerCase() === (p.get("region") ?? "").toLowerCase())?.name;
  const w = Number(p.get("w"));
  const build = p.get("build");
  if (urlRegion) {
    const allowed = build ? { solar: build.includes("s"), wind: build.includes("w"), storage: build.includes("b") } : { ...ALL };
    if (!allowed.solar && !allowed.wind && !allowed.storage) allowed.solar = true;
    return { region: urlRegion, weight: p.has("w") && Number.isFinite(w) ? round2(Math.min(1, Math.max(0, w))) : DEFAULT_WEIGHT, allowed, fromUrl: true };
  }
  const storedRegion = REGIONS.find((r) => r.name === stored?.region)?.name;
  if (stored && storedRegion) {
    // Plans saved since the planner started storing its settings carry them; older ones are inferred.
    const weight = typeof stored.costWeight === "number" ? round2(stored.costWeight)
      : typeof stored.carbonPriceRsPerTonne === "number" ? round2(weightFromCarbonPrice(stored.carbonPriceRsPerTonne)) : DEFAULT_WEIGHT;
    const allowed = stored.allowed && (stored.allowed.solar || stored.allowed.wind || stored.allowed.storage) ? { ...stored.allowed } : { ...ALL };
    return { region: storedRegion, weight, allowed, stored, fromUrl: false };
  }
  return { region: DEFAULT_REGION, weight: DEFAULT_WEIGHT, allowed: { ...ALL }, fromUrl: false };
}

const close = (a: number | undefined, b: number | undefined) =>
  typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= Math.max(1, 0.005 * Math.max(Math.abs(a), Math.abs(b)));

/** Whether a solved plan is the one the planner saved (same build and cost). */
function sameAsStored(plan: PlanResult, stored: MentorContext) {
  const c = plan.plan.optimized;
  return close(c.newSolarMW, stored.newSolarMW) && close(c.newWindMW, stored.newWindMW)
    && close(c.batteryMWh, stored.batteryMWh) && close(plan.metrics.optimized.costPerMWh, stored.optimizedCost);
}

/** The planner saves no "may build" switches; a technology it saved at zero may have been switched off. */
function allowedFromStored(plan: PlanResult, stored: MentorContext): Allowed | undefined {
  const c = plan.plan.optimized;
  const off = (savedValue: number | undefined, solved: number) => typeof savedValue === "number" && savedValue < 0.5 && solved >= 0.5;
  const next = { solar: !off(stored.newSolarMW, c.newSolarMW), wind: !off(stored.newWindMW, c.newWindMW), storage: !off(stored.batteryMWh, c.batteryMWh) };
  if (next.solar && next.wind && next.storage) return undefined;
  if (!next.solar && !next.wind && !next.storage) return undefined;
  return next;
}

const inputsCache = new Map<string, Promise<MentorInputs>>();
function loadInputs(region: string): Promise<MentorInputs> {
  const key = region.toLowerCase();
  let p = inputsCache.get(key);
  if (!p) {
    p = fetch(`${base}data/inputs/${key}.json`).then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json() as Promise<MentorInputs>;
    });
    inputsCache.set(key, p);
    p.catch(() => inputsCache.delete(key));
  }
  return p;
}

/** Headline figures from the site's precomputed default plan, for a browser where the solver cannot run. */
async function siteContext(region: string): Promise<MentorContext | undefined> {
  const site = await loadSiteData();
  const r = site.regions.find((x) => x.name === region);
  if (!r) return undefined;
  const o = r.plan.optimized, b = r.plan.baseline;
  return {
    region: r.name, state: r.state, year: site.year, costWeight: r.plan.costWeight,
    optimizedCost: o.metrics.costPerMWh, baselineCost: b.metrics.costPerMWh,
    optimizedEmissions: o.metrics.emissionsTonnesPerYear, baselineEmissions: b.metrics.emissionsTonnesPerYear,
    renewableShare: o.metrics.renewableSharePct, baselineRenewableShare: b.metrics.renewableSharePct,
    reliability: o.metrics.reliabilityPct, baselineReliability: b.metrics.reliabilityPct,
    newSolarMW: o.capacity.newSolarMW, newWindMW: o.capacity.newWindMW, batteryMWh: o.capacity.batteryMWh, batteryMW: o.capacity.batteryMW,
    baselineSolarMW: b.capacity.newSolarMW, baselineWindMW: b.capacity.newWindMW,
    curtailment: o.metrics.curtailmentPct, baselineCurtailment: b.metrics.curtailmentPct,
    gridImportGWh: o.metrics.gridImportGWh, baselineGridImportGWh: b.metrics.gridImportGWh, peakGridImportMW: o.metrics.peakGridImportMW,
    gridImportLimitMW: r.gridImportLimitMW, peakDemandMW: r.peakDemandMW, existing: r.existing, maxNew: r.maxNew,
    batteryCyclesPerYear: o.metrics.batteryCyclesPerYear,
  };
}

export interface MentorPlan {
  request: PlanRequest;
  /** The plan on screen, with the request it was solved for. */
  solved: SolvedPlan | null;
  /** The figures EnerJeePT answers from: the solved plan's, or saved figures until it arrives. */
  ctx: MentorContext | undefined;
  solving: boolean;
  /** The solver could not run here; answers use saved or precomputed figures. */
  offline: boolean;
  setRegion: (region: string) => void;
  setWeight: (weight: number) => void;
  setAllowed: (allowed: Allowed) => void;
}

export function useMentorPlan(): MentorPlan {
  const start = useMemo(readStart, []);
  const [request, setRequest] = useState<PlanRequest>({ region: start.region, weight: start.weight, allowed: start.allowed });
  const [solved, setSolved] = useState<SolvedPlan | null>(null);
  const [inputs, setInputs] = useState<{ region: string; data: MentorInputs } | null>(null);
  const [solving, setSolving] = useState(true);
  const [offline, setOffline] = useState(false);
  const [fallback, setFallback] = useState<MentorContext | undefined>(start.stored?.region === start.region ? start.stored : undefined);
  const firstSolve = useRef(true);
  const key = `${request.region}|${request.weight}|${allowedKey(request.allowed)}`;

  // The site ships every region's default plan (cost weight 0.5, everything allowed) already solved. When the
  // page opens on that plan with nothing saved, its figures show at once and the solver fills in the hours.
  useEffect(() => {
    if (fallback) return;
    const all = start.allowed.solar && start.allowed.wind && start.allowed.storage;
    if (!all || start.weight !== DEFAULT_WEIGHT) return;
    let alive = true;
    siteContext(start.region).then((c) => { if (alive && c) setFallback((f) => f ?? c); }).catch(() => {});
    return () => { alive = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the address bar in step, so a link reopens the same plan.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    p.set("region", request.region);
    p.set("w", request.weight.toFixed(2));
    p.set("build", allowedKey(request.allowed));
    window.history.replaceState(null, "", `${window.location.pathname}?${p.toString()}`);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  // The region's inputs: capacity factors and the hours with sun, for the answers.
  useEffect(() => {
    let alive = true;
    loadInputs(request.region).then((data) => { if (alive) startTransition(() => setInputs({ region: request.region, data })); }).catch(() => {});
    return () => { alive = false; };
  }, [request.region]);

  // Solve on every change; only the newest request lands (solvePlan resolves null when superseded).
  useEffect(() => {
    let alive = true;
    const req = request;
    setSolving(true);
    const run = async () => {
      let plan = await solvePlan({ region: req.region, costWeight: req.weight, allowed: req.allowed });
      if (!alive || !plan) return;
      let allowed = req.allowed;
      if (firstSolve.current) {
        firstSolve.current = false;
        const stored = start.stored;
        if (stored && !start.fromUrl && !sameAsStored(plan, stored)) {
          const guess = allowedFromStored(plan, stored);
          if (guess) {
            const second = await solvePlan({ region: req.region, costWeight: req.weight, allowed: guess });
            if (!alive) return;
            if (second && sameAsStored(second, stored)) {
              plan = second;
              allowed = guess;
              setRequest((r) => ({ ...r, allowed: guess }));
            }
          }
        }
      }
      // A new plan re-renders every panel and chart: as a transition React splits that work into short
      // slices, so the page keeps answering input while it renders.
      startTransition(() => {
        setSolved({ region: req.region, weight: req.weight, allowed, plan });
        setOffline(false);
        setSolving(false);
      });
      rememberPlan(plan, { costWeight: req.weight, allowed });
    };
    run().catch(async () => {
      if (!alive) return;
      // No solver here (or it failed): answer from saved or precomputed figures instead of showing an error.
      const saved = lastPlan();
      const ctx = saved?.region === req.region ? saved : await siteContext(req.region).catch(() => undefined);
      if (!alive) return;
      setFallback(ctx ?? saved);
      setOffline(true);
      setSolving(false);
    });
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const ctx = useMemo(() => {
    if (!solved) return fallback?.region === request.region ? fallback : undefined;
    const data = inputs?.region === solved.region ? inputs.data : undefined;
    return buildMentorContext(solved.plan, { costWeight: solved.weight, allowed: solved.allowed, inputs: data });
  }, [solved, inputs, fallback, request.region]);

  return {
    request,
    solved: offline ? null : solved,
    ctx: offline ? fallback : ctx,
    solving,
    offline,
    setRegion: (region) => setRequest((r) => (r.region === region ? r : { ...r, region })),
    setWeight: (weight) => setRequest((r) => ({ ...r, weight: round2(Math.min(1, Math.max(0, weight))) })),
    setAllowed: (allowed) => {
      if (!allowed.solar && !allowed.wind && !allowed.storage) return; // keep at least one
      setRequest((r) => ({ ...r, allowed }));
    },
  };
}
