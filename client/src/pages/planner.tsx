import { lazy, memo, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { Box, Download, FileCode2, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { REGIONS } from "@shared/model/regions";
import { buildLp } from "@shared/model/lp";
import type { Allowed, PlanningInputs } from "@shared/model/types";
import type { PlanResult } from "@shared/model/planner";
import { solvePlan, solveFrontier, solveSensitivity, type FrontierResult, type SensitivityResult } from "@/lib/solver";
import { rememberPlan } from "@/lib/plan-store";
import { useSiteData } from "@/lib/site-data";
import { fmt } from "@/lib/energy";
import { MapBackdrop as MapBackdropView } from "@/components/map/MapBackdrop";
import type { RegionMapHandle } from "@/components/map/RegionMap";
import { REGION_VIEWS, type CameraView } from "@/components/map/map-style";
import { YearStrip as YearStripView } from "@/components/home/YearStrip";
import Controls from "@/components/planner/Controls";
import StatRowView, { StatRowSkeleton } from "@/components/planner/StatRow";
import DispatchFigureView from "@/components/planner/DispatchFigure";
import BuildTableView from "@/components/planner/BuildTable";
import FrontierFigureView from "@/components/planner/FrontierFigure";
import SensitivityTableView from "@/components/planner/SensitivityTable";
import MarginalHeatmapView from "@/components/planner/MarginalHeatmap";
import MetricsTableView from "@/components/planner/MetricsTable";
import PlanChecksView from "@/components/planner/PlanChecks";
import ImportDurationView from "@/components/planner/ImportDuration";
import RegionDataView from "@/components/planner/RegionData";

// The slider re-renders this page on every step; each figure re-renders only when its own data changes.
const MapBackdrop = memo(MapBackdropView);
const YearStrip = memo(YearStripView);
const StatRow = memo(StatRowView);
const DispatchFigure = memo(DispatchFigureView);
const BuildTable = memo(BuildTableView);
const FrontierFigure = memo(FrontierFigureView);
const SensitivityTable = memo(SensitivityTableView);
const MarginalHeatmap = memo(MarginalHeatmapView);
const MetricsTable = memo(MetricsTableView);
const PlanChecks = memo(PlanChecksView);
const ImportDuration = memo(ImportDurationView);
const RegionData = memo(RegionDataView);

// three.js and the 3D layer load only when someone asks to see the plan built.
const BuiltView = lazy(() => import("@/components/planner/BuiltView"));

const base = import.meta.env.BASE_URL;

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function exportCsv(plan: PlanResult) {
  const header = "plan,week,timestamp,demand_mw,solar_mw,wind_mw,hydro_mw,grid_mw,battery_out_mw,battery_in_mw,soc_mwh,backup_mw,curtailed_mw,marginal_value_rs_per_mwh";
  const lines = [header];
  for (const key of ["optimized", "baseline"] as const) {
    for (const r of plan.dispatch[key]) {
      lines.push([key, plan.weeks[r.week].id, r.timestamp, r.demand, r.solar, r.wind, r.hydro, r.grid, r.batteryDischarge,
        r.batteryCharge, r.soc, r.backup, r.curtailed, r.marginalValue].map((v) => (typeof v === "number" ? v.toFixed(3) : v)).join(","));
    }
  }
  download(`enerjee-${plan.region.name.toLowerCase()}-hourly.csv`, lines.join("\n"), "text/csv;charset=utf-8;");
}

/** The exact linear program HiGHS solves, in CPLEX LP format, for any solver to check. */
async function exportLp(region: string, weight: number, allowed: Allowed) {
  const inputs = (await fetch(`${base}data/inputs/${region.toLowerCase()}.json`).then((r) => r.json())) as PlanningInputs;
  const lp = buildLp(inputs, weight, allowed);
  download(`enerjee-${region.toLowerCase()}-w${weight.toFixed(2)}.lp`, lp, "text/plain;charset=utf-8;");
}

/** The plan in the address bar, so a link reopens the same plan. */
function readUrl(): { region: string; weight: number; allowed: Allowed } {
  const p = new URLSearchParams(window.location.search);
  const region = REGIONS.find((r) => r.name.toLowerCase() === (p.get("region") ?? "").toLowerCase())?.name ?? "Kutch";
  const w = Number(p.get("w"));
  const build = p.get("build");
  const allowed = build ? { solar: build.includes("s"), wind: build.includes("w"), storage: build.includes("b") } : { solar: true, wind: true, storage: true };
  if (!allowed.solar && !allowed.wind && !allowed.storage) allowed.solar = true;
  return { region, weight: Number.isFinite(w) && p.has("w") ? Math.min(1, Math.max(0, w)) : 0.5, allowed };
}

/** Keeps the region clear of the panels: right of the controls and below the header on wide screens. */
function mapPadding(w: number, h: number) {
  return w >= 1024
    ? { top: 380, bottom: Math.max(40, h - 600), left: 360, right: 40 }
    : { top: Math.round(h * 0.3), bottom: Math.round(h * 0.2), left: 0, right: 0 };
}

function viewFor(name: string): CameraView {
  const v = REGION_VIEWS[name];
  if (v) return v;
  const r = REGIONS.find((x) => x.name === name)!;
  return { center: [r.lon, r.lat], zoom: 9.8, pitch: 60, bearing: 0 };
}

export default function PlannerPage() {
  const initial = useMemo(readUrl, []);
  const [region, setRegion] = useState(initial.region);
  const [allowed, setAllowed] = useState<Allowed>(initial.allowed);
  const [weight, setWeight] = useState(initial.weight);
  const [plan, setPlan] = useState<PlanResult | null>(null);
  const [solving, setSolving] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [frontier, setFrontier] = useState<FrontierResult | null>(null);
  const [sensitivity, setSensitivity] = useState<SensitivityResult | null>(null);
  const [week, setWeek] = useState(1);
  const [which, setWhich] = useState<"optimized" | "baseline">("optimized");
  const [attempt, setAttempt] = useState(0);
  const [copied, setCopied] = useState(false);
  const [built, setBuilt] = useState(false);
  const backdrop = useRef<RegionMapHandle>(null);
  const site = useSiteData();
  const allowedKey = `${allowed.solar}${allowed.wind}${allowed.storage}`;

  // Keep the address bar in step with the plan on screen.
  useEffect(() => {
    const p = new URLSearchParams();
    p.set("region", region);
    p.set("w", weight.toFixed(2));
    p.set("build", `${allowed.solar ? "s" : ""}${allowed.wind ? "w" : ""}${allowed.storage ? "b" : ""}`);
    window.history.replaceState(null, "", `${window.location.pathname}?${p.toString()}`);
  }, [region, weight, allowed]);

  // The plan re-solves on every change, including while the slider moves.
  useEffect(() => {
    let alive = true;
    setSolving(true);
    solvePlan({ region, costWeight: weight, allowed })
      .then((result) => {
        if (!alive || !result) return;
        setPlan(result);
        setError(null);
        setSolving(false);
        rememberPlan(result, { costWeight: weight, allowed });
      })
      .catch((e: Error) => { if (alive) { setError(e.message); setSolving(false); } });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [region, weight, allowedKey, attempt]);

  // The trade-off curve depends only on the region and what may be built.
  useEffect(() => {
    let alive = true;
    setFrontier(null);
    solveFrontier({ region, costWeight: weight, allowed }).then((f) => alive && setFrontier(f)).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [region, allowedKey, attempt]);

  // The battery-price sensitivity follows the slider, once it settles.
  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      setSensitivity(null);
      solveSensitivity({ region, costWeight: weight, allowed }).then((s) => alive && setSensitivity(s)).catch(() => {});
    }, 400);
    return () => { alive = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [region, weight, allowedKey, attempt]);

  const meta = useMemo(() => REGIONS.find((r) => r.name === region)!, [region]);

  // Leaving the built view, or changing region, flies back to the region's own view.
  useEffect(() => { setBuilt(false); }, [region]);
  const exitBuilt = () => { setBuilt(false); backdrop.current?.flyTo(viewFor(region), 2200); };
  const markers = useMemo(() => REGIONS.map((r) => ({ id: r.name, lon: r.lon, lat: r.lat, title: r.name })), []);
  const noMarkers = useMemo(() => [], []);
  const summary = site?.regions.find((r) => r.name === region);
  const stripLead = useMemo(() => summary && site
    ? <span className="text-[12.5px] text-foreground">{summary.name}, all of {site.year}</span>
    : null, [summary, site]);

  const copyLink = async () => {
    try { await navigator.clipboard.writeText(window.location.href); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* clipboard blocked */ }
  };

  return (
    <main>
      <MapBackdrop
        ref={backdrop}
        dimOverride={built ? 0 : undefined}
        view={viewFor(region)}
        markers={built ? noMarkers : markers}
        activeId={region}
        onMarkerClick={setRegion}
        poster={`${base}hero/map-${initial.region.toLowerCase()}.webp`}
        dimTop={0.12}
        dimScrolled={0.74}
        dimAfterPx={520}
        padding={mapPadding}
      />

      {built && plan && (
        <Suspense fallback={null}>
          <BuiltView plan={plan} map={backdrop.current} onExit={exitBuilt} />
        </Suspense>
      )}

      <div className={`relative z-10 mx-auto max-w-[1440px] px-4 pb-16 pt-24 transition-opacity duration-500 sm:px-8 lg:px-10 ${built ? "pointer-events-none opacity-0" : "opacity-100"}`} aria-hidden={built || undefined}>
        <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
          <aside className="glass p-5 lg:sticky lg:top-20 lg:max-h-[calc(100svh-6rem)] lg:self-start lg:overflow-y-auto [scrollbar-width:thin]">
            <Controls region={region} onRegion={setRegion} allowed={allowed} onAllowed={setAllowed} weight={weight} onWeight={setWeight} year={site?.year} />
            <div className="mt-6 space-y-1.5 border-t border-hairline pt-4">
              <button type="button" onClick={copyLink} className="flex h-9 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] text-text-secondary transition-colors hover:bg-[rgb(255_255_255/0.06)] hover:text-foreground">
                <Link2 className="h-4 w-4" aria-hidden /> {copied ? "Link copied" : "Copy a link to this plan"}
              </button>
              <button type="button" disabled={!plan} onClick={() => plan && exportCsv(plan)} data-testid="button-export-csv"
                className="flex h-9 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] text-text-secondary transition-colors hover:bg-[rgb(255_255_255/0.06)] hover:text-foreground disabled:opacity-50">
                <Download className="h-4 w-4" aria-hidden /> Hourly data, both plans (CSV)
              </button>
              <button type="button" onClick={() => exportLp(region, weight, allowed)}
                className="flex h-9 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] text-text-secondary transition-colors hover:bg-[rgb(255_255_255/0.06)] hover:text-foreground">
                <FileCode2 className="h-4 w-4" aria-hidden /> The linear program itself (.lp)
              </button>
            </div>
          </aside>

          <div className="min-w-0 space-y-5">
            <header className="glass-strong p-5 sm:p-6">
              <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
                <div className="flex flex-wrap items-center gap-4">
                  <h1 className="text-[clamp(30px,3vw,46px)] font-light leading-none tracking-[-0.025em]">{meta.name}, {meta.state}</h1>
                  <button type="button" disabled={!plan} onClick={() => { window.scrollTo({ top: 0 }); setBuilt(true); }}
                    className="inline-flex h-10 items-center gap-2 rounded-full border border-hairline-strong bg-[rgb(255_255_255/0.06)] px-4 text-[13.5px] text-foreground backdrop-blur transition-colors hover:bg-[rgb(255_255_255/0.12)] disabled:opacity-50">
                    <Box className="h-4 w-4" aria-hidden /> See it built on the map
                  </button>
                </div>
                <p className="text-[13px] text-muted-foreground tabular" role="status" aria-live="polite">
                  {error
                    ? "The solver stopped before finishing."
                    : plan && !solving
                      ? `Solved in ${Math.max(1, Math.round(plan.solver.solveMs))} ms by HiGHS: ${fmt.int(plan.solver.variables)} variables, ${fmt.int(plan.solver.constraints)} constraints`
                      : plan ? "Solving again…" : "Loading the solver and this region's weather…"}
                </p>
              </div>
              <p className="mt-2 max-w-[48rem] text-[14px] leading-6 text-text-secondary">
                {meta.note} Peak demand {fmt.mw(meta.peakDemandMW)}; imports up to {fmt.mw(meta.gridImportLimitMW)}. Compared throughout with a rule-of-thumb plan for the same demand.
              </p>
              {error && (
                <div className="mt-3 flex items-center gap-3 text-[15px]">
                  <span className="text-destructive">{error}</span>
                  <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
                </div>
              )}
              <div className="mt-6">{plan ? <StatRow optimized={plan.metrics.optimized} baseline={plan.metrics.baseline} /> : <StatRowSkeleton />}</div>
            </header>

            {/* A window onto the region's terrain, with the weather point marked */}
            <div className="hidden h-[18vh] min-h-[120px] lg:block" aria-hidden />

            {/* Shown with the plan, so nothing already on screen moves when either arrives */}
            {plan && summary && site && (
              <div className="glass px-5 pb-2.5 pt-3">
                <YearStrip region={summary} year={site.year} lead={stripLead} />
              </div>
            )}

            {plan ? (
              <>
                <div className="glass-strong grid gap-8 p-5 sm:p-6 xl:grid-cols-[minmax(0,2fr)_minmax(260px,1fr)]">
                  <DispatchFigure plan={plan} week={week} onWeek={setWeek} which={which} onWhich={setWhich} solving={solving} />
                  <BuildTable plan={plan} />
                </div>
                <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
                  <div className="glass-strong p-5 sm:p-6"><PlanChecks plan={plan} /></div>
                  <div className="glass-strong p-5 sm:p-6"><ImportDuration plan={plan} /></div>
                </div>
                <div className="grid gap-5 xl:grid-cols-2">
                  <div className="glass-strong p-5 sm:p-6">
                    <FrontierFigure frontier={frontier} current={plan.metrics.optimized} baseline={plan.metrics.baseline}
                      carbonPrice={plan.solver.impliedCarbonPriceRsPerTonne} />
                  </div>
                  <div className="glass-strong p-5 sm:p-6"><SensitivityTable data={sensitivity} /></div>
                </div>
                {summary && site && <div className="glass-strong p-5 sm:p-6"><RegionData region={summary} year={site.year} /></div>}
                <div className="glass-strong p-5 sm:p-6"><MarginalHeatmap plan={plan} /></div>
                <div className="glass-strong p-5 sm:p-6"><MetricsTable optimized={plan.metrics.optimized} baseline={plan.metrics.baseline} /></div>
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-1 text-[15px]">
                  <Link href="/methods" className="text-text-secondary underline decoration-hairline-strong underline-offset-4 hover:text-foreground">How the plan is computed</Link>
                  <Link href="/enerjeept" className="text-text-secondary underline decoration-hairline-strong underline-offset-4 hover:text-foreground">Ask EnerJeePT about this plan</Link>
                  <Link href="/smart-city" className="text-text-secondary underline decoration-hairline-strong underline-offset-4 hover:text-foreground">Change how a city uses power</Link>
                </div>
              </>
            ) : !error ? (
              <div className="glass-strong h-[110svh] min-h-[420px]" aria-hidden />
            ) : null}
          </div>
        </div>
      </div>
    </main>
  );
}
