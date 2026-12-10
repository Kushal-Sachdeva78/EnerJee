import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { REGIONS } from "@shared/model/regions";
import type { ScenarioLevers } from "@shared/model/scenario";
import { solveScenario, type ScenarioResult } from "@/lib/solver";
import { mapRange } from "@/lib/motion";
import { fmt } from "@/lib/energy";
import { cn } from "@/lib/utils";
import { MapBackdrop } from "@/components/map/MapBackdrop";
import type { RegionMapHandle } from "@/components/map/RegionMap";
import { REGION_VIEWS, type CameraView } from "@/components/map/map-style";
import { SimDeck } from "@/components/smart-city/SimDeck";
import { LeverPanel } from "@/components/smart-city/LeverPanel";
import { Outcomes } from "@/components/smart-city/Outcomes";
import { BuildChange } from "@/components/smart-city/BuildChange";
import { CityChecks } from "@/components/smart-city/CityChecks";
import { CitySentence } from "@/components/smart-city/CitySentence";
import { busiestWeek } from "@/components/smart-city/derive";
import {
  carryLevers, cityUrl, defaultRegion, exampleLevers, findRegion, readCityUrl, sameLevers,
} from "@/components/smart-city/levers";

/** Smart City plans with every technology allowed; the planner page is where builds are restricted. */
const ALLOWED = { solar: true, wind: true, storage: true };

function viewFor(name: string): CameraView {
  const v = REGION_VIEWS[name];
  if (v) return v;
  const r = findRegion(name) ?? defaultRegion();
  return { center: [r.lon, r.lat], zoom: 10, pitch: 58, bearing: 0 };
}

/**
 * Brightness of the satellite imagery (its raster-brightness-max) for an hour's solar output per MW:
 * dim at night, with the terrain still readable, and bright in strong sun. One clamped mapping.
 */
const daylight = (solarCF: number) => mapRange(solarCF, [0, 0.7], [0.4, 1]);

export default function SmartCityPage() {
  const initial = useMemo(() => readCityUrl(window.location.search), []);
  const [regionName, setRegionName] = useState(initial.region);
  const [levers, setLevers] = useState<ScenarioLevers>(initial.levers);
  const [weight, setWeight] = useState(initial.weight);
  const [week, setWeek] = useState<number | null>(null);
  const [result, setResult] = useState<ScenarioResult | null>(null);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const firstSolve = useRef(true);
  const mapRef = useRef<RegionMapHandle>(null);
  const sun = useRef<{ cf: number; ms: number } | null>(null);

  const region = findRegion(regionName) ?? defaultRegion();
  const example = useMemo(() => exampleLevers(region), [region]);
  const isExample = sameLevers(levers, example);
  const leversKey = `${levers.rooftopSolarMW}|${levers.evMWhPerDay}|${levers.evTiming}|${levers.demandResponsePct}|${levers.efficiencyPct}`;

  // The address bar follows the city, so a link reopens the same changes.
  useEffect(() => {
    window.history.replaceState(null, "", `${window.location.pathname}${cityUrl(region, levers, weight)}`);
  }, [region, levers, weight]);

  // Plan at once on arrival, then again 300 ms after the last change (slider drags settle first).
  useEffect(() => {
    let alive = true;
    setPending(true);
    const delay = firstSolve.current ? 0 : 300;
    firstSolve.current = false;
    const t = window.setTimeout(() => {
      solveScenario({ region: region.name, costWeight: weight, allowed: ALLOWED, levers })
        .then((r) => {
          if (!alive || !r) return;
          setResult(r);
          setError(null);
          setPending(false);
        })
        .catch((e: Error) => { if (alive) { setError(e.message); setPending(false); } });
    }, delay);
    return () => { alive = false; window.clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [region.name, weight, leversKey, attempt]);

  // Open on the week with the city's busiest hour; after that the reader's choice holds.
  useEffect(() => {
    if (result && week === null) setWeek(busiestWeek(result.before));
  }, [result, week]);
  const weekNow = result ? (week !== null && week < result.weeks.length ? week : busiestWeek(result.before)) : 0;

  const changeRegion = (name: string) => {
    const to = findRegion(name);
    if (!to || to.name === region.name) return;
    setLevers(isExample ? exampleLevers(to) : carryLevers(levers, region, to));
    setRegionName(to.name);
  };

  // The map's daylight: the imagery brightens with each hour's sunshine and darkens at night.
  const applySun = useCallback(() => {
    const s = sun.current;
    const map = mapRef.current?.map();
    if (!s || !map) return;
    try {
      if (!map.getLayer("imagery")) return;
      map.setPaintProperty("imagery", "raster-brightness-max-transition", { duration: s.ms, delay: 0 });
      map.setPaintProperty("imagery", "raster-brightness-max", Number(daylight(s.cf).toFixed(3)));
    } catch { /* the style is still loading; onReady applies the hour */ }
  }, []);
  const onSun = useCallback((cf: number, ms: number) => { sun.current = { cf, ms }; applySun(); }, [applySun]);

  const markers = useMemo(() => REGIONS.map((r) => ({ id: r.name, lon: r.lon, lat: r.lat, title: r.name })), []);

  const status = error
    ? "The solver stopped before finishing."
    : !result
      ? `Loading the solver and ${region.name}'s weather, then planning the city twice.`
      : pending
        ? "Re-planning…"
        : `Re-planned in ${fmt.int(Math.max(1, Math.round(result.replanMs)))} ms by HiGHS`;

  return (
    <main>
      <MapBackdrop
        ref={mapRef}
        view={viewFor(region.name)}
        markers={markers}
        activeId={region.name}
        onMarkerClick={changeRegion}
        onReady={applySun}
        poster={initial.region === defaultRegion().name ? `${import.meta.env.BASE_URL}hero/city-${initial.region.toLowerCase()}.webp` : undefined}
        dimTop={0.06}
        dimScrolled={0.8}
        dimAfterPx={760}
        padding={(w, h) => (w >= 1024
          ? { top: 80, bottom: Math.max(40, h - 270), left: Math.round(w * 0.52), right: 60 }
          : { top: 70, bottom: Math.round(h * 0.6), left: 0, right: 0 })}
      />
      {/* A dark scrim where the headline sits over the terrain */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-[5] h-[560px] bg-[rgba(11,12,14,0.68)] [mask-image:linear-gradient(to_bottom,black_70%,transparent)] lg:h-[300px] lg:bg-transparent lg:bg-[linear-gradient(to_right,rgba(11,12,14,0.72),rgba(11,12,14,0.55)_45%,rgba(11,12,14,0.12)_80%,rgba(11,12,14,0))] lg:[mask-image:linear-gradient(to_bottom,black_72%,transparent)]" />

      <div className="relative z-10 mx-auto max-w-[1440px] px-4 pb-20 pt-24 sm:px-8 lg:px-10">
        <header className="max-w-[60rem]">
          <h1 className="text-[clamp(30px,3.4vw,46px)] font-light leading-[1.05] tracking-[-0.025em] [text-shadow:0_2px_24px_rgba(0,0,0,0.55)]">
            What if {region.name} used power differently?
          </h1>
          <CitySentence levers={levers} isExample={isExample}
            className="mt-3 text-[15px] leading-7 text-text-secondary [text-shadow:0_1px_12px_rgba(0,0,0,0.7)]" />
        </header>

        <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 lg:col-start-1 lg:row-start-1">
            {result ? (
              <SimDeck result={result} stale={pending} week={weekNow} onWeek={setWeek} onSun={onSun} />
            ) : (
              <div className="glass-strong flex min-h-[560px] items-center justify-center p-8 text-center" aria-busy={!error}>
                <div className="max-w-[28rem]">
                  <p className="text-[17px] font-light">{error ? "The plan could not be computed." : `Planning ${region.name}`}</p>
                  <p className="mt-2 text-[13px] leading-5 text-muted-foreground">
                    {error ?? "HiGHS is loading in this browser with the region's hourly weather. It then solves the plan twice: for the city as it is and for the city with the changes, and the week starts playing."}
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="lg:sticky lg:top-20 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:max-h-[calc(100svh-6rem)] lg:self-start lg:overflow-y-auto lg:rounded-[24px] [scrollbar-width:thin]">
            <LeverPanel
              region={region}
              onRegion={changeRegion}
              levers={levers}
              onLevers={setLevers}
              weight={weight}
              onWeight={setWeight}
              isExample={isExample}
              onExample={() => setLevers(example)}
              status={status}
              error={error}
              onRetry={() => { setError(null); setAttempt((n) => n + 1); }}
            />
          </div>

          {result && (
            <div className={cn("min-w-0 space-y-12 pt-8 transition-opacity duration-150 lg:col-start-1 lg:row-start-2", pending && "opacity-70")}>
              <Outcomes result={result} />
              <div className="grid gap-10 border-t border-hairline pt-10 xl:grid-cols-2 xl:gap-12">
                <BuildChange result={result} />
                <CityChecks result={result} />
              </div>
              <nav aria-label="More about this plan" className="flex flex-wrap gap-x-6 gap-y-2 border-t border-hairline pt-6 text-[15px]">
                <Link href={`/planner?region=${encodeURIComponent(region.name)}`} className="text-text-secondary underline decoration-hairline-strong underline-offset-4 hover:text-foreground">
                  Open {region.name} in the planner
                </Link>
                <Link href="/methods" className="text-text-secondary underline decoration-hairline-strong underline-offset-4 hover:text-foreground">
                  How the plan is computed
                </Link>
              </nav>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
