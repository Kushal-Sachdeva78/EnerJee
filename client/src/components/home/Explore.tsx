import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import type { StoryData } from "./story";
import type { SiteData } from "@/lib/site-data";
import { offlineMentorResponse, type MentorContext } from "@shared/mentor";
import { CHART, SOURCES, fmt } from "@/lib/energy";
import { mapRange, useScrollFrame } from "@/lib/motion";
import { useMedia } from "@/lib/use-media";

const COLOR = Object.fromEntries(SOURCES.map((s) => [s.key, s.color])) as Record<string, string>;

function PlannerPreview({ story }: { story: StoryData }) {
  const rows = story.week.rows;
  const W = 400, H = 150;
  const max = Math.max(...rows.map((r) => r.solar + r.wind + r.discharge + r.grid + r.hydro), ...rows.map((r) => r.demand));
  const minC = Math.max(...rows.map((r) => r.charge));
  const y = (v: number) => 8 + ((max - v) / (max + minC)) * (H - 16);
  const x = (i: number) => (i / (rows.length - 1)) * W;
  const layers = ["solar", "wind", "discharge", "grid"] as const;
  const cum = rows.map(() => 0);
  const paths = layers.map((k) => {
    const lo = cum.slice();
    rows.forEach((r, i) => { cum[i] += r[k]; });
    return {
      k,
      d: `M${rows.map((_, i) => `${x(i).toFixed(1)},${y(cum[i]).toFixed(1)}`).join(" L")} L${rows.map((_, i) => `${x(i).toFixed(1)},${y(lo[i]).toFixed(1)}`).reverse().join(" L")} Z`,
    };
  });
  const color = { solar: COLOR.solar, wind: COLOR.wind, discharge: COLOR.batteryDischarge, grid: COLOR.grid };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full" preserveAspectRatio="none" aria-hidden>
      {paths.map((p) => <path key={p.k} d={p.d} fill={color[p.k]} fillOpacity={0.9} />)}
      <path d={`M${rows.map((r, i) => `${x(i).toFixed(1)},${y(r.demand).toFixed(1)}`).join(" L")}`} fill="none" stroke="#f1f2f3" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function CityPreview({ site }: { site: SiteData }) {
  const b = site.regions.find((r) => r.name === "Bengaluru")!;
  const d = b.averageDay.demandMW;
  const W = 400, H = 150;
  const max = Math.max(...d) * 1.08, min = Math.min(...d) * 0.85;
  const x = (h: number) => (h / 23) * W;
  const y = (v: number) => 10 + ((max - v) / (max - min)) * (H - 30);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full" aria-hidden>
      <rect x={x(10)} y={0} width={x(16) - x(10)} height={H - 18} fill="rgb(255 178 36 / 0.10)" />
      <rect x={x(18)} y={0} width={x(23) - x(18)} height={H - 18} fill="rgb(255 255 255 / 0.06)" />
      <text x={x(13)} y={H - 4} fontSize={11} fill={CHART.muted} textAnchor="middle">10 to 16 h</text>
      <text x={x(20.5)} y={H - 4} fontSize={11} fill={CHART.muted} textAnchor="middle">18 to 23 h</text>
      <path d={`M${d.map((v, h) => `${x(h).toFixed(1)},${y(v).toFixed(1)}`).join(" L")}`} fill="none" stroke="#f1f2f3" strokeWidth={2} />
    </svg>
  );
}

function MentorPreview({ story }: { story: StoryData }) {
  const q = "What does the battery do?";
  const answer = useMemo(() => {
    const o = story.metrics.optimized, b = story.metrics.baseline;
    const ctx: MentorContext = {
      region: story.region.name, optimizedCost: o.costPerMWh, baselineCost: b.costPerMWh,
      optimizedEmissions: o.emissionsTonnesPerYear, baselineEmissions: b.emissionsTonnesPerYear,
      renewableShare: o.renewableSharePct, baselineRenewableShare: b.renewableSharePct, reliability: o.reliabilityPct,
      newSolarMW: story.capacity.newSolarMW, newWindMW: story.capacity.newWindMW, batteryMWh: story.capacity.batteryMWh,
      batteryMW: story.capacity.batteryMW, curtailment: o.curtailmentPct, carbonPriceRsPerTonne: story.solver.impliedCarbonPriceRsPerTonne,
    };
    const text = offlineMentorResponse(q, ctx).replace(/\s*\(Demo mode[^)]*\)\s*$/, "");
    const first = text.split(/(?<=\.)\s+/).slice(0, 2).join(" ");
    return first;
  }, [story]);
  return (
    <div className="flex h-full flex-col justify-end gap-2 p-1 text-[13px] leading-5">
      <p className="self-end rounded-lg bg-[rgb(255_255_255/0.08)] px-3 py-2 text-foreground">{q}</p>
      <p className="max-w-[92%] rounded-lg border border-hairline px-3 py-2 text-text-secondary tabular">{answer}</p>
    </div>
  );
}

function MethodsPreview({ story }: { story: StoryData }) {
  const steps = [
    { a: "8,760", b: "hours of weather" },
    { a: fmt.int(story.checks.hours), b: "modelled hours" },
    { a: fmt.int(story.solver.variables), b: "variables" },
    { a: "1", b: "plan" },
  ];
  return (
    <div className="flex h-full items-center">
      <ol className="flex w-full items-start">
        {steps.map((s, i) => (
          <li key={s.b} className="relative flex-1 text-center">
            {i > 0 && <span className="absolute left-0 top-[18px] h-px w-1/2 -translate-x-1/2 bg-[rgb(255_255_255/0.2)]" aria-hidden />}
            <span className="relative mx-auto flex h-9 w-9 items-center justify-center rounded-full border border-hairline-strong bg-[#141619] text-[11px] text-foreground">{i + 1 === steps.length ? "✓" : ""}</span>
            <span className="mt-2 block text-[17px] font-light text-foreground tabular">{s.a}</span>
            <span className="block text-[11px] text-muted-foreground">{s.b}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * A row of panels that slides sideways as the page scrolls on wide screens (pinned), and swipes
 * natively on phones. Each panel previews a part of the app with its own data.
 */
export function Explore({ story, site }: { story: StoryData; site: SiteData }) {
  const wide = useMedia("(min-width: 1024px)");
  const ref = useRef<HTMLElement>(null);
  const track = useRef<HTMLUListElement>(null);
  const [extra, setExtra] = useState(0);

  useEffect(() => {
    const measure = () => {
      const t = track.current;
      if (!t) return;
      setExtra(Math.max(0, t.scrollWidth - window.innerWidth + 80));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [wide]);

  useScrollFrame(ref, (p) => {
    if (!wide || !track.current) return;
    track.current.style.transform = `translate3d(${(-mapRange(p, [0.05, 0.95], [0, extra])).toFixed(1)}px,0,0)`;
  }, { pinned: true });

  const items = [
    { href: "/planner", title: "Planner", text: "Choose a region and how to weigh cost against CO₂. The plan re-solves in your browser as you move the slider.", preview: <PlannerPreview story={story} /> },
    { href: "/smart-city", title: "Smart City", text: "Add rooftop solar, electric vehicles or shifted demand to a city, then play its week hour by hour against the new plan.", preview: <CityPreview site={site} /> },
    { href: "/enerjeept", title: "EnerJeePT", text: "Ask about a plan in plain words. Every answer quotes that plan's numbers and says when a question is outside the model.", preview: <MentorPreview story={story} /> },
    { href: "/methods", title: "Methods", text: "The data, the physical models, the linear program, the tests and the limits, with figures you can move.", preview: <MethodsPreview story={story} /> },
  ];

  const inner = (
    <ul ref={track} className={wide ? "flex gap-6 will-change-transform" : "flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-4 sm:px-8 [scrollbar-width:none]"}>
      {items.map((it) => (
        <li key={it.href} className="glass w-[min(84vw,460px)] shrink-0 snap-start overflow-hidden">
          <Link href={it.href} className="group block h-full">
            <div className="h-44 border-b border-hairline bg-[rgb(0_0_0/0.18)] px-5 py-4">{it.preview}</div>
            <div className="px-5 pb-6 pt-5">
              <h3 className="text-[24px] font-light tracking-[-0.01em] text-foreground transition-colors group-hover:text-primary">{it.title}</h3>
              <p className="mt-2 text-[15px] leading-6 text-text-secondary">{it.text}</p>
              <span className="mt-4 inline-block text-[14px] text-foreground underline decoration-hairline-strong underline-offset-4 group-hover:decoration-primary">Open {it.title}</span>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <section ref={ref} className="relative" style={wide ? { height: `calc(100svh + ${extra}px)` } : undefined} aria-labelledby="explore-title">
      <div className={wide ? "sticky top-0 flex h-[100svh] flex-col justify-center overflow-hidden" : "py-20"}>
        <div className="mx-auto w-full max-w-[1440px] px-4 sm:px-8 lg:px-10">
          <h2 id="explore-title" className="text-[clamp(28px,3.2vw,46px)] font-light leading-[1.05] tracking-[-0.025em]">The rest of EnerJee.</h2>
          <p className="mt-3 max-w-[36rem] text-[16px] leading-7 text-text-secondary">Four ways into the same model, all running in your browser.</p>
        </div>
        <div className={wide ? "mt-10 pl-[max(40px,calc((100vw-1440px)/2+40px))]" : "mt-8"}>{inner}</div>
      </div>
    </section>
  );
}
