import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { MapBackdrop } from "@/components/map/MapBackdrop";
import type { RegionMapHandle, MapMarker } from "@/components/map/RegionMap";
import { REGION_VIEWS, INDIA_VIEW, prefetchView, type CameraView } from "@/components/map/map-style";
import { RegionCard } from "@/components/home/RegionCard";
import { useStoryData, storyFromPlan, type StoryData } from "@/components/home/story";
import { solvePlan, solveFrontier } from "@/lib/solver";
import { useSiteData, type RegionSummary } from "@/lib/site-data";
import { SOURCES } from "@/lib/energy";
import { prefersReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

// Below the fold: loaded after the hero, so the first paint carries only the map and the headline.
const PlanAnatomy = lazy(() => import("@/components/home/PlanAnatomy").then((m) => ({ default: m.PlanAnatomy })));
const TradeOff = lazy(() => import("@/components/home/TradeOff").then((m) => ({ default: m.TradeOff })));
const ChecksSection = lazy(() => import("@/components/home/ChecksSection").then((m) => ({ default: m.ChecksSection })));
const Explore = lazy(() => import("@/components/home/Explore").then((m) => ({ default: m.Explore })));

const base = import.meta.env.BASE_URL;
const WIND = SOURCES.find((s) => s.key === "wind")!.color;
const SOLAR = SOURCES.find((s) => s.key === "solar")!.color;

/**
 * The tour: the whole country first, then a run of places chosen to show how different they are
 * (coast, desert, high mountains, a metro, the ghats, the north-east, the south). Places missing
 * from the data are skipped.
 */
const TOUR_PREFERENCE = ["Kutch", "Jodhpur", "Leh", "Mumbai", "Uttarkashi", "Satara", "Guwahati", "Muppandal", "Tirunelveli", "Chennai", "Bengaluru"];
const TOUR_LENGTH = 7;
/** Screen heights of scroll per stop. */
const STOP_SVH = 85;

/** After the tour the camera settles over Kutch, the region whose plan the page then explains. */
const STORY_VIEW: CameraView = { center: [69.35, 23.1], zoom: 8.6, pitch: 52, bearing: -8 };

type Mode = "tour" | "story" | "explore";

const ALL_BUILD = { solar: true, wind: true, storage: true };

function viewOf(r: RegionSummary): CameraView {
  return REGION_VIEWS[r.name] ?? { center: [r.lon, r.lat], zoom: 9.8, pitch: 56, bearing: 0 };
}

export default function HomePage() {
  const data = useSiteData();
  const story = useStoryData();
  const mapRef = useRef<RegionMapHandle>(null);
  const tourRef = useRef<HTMLElement>(null);
  const exploreRef = useRef<HTMLDivElement>(null);
  const [stop, setStop] = useState(0);
  const [mode, setMode] = useState<Mode>("tour");
  const [mapReady, setMapReady] = useState(false);
  // The story follows one region: Kutch from prepared data at first, any other solved on request.
  const [storyRegion, setStoryRegion] = useState("Kutch");
  const [solvedStory, setSolvedStory] = useState<StoryData | null>(null);
  const [solvingStory, setSolvingStory] = useState(false);
  const activeStory = solvedStory && solvedStory.region.name === storyRegion ? solvedStory : story && story.region.name === storyRegion ? story : null;
  const storyRegionRef = useRef(storyRegion);
  storyRegionRef.current = storyRegion;
  const storyViewRef = useRef<(name: string) => CameraView>(() => STORY_VIEW);
  const storyView = useCallback((name: string): CameraView => {
    if (name === "Kutch") return STORY_VIEW;
    const r = data?.regions.find((x) => x.name === name);
    const v = r ? viewOf(r) : STORY_VIEW;
    return { ...v, zoom: v.zoom - 0.9, pitch: 52 };
  }, [data]);

  const chooseStory = useCallback(async (name: string) => {
    setStoryRegion(name);
    if (story && story.region.name === name) return;
    setSolvingStory(true);
    try {
      const [plan, frontier] = await Promise.all([
        solvePlan({ region: name, costWeight: 0.5, allowed: ALL_BUILD }),
        solveFrontier({ region: name, costWeight: 0.5, allowed: ALL_BUILD }),
      ]);
      if (plan && frontier && storyRegionRef.current === name) setSolvedStory(storyFromPlan(plan, frontier, 0.5));
    } finally {
      setSolvingStory(false);
    }
  }, [story]);

  storyViewRef.current = storyView;
  useEffect(() => {
    if (mode === "story") mapRef.current?.flyTo(storyView(storyRegion), 2200);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storyRegion]);

  const tour = useMemo(() => {
    if (!data) return [] as RegionSummary[];
    const byName = new Map(data.regions.map((r) => [r.name, r]));
    const picked = TOUR_PREFERENCE.map((n) => byName.get(n)).filter(Boolean) as RegionSummary[];
    for (const r of data.regions) if (picked.length < TOUR_LENGTH && !picked.includes(r)) picked.push(r);
    return picked.slice(0, TOUR_LENGTH);
  }, [data]);
  const stops = tour.length + 1; // the India overview, then each place

  const markers: MapMarker[] = useMemo(
    () => (data?.regions ?? []).map((r) => ({
      id: r.name, lon: r.lon, lat: r.lat, title: r.name,
      badges: [
        { text: `wind ${Math.round(100 * r.annualCF.wind)}%`, color: WIND },
        { text: `sun ${Math.round(100 * r.annualCF.solar)}%`, color: SOLAR },
      ],
    })),
    [data],
  );

  // Scroll picks the stop; the camera then flies there on its own clock, which gives the map time
  // to fetch tiles, and the next stop's tiles are fetched ahead of time. The work runs once per
  // scroll frame, not on every animation frame, and the map is left still between flights so it
  // does not redraw while the page scrolls.
  useEffect(() => {
    if (!mapReady || !tour.length) return;
    let currentStop = -1;
    let currentMode: Mode = "tour";
    let prefetch: AbortController | null = null;
    let queued = false;
    const view = (i: number) => (i === 0 ? INDIA_VIEW : viewOf(tour[i - 1]));
    const update = () => {
      queued = false;
      const el = tourRef.current;
      const handle = mapRef.current;
      if (!el || !handle?.map()) return;
      const vh = window.innerHeight;
      const rect = el.getBoundingClientRect();
      const exploreTop = exploreRef.current?.getBoundingClientRect().top ?? Infinity;
      const nextMode: Mode = rect.bottom > vh * 0.55 ? "tour" : exploreTop < vh * 0.5 ? "explore" : "story";
      if (nextMode !== currentMode) {
        currentMode = nextMode;
        setMode(nextMode);
        if (nextMode === "story") handle.flyTo(storyViewRef.current(storyRegionRef.current), 2200);
        if (nextMode === "explore") handle.flyTo(INDIA_VIEW, 2600);
        if (nextMode === "tour") currentStop = -1;
      }
      if (currentMode === "tour") {
        const p = Math.max(0, Math.min(1, -rect.top / Math.max(1, rect.height - vh)));
        const i = Math.min(stops - 1, Math.round(p * (stops - 1)));
        if (i !== currentStop) {
          currentStop = i;
          setStop(i);
          handle.flyTo(view(i), i === 0 ? 2400 : 2600);
          prefetch?.abort();
          prefetch = new AbortController();
          if (i + 1 < stops) prefetchView(view(i + 1), prefetch.signal);
        }
      }
    };
    const onScroll = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => { window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); prefetch?.abort(); };
  }, [mapReady, tour, stops]);

  const goTo = useCallback((i: number) => {
    const el = tourRef.current;
    if (!el) return;
    const span = el.offsetHeight - window.innerHeight;
    window.scrollTo({ top: el.offsetTop + (span * i) / Math.max(1, stops - 1), behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [stops]);

  const region = stop > 0 ? tour[stop - 1] : undefined;
  const year = data?.year;

  return (
    <main>
      <MapBackdrop
        ref={mapRef}
        view={INDIA_VIEW}
        markers={markers}
        activeId={mode === "tour" ? region?.name : mode === "story" ? storyRegion : undefined}
        orbit={false}
        poster={`${base}hero/map-india.webp`}
        dimTop={0}
        dimScrolled={0.62}
        dimRange={() => {
          const el = tourRef.current;
          const end = el ? el.offsetTop + el.offsetHeight : 4000;
          return [end - window.innerHeight * 1.1, end - window.innerHeight * 0.3];
        }}
        padding={(w, h) => (w >= 1024
          ? { top: 80, bottom: 110, left: Math.round(w * 0.48), right: 220 }
          : { top: Math.round(h * 0.4), bottom: 120, left: 0, right: 0 })}
        onReady={() => setMapReady(true)}
        onMarkerClick={(name) => {
          const i = tour.findIndex((r) => r.name === name);
          if (i >= 0) goTo(i + 1);
          else window.location.assign(`${base}planner?region=${encodeURIComponent(name)}`);
        }}
      />

      {/* With a mouse, clicks pass through to the map so its markers answer; the panels and the sections below
          take clicks again. Touch screens keep the overlay, so a swipe anywhere scrolls the page. */}
      <div className="relative z-10 [@media(pointer:fine)]:pointer-events-none">
        {/* Hero and region tour: the map stays put while the page scrolls past the places */}
        <section ref={tourRef} className="relative" style={{ height: `${stops * STOP_SVH + 15}svh` }} aria-label="The places EnerJee plans">
          <div className="pointer-events-none sticky top-0 h-[100svh] min-h-[600px] overflow-hidden">
            {/* Scrims keep text legible over bright terrain; they darken, they do not glow. */}
            <div className="absolute inset-x-0 top-0 h-48 bg-[linear-gradient(to_bottom,rgba(11,12,14,0.85),rgba(11,12,14,0))]" />
            <div className="absolute inset-x-0 bottom-0 h-40 bg-[linear-gradient(to_top,rgba(11,12,14,0.85),rgba(11,12,14,0))]" />
            <div className="absolute inset-y-0 left-0 w-[46%] bg-[linear-gradient(to_right,rgba(11,12,14,0.7),rgba(11,12,14,0))]" />

            <div className="relative mx-auto h-full max-w-[1440px] px-4 pb-6 pt-24 sm:px-8 lg:px-10 [&_a]:pointer-events-auto [&_button]:pointer-events-auto [&_.glass]:pointer-events-auto">
              <div className="max-w-[31rem]">
                <h1 className="text-[clamp(36px,4.4vw,66px)] font-light leading-[1.0] tracking-[-0.035em]">
                  Plan a region's power, hour by hour.
                </h1>
                <p className="mt-5 text-[16.5px] leading-7 text-text-secondary">
                  EnerJee reads every hour of {year ?? "the year"}'s weather and India's demand at {data?.regions.length ?? "its"} places and
                  works out the solar, wind and batteries each should build, then runs them through the year.
                </p>
                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <Link href="/planner" className="inline-flex h-12 items-center rounded-full bg-primary px-6 text-[15px] font-medium text-primary-foreground transition-colors hover:bg-primary-hover">
                    Open the planner
                  </Link>
                </div>
              </div>

              {/* The place on screen, as a slim card at the side */}
              <div className="absolute right-4 top-24 hidden sm:right-8 lg:right-10 lg:block">
                {region && (
                  <div key={region.name} className="animate-in fade-in-0 slide-in-from-right-2 duration-300">
                    <RegionCard region={region} year={year} />
                  </div>
                )}
              </div>

              {/* Tour rail: where you are, and a way to jump */}
              <nav aria-label="Tour" className="absolute inset-x-4 bottom-6 sm:inset-x-8 lg:inset-x-10">
                <div className="glass mx-auto flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-full p-1.5 [scrollbar-width:none]">
                  {["India", ...tour.map((r) => r.name)].map((n, i) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => goTo(i)}
                      aria-current={i === stop ? "true" : undefined}
                      className={cn(
                        "h-9 shrink-0 rounded-full px-3.5 text-[13px] transition-colors",
                        i === stop ? "bg-primary text-primary-foreground" : "text-text-secondary hover:bg-[rgb(255_255_255/0.08)] hover:text-foreground",
                      )}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </nav>

              {/* Phones: the place's card sits above the rail */}
              {region && (
                <div className="glass absolute inset-x-4 bottom-24 px-4 py-3 lg:hidden">
                  <p className="text-[15px]">{region.name}, {region.state}</p>
                  <p className="mt-1 text-[13px] text-text-secondary tabular">
                    Wind {(100 * region.annualCF.wind).toFixed(1)}% and sun {(100 * region.annualCF.solar).toFixed(1)}% of rated output across the year.
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>

        <div id="plan" className="pointer-events-auto">
          {/* Choose whose plan the story follows */}
          <section className="mx-auto max-w-[1440px] px-4 pt-24 sm:px-8 lg:px-10" aria-labelledby="follow-title">
            <div className="glass flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
              <div className="min-w-0">
                <h2 id="follow-title" className="text-[20px] font-light tracking-[-0.01em]">Follow one plan through a year</h2>
                <p className="text-[13px] text-muted-foreground" role="status" aria-live="polite">
                  {solvingStory ? `Solving ${storyRegion} in your browser…` : "Pick a place; the solver plans it in your browser and the story below follows it."}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(data?.regions ?? []).map((r) => (
                  <button key={r.name} type="button" onClick={() => chooseStory(r.name)} aria-pressed={r.name === storyRegion}
                    className={cn("h-9 rounded-full px-3.5 text-[13px] transition-colors",
                      r.name === storyRegion ? "bg-primary text-primary-foreground" : "border border-hairline-strong text-text-secondary hover:bg-[rgb(255_255_255/0.08)] hover:text-foreground")}>
                    {r.name}
                  </button>
                ))}
              </div>
            </div>
          </section>
          {activeStory && (
            <Suspense fallback={<div className="h-[100svh]" />}>
              <PlanAnatomy key={`a-${activeStory.region.name}`} story={activeStory} />
              <TradeOff key={`t-${activeStory.region.name}`} story={activeStory} />
              <ChecksSection key={`c-${activeStory.region.name}`} story={activeStory} />
            </Suspense>
          )}
        </div>
        <div ref={exploreRef} className="pointer-events-auto">
          {story && data && (
            <Suspense fallback={<div className="h-[100svh]" />}>
              <Explore story={story} site={data} />
            </Suspense>
          )}
        </div>
      </div>
    </main>
  );
}
