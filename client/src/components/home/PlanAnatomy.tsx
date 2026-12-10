import { useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { StoryData, StoryRow } from "./story";
import { SOURCES, CHART, fmt } from "@/lib/energy";
import { mapRange, useScrollFrame, CURVE, prefersReducedMotion } from "@/lib/motion";
import { Odometer } from "@/components/ui/odometer";

const COLOR = Object.fromEntries(SOURCES.map((s) => [s.key, s.color])) as Record<string, string>;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// Scroll budget: each step owns an equal slice of the pinned scene.
const STEPS = 6;
const slice = (i: number): [number, number] => [i / STEPS, (i + 1) / STEPS];

type Layer = { key: "hydro" | "solar" | "wind" | "discharge" | "grid" | "backup"; label: string; color: string; step: number };

/**
 * A pinned scene: one week of one region's plan, built layer by layer as the page scrolls. The chart is
 * drawn once; scrolling only moves clip rectangles and a dash offset, written straight to the SVG.
 */
export function PlanAnatomy({ story }: { story: StoryData }) {
  const ref = useRef<HTMLElement>(null);
  const rows = story.week.rows;
  const [step, setStep] = useState(0);
  const [hour, setHour] = useState<number | null>(null);

  const W = 960, H = 430, pad = { l: 52, r: 14, t: 14, b: 30 };
  const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;

  const geo = useMemo(() => {
    const layers: Layer[] = [
      { key: "hydro", label: "Hydro", color: COLOR.hydro, step: 1 },
      { key: "solar", label: "Solar", color: COLOR.solar, step: 1 },
      { key: "wind", label: "Wind", color: COLOR.wind, step: 2 },
      { key: "discharge", label: "Battery out", color: COLOR.batteryDischarge, step: 3 },
      { key: "grid", label: "Grid import", color: COLOR.grid, step: 4 },
      { key: "backup", label: "Diesel backup", color: COLOR.backup, step: 4 },
    ];
    const used = layers.filter((l) => rows.some((r) => r[l.key] > 0.5));
    const top = Math.max(...rows.map((r) => Math.max(r.demand, used.reduce((s, l) => s + r[l.key], 0))));
    const bottom = Math.max(...rows.map((r) => r.charge));
    const maxY = Math.ceil((top * 1.06) / 250) * 250;
    const minY = -Math.ceil((bottom * 1.25) / 250) * 250;
    const x = (i: number) => pad.l + (i / (rows.length - 1)) * iw;
    const y = (v: number) => pad.t + ((maxY - v) / (maxY - minY)) * ih;
    const cum = rows.map(() => 0);
    const areas = used.map((l) => {
      const lo = cum.slice();
      rows.forEach((r, i) => { cum[i] += r[l.key]; });
      const upper = rows.map((_, i) => `${x(i).toFixed(1)},${y(cum[i]).toFixed(1)}`).join(" L");
      const lower = rows.map((_, i) => `${x(i).toFixed(1)},${y(lo[i]).toFixed(1)}`).reverse().join(" L");
      return { ...l, d: `M${upper} L${lower} Z` };
    });
    const charge = `M${rows.map((_, i) => `${x(i).toFixed(1)},${y(0).toFixed(1)}`).join(" L")} L${rows.map((r, i) => `${x(i).toFixed(1)},${y(-r.charge).toFixed(1)}`).reverse().join(" L")} Z`;
    const demand = `M${rows.map((r, i) => `${x(i).toFixed(1)},${y(r.demand).toFixed(1)}`).join(" L")}`;
    const ticks: number[] = [];
    const stepT = maxY > 2000 ? 500 : 250;
    for (let v = minY; v <= maxY; v += stepT) ticks.push(v);
    const days = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.t.endsWith("T00:00")).map(({ r, i }) => ({ i, label: DAYS[new Date(r.t + ":00Z").getUTCDay()] }));
    return { used, areas, charge, demand, ticks, days, x, y };
  }, [rows, iw, ih, pad.l, pad.t]);

  // "10 to 16 April 2025", from the week's own dates
  const weekRange = useMemo(() => {
    const a = new Date(rows[0].t + ":00Z"), b = new Date(rows[rows.length - 1].t + ":00Z");
    const day = (d: Date) => d.getUTCDate();
    const month = (d: Date) => d.toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
    return a.getUTCMonth() === b.getUTCMonth()
      ? `${day(a)} to ${day(b)} ${month(b)} ${b.getUTCFullYear()}`
      : `${day(a)} ${month(a)} to ${day(b)} ${month(b)} ${b.getUTCFullYear()}`;
  }, [rows]);

  // Week totals and facts for the copy
  const facts = useMemo(() => {
    const sum = (k: keyof StoryRow) => rows.reduce((s, r) => s + (r[k] as number), 0);
    const demand = sum("demand");
    return {
      minDemand: Math.min(...rows.map((r) => r.demand)), maxDemand: Math.max(...rows.map((r) => r.demand)),
      demand, solar: sum("solar"), wind: sum("wind"), grid: sum("grid"), discharge: sum("discharge"), charge: sum("charge"), curtailed: sum("curtailed"),
      maxGrid: Math.max(...rows.map((r) => r.grid)),
    };
  }, [rows]);

  const clipRefs = useRef<Record<string, SVGRectElement | null>>({});
  const demandRef = useRef<SVGPathElement>(null);
  const cursorRef = useRef<SVGGElement>(null);
  const reduce = prefersReducedMotion();

  useScrollFrame(ref, (p) => {
    const s = Math.min(STEPS - 1, Math.floor(p * STEPS));
    setStep((cur) => (cur === s ? cur : s));
    const reveal = (i: number) => (reduce ? (p >= slice(i)[0] ? 1 : 0) : mapRange(p, [slice(i)[0], slice(i)[0] + 0.7 / STEPS], [0, 1]));
    if (demandRef.current) demandRef.current.style.strokeDashoffset = String(1 - reveal(0));
    for (const a of geo.areas) {
      const rect = clipRefs.current[a.key];
      if (rect) rect.setAttribute("width", String(reveal(a.step) * W));
    }
    const rc = clipRefs.current.charge;
    if (rc) rc.setAttribute("width", String(reveal(3) * W));
    // Final step: a cursor walks the week
    const h = p >= slice(5)[0] ? Math.round(mapRange(p, [slice(5)[0], 0.97], [0, rows.length - 1])) : null;
    if (cursorRef.current) {
      cursorRef.current.style.opacity = h === null ? "0" : "1";
      if (h !== null) cursorRef.current.setAttribute("transform", `translate(${geo.x(h)} 0)`);
    }
    setHour((cur) => (cur === h ? cur : h));
  }, { pinned: true });

  const stepCopy = [
    {
      title: "Demand, every hour",
      body: `${story.region.name}'s load through ${weekRange}, shaped hour by hour like India's demand and scaled to the region's peak: from ${fmt.int(facts.minDemand)} MW in the small hours to ${fmt.int(facts.maxDemand)} MW at the peak.`,
    },
    {
      title: "Solar covers the middle of the day",
      body: `The plan adds ${fmt.int(story.capacity.newSolarMW)} MW of solar to the ${fmt.int(story.region.existing.solarMW)} MW already there. This week it supplies ${Math.round((100 * facts.solar) / facts.demand)}% of demand, all of it between sunrise and sunset.`,
    },
    {
      title: "Wind fills much of the rest",
      body: `${fmt.int(story.capacity.newWindMW)} MW of new wind joins ${fmt.int(story.region.existing.windMW)} MW. It runs day and night and supplies ${Math.round((100 * facts.wind) / facts.demand)}% of this week's demand.`,
    },
    {
      title: "The battery moves noon to evening",
      body: `A ${fmt.int(story.capacity.batteryMWh)} MWh battery that can deliver ${fmt.int(story.capacity.batteryMW)} MW charges from midday surplus (below the line) and gives it back after sunset: ${(story.capacity.batteryMWh / Math.max(1, story.capacity.batteryMW)).toFixed(1)} hours at full power.`,
    },
    {
      title: "The grid covers the gaps",
      body: `What is left comes from the state grid, never more than the ${fmt.int(story.region.gridImportLimitMW)} MW the connection allows: ${Math.round((100 * facts.grid) / facts.demand)}% of this week's energy.`,
    },
    {
      title: "One plan, across the year",
      body: `${fmt.rs(story.metrics.optimized.costPerMWh)} per MWh and ${fmt.kt(story.metrics.optimized.emissionsTonnesPerYear)} of CO₂ a year, against ${fmt.rs(story.metrics.baseline.costPerMWh)} and ${fmt.kt(story.metrics.baseline.emissionsTonnesPerYear)} for the rule of thumb on the same demand.`,
    },
  ];

  const row = hour !== null ? rows[hour] : null;
  const legend = [...geo.used, { key: "charge", label: "Battery charging", color: COLOR.batteryDischarge, step: 3 } as const];

  return (
    <section ref={ref} className="relative" style={{ height: `${STEPS * 90 + 100}svh` }} aria-label="One plan, hour by hour">
      <div className="sticky top-0 flex h-[100svh] min-h-[620px] items-center">
        <div className="mx-auto grid w-full max-w-[1440px] items-center gap-8 px-4 sm:px-8 lg:grid-cols-[minmax(0,0.78fr)_minmax(0,1.22fr)] lg:gap-14 lg:px-10">
          <div className="relative min-h-[220px] lg:min-h-[300px]">
            <p className="text-[13px] text-muted-foreground tabular">
              {story.region.name}, {story.region.state}: one linear program with {fmt.int(story.solver.variables)} variables
            </p>
            <div className="mt-3 grid">
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.div
                  key={step}
                  className="[grid-area:1/1]"
                  initial={reduce ? { opacity: 0 } : { opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, y: -10 }}
                  transition={{ duration: 0.26, ease: CURVE.out }}
                >
                  <h2 className="text-[clamp(28px,3.2vw,46px)] font-light leading-[1.05] tracking-[-0.025em]">{stepCopy[step].title}</h2>
                  <p className="mt-4 max-w-[34rem] text-[16px] leading-7 text-text-secondary tabular">{stepCopy[step].body}</p>
                </motion.div>
              </AnimatePresence>
            </div>
            <div className="mt-8 flex gap-1.5" aria-hidden>
              {stepCopy.map((_, i) => (
                <span key={i} className="h-[3px] w-8 rounded-full transition-colors duration-200" style={{ background: i <= step ? "var(--primary)" : "rgb(255 255 255 / 0.14)" }} />
              ))}
            </div>
          </div>

          <figure className="glass-strong min-w-0 p-4 sm:p-5">
            <figcaption className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
              <span className="text-[14px]">Hour by hour, {weekRange} <span className="text-muted-foreground">(MW)</span></span>
              <span className="flex flex-wrap gap-x-3.5 gap-y-1 text-[12px] text-muted-foreground">
                {legend.map((l) => (
                  <span key={l.key} className="inline-flex items-center gap-1.5 transition-colors duration-200" style={{ color: step >= l.step ? undefined : "#7f858b" }}>
                    <span className="h-2 w-2 rounded-[2px] transition-opacity duration-200" style={{ background: l.color, opacity: (l.key === "charge" ? 0.45 : 1) * (step >= l.step ? 1 : 0.3) }} />{l.label}
                  </span>
                ))}
                <span className="inline-flex items-center gap-1.5"><span className="h-[2px] w-3 bg-foreground" />Demand</span>
              </span>
            </figcaption>
            <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 block h-auto w-full" role="img"
              aria-label={`${story.region.name}, one week: demand between ${fmt.int(facts.minDemand)} and ${fmt.int(facts.maxDemand)} MW, met by solar, wind, a battery and grid imports.`}>
              <defs>
                {[...geo.areas.map((a) => a.key), "charge"].map((k) => (
                  <clipPath key={k} id={`reveal-${k}`}>
                    <rect ref={(el) => { clipRefs.current[k] = el; }} x={0} y={0} width={0} height={H} />
                  </clipPath>
                ))}
              </defs>
              {geo.ticks.map((t) => (
                <g key={t}>
                  <line x1={pad.l} x2={W - pad.r} y1={geo.y(t)} y2={geo.y(t)} stroke={t === 0 ? CHART.zero : CHART.grid} strokeWidth={1} />
                  <text x={pad.l - 8} y={geo.y(t) + 4} fontSize={11} fill={CHART.muted} textAnchor="end">{fmt.int(t)}</text>
                </g>
              ))}
              {geo.days.map((d) => (
                <text key={d.i} x={geo.x(d.i) + 4} y={H - 8} fontSize={11} fill={CHART.muted}>{d.label}</text>
              ))}
              <g clipPath="url(#reveal-charge)">
                <path d={geo.charge} fill={COLOR.batteryDischarge} fillOpacity={0.4} />
              </g>
              {geo.areas.map((a) => (
                <g key={a.key} clipPath={`url(#reveal-${a.key})`}>
                  <path d={a.d} fill={a.color} fillOpacity={0.92} stroke="#141619" strokeWidth={0.6} />
                </g>
              ))}
              <path ref={demandRef} d={geo.demand} fill="none" stroke="#f1f2f3" strokeWidth={2} strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1} />
              <g ref={cursorRef} style={{ opacity: 0 }}>
                <line x1={0} x2={0} y1={pad.t} y2={H - pad.b} stroke="rgba(255,255,255,0.75)" strokeWidth={1} />
              </g>
            </svg>
            <div className="mt-3 grid grid-cols-3 gap-3 border-t border-hairline pt-3 text-[12px] sm:grid-cols-6" aria-live="off">
              {row ? (
                <>
                  <div className="col-span-3 text-text-secondary sm:col-span-1">
                    {DAYS[new Date(row.t + ":00Z").getUTCDay()]} {row.t.slice(11, 16)}
                  </div>
                  {([["Demand", row.demand], ["Solar", row.solar], ["Wind", row.wind], ["Battery", row.discharge - row.charge], ["Grid", row.grid]] as const).map(([k, v]) => (
                    <div key={k}>
                      <div className="text-muted-foreground">{k}</div>
                      <Odometer value={Math.round(v)} format={(n) => `${fmt.int(n)} MW`} className="text-[15px] text-foreground" />
                    </div>
                  ))}
                </>
              ) : (
                <p className="col-span-3 text-muted-foreground sm:col-span-6">
                  Built from the plan's own hourly schedule: {fmt.int(rows.length)} hours of this week, {fmt.int(story.checks.hours)} modelled hours in all.
                </p>
              )}
            </div>
          </figure>
        </div>
      </div>
    </section>
  );
}
