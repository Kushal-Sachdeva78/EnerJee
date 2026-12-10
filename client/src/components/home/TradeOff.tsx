import { useMemo, useRef, useState } from "react";
import type { StoryData } from "./story";
import { CHART, PLAN_COLORS, SOURCES, fmt } from "@/lib/energy";
import { mapRange, useScrollFrame, ease } from "@/lib/motion";
import { Odometer } from "@/components/ui/odometer";

const COLOR = Object.fromEntries(SOURCES.map((s) => [s.key, s.color])) as Record<string, string>;
const W = 640, H = 400, pad = { l: 66, r: 18, t: 18, b: 44 };

/**
 * A pinned scene: the cost-versus-CO2 curve for one region. Scrolling moves the plan along the curve,
 * from "cut CO2 first" to "cut cost first"; the figures roll to each optimisation's answer and the
 * build list resizes.
 */
export function TradeOff({ story }: { story: StoryData }) {
  const ref = useRef<HTMLElement>(null);
  const pts = story.frontier;
  const [idx, setIdx] = useState(0);
  const markerRef = useRef<SVGGElement>(null);

  const geo = useMemo(() => {
    const xs = pts.map((p) => p.co2 / 1000);
    const ys = pts.map((p) => p.cost);
    const base = story.metrics.baseline;
    const xMax = Math.ceil(Math.max(...xs, base.emissionsTonnesPerYear / 1000) / 500) * 500;
    const yMin = Math.floor(Math.min(...ys, base.costPerMWh) / 1000) * 1000;
    const yMax = Math.ceil(Math.max(...ys) / 1000) * 1000;
    const x = (v: number) => pad.l + (v / xMax) * (W - pad.l - pad.r);
    const y = (v: number) => pad.t + ((yMax - v) / (yMax - yMin)) * (H - pad.t - pad.b);
    const line = pts.map((p, i) => `${i ? "L" : "M"}${x(p.co2 / 1000).toFixed(1)},${y(p.cost).toFixed(1)}`).join(" ");
    const xTicks: number[] = []; for (let v = 0; v <= xMax; v += xMax > 2000 ? 1000 : 500) xTicks.push(v);
    const yTicks: number[] = []; for (let v = yMin; v <= yMax; v += 1000) yTicks.push(v);
    return { x, y, line, xTicks, yTicks, base: { x: x(base.emissionsTonnesPerYear / 1000), y: y(base.costPerMWh) } };
  }, [pts, story.metrics.baseline]);

  useScrollFrame(ref, (p) => {
    // Position along the curve, continuous; the figures snap to the nearest optimisation.
    const f = mapRange(p, [0.12, 0.88], [0, pts.length - 1], ease.inOutCubic);
    const i = Math.min(pts.length - 2, Math.floor(f));
    const t = f - i;
    const a = pts[i], b = pts[i + 1];
    const cx = geo.x((a.co2 + (b.co2 - a.co2) * t) / 1000);
    const cy = geo.y(a.cost + (b.cost - a.cost) * t);
    markerRef.current?.setAttribute("transform", `translate(${cx.toFixed(1)} ${cy.toFixed(1)})`);
    const n = Math.round(f);
    setIdx((cur) => (cur === n ? cur : n));
  }, { pinned: true });

  const pt = pts[idx];
  const maxBuild = Math.max(...pts.map((q) => Math.max(q.solar, q.wind, q.battery)));
  const bars = [
    { k: "Solar", v: pt.solar, unit: "MW", color: COLOR.solar },
    { k: "Wind", v: pt.wind, unit: "MW", color: COLOR.wind },
    { k: "Battery", v: pt.battery, unit: "MWh", color: COLOR.batteryDischarge },
  ];

  return (
    <section ref={ref} className="relative" style={{ height: "300svh" }} aria-label="The cost of cutting CO2">
      <div className="sticky top-0 flex h-[100svh] min-h-[640px] items-center">
        <div className="mx-auto grid w-full max-w-[1440px] items-center gap-8 px-4 sm:px-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-14 lg:px-10">
          <div>
            <h2 className="max-w-[18ch] text-[clamp(28px,3.2vw,46px)] font-light leading-[1.05] tracking-[-0.025em]">
              What cutting a tonne of CO₂ costs.
            </h2>
            <p className="mt-4 max-w-[34rem] text-[16px] leading-7 text-text-secondary">
              Every point on the curve is a separate optimisation of the same region, weighing a rupee of cost against a
              kilogram of CO₂ differently. Nothing below the curve is possible; the rule of thumb sits above it.
            </p>
            <dl className="mt-8 grid max-w-[34rem] grid-cols-2 gap-x-8 gap-y-6">
              <div>
                <dt className="label">Weight on cost</dt>
                <dd className="mt-1 text-[32px] font-light leading-none"><Odometer value={Math.round(pt.w * 100)} format={(v) => `${v}%`} /></dd>
              </div>
              <div>
                <dt className="label">Implied carbon price</dt>
                <dd className="mt-1 text-[32px] font-light leading-none">
                  {pt.carbonPrice === null ? <span>none</span> : <Odometer value={pt.carbonPrice} format={(v) => `${fmt.rs(v)}/t`} />}
                </dd>
              </div>
              <div>
                <dt className="label">Cost per MWh</dt>
                <dd className="mt-1 text-[32px] font-light leading-none text-primary"><Odometer value={pt.cost} format={fmt.rs} /></dd>
              </div>
              <div>
                <dt className="label">CO₂ a year</dt>
                <dd className="mt-1 text-[32px] font-light leading-none"><Odometer value={Math.round(pt.co2 / 1000)} format={(v) => `${fmt.int(v)} kt`} /></dd>
              </div>
            </dl>
          </div>

          <figure className="glass-strong min-w-0 p-4 sm:p-5">
            <figcaption className="flex flex-wrap items-baseline justify-between gap-3 text-[14px]">
              <span>{story.region.name}: cost against CO₂, {pts.length} optimisations</span>
              <span className="flex gap-3.5 text-[12px] text-muted-foreground">
                <span className="inline-flex items-center gap-1.5"><span className="h-[2px] w-3" style={{ background: PLAN_COLORS.optimized }} />Optimal plans</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: PLAN_COLORS.baseline }} />Rule of thumb</span>
              </span>
            </figcaption>
            <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 block h-auto w-full" role="img"
              aria-label={`Cost per MWh falls from ${fmt.rs(pts[0].cost)} to ${fmt.rs(pts[pts.length - 1].cost)} as CO2 rises from ${fmt.int(pts[0].co2 / 1000)} to ${fmt.int(pts[pts.length - 1].co2 / 1000)} kt a year.`}>
              {geo.yTicks.map((t) => (
                <g key={t}>
                  <line x1={pad.l} x2={W - pad.r} y1={geo.y(t)} y2={geo.y(t)} stroke={CHART.grid} />
                  <text x={pad.l - 8} y={geo.y(t) + 4} fontSize={11} fill={CHART.muted} textAnchor="end">{fmt.rs(t)}</text>
                </g>
              ))}
              {geo.xTicks.map((t) => (
                <text key={t} x={geo.x(t)} y={H - 22} fontSize={11} fill={CHART.muted} textAnchor="middle">{fmt.int(t)} kt</text>
              ))}
              <text x={(W + pad.l) / 2} y={H - 4} fontSize={11} fill={CHART.muted} textAnchor="middle">CO₂ a year</text>
              <path d={geo.line} fill="none" stroke={PLAN_COLORS.optimized} strokeWidth={2} />
              {pts.map((p) => (
                <circle key={p.w} cx={geo.x(p.co2 / 1000)} cy={geo.y(p.cost)} r={3} fill="#141619" stroke={PLAN_COLORS.optimized} strokeWidth={1.5} />
              ))}
              <circle cx={geo.base.x} cy={geo.base.y} r={6} fill={PLAN_COLORS.baseline} stroke="#141619" strokeWidth={2} />
              <text x={geo.base.x - 10} y={geo.base.y - 12} fontSize={11} fill={CHART.muted} textAnchor="end">Rule of thumb</text>
              <g ref={markerRef}>
                <circle r={11} fill="none" stroke="#ffb224" strokeOpacity={0.5} />
                <circle r={6} fill="#ffb224" stroke="#141619" strokeWidth={2} />
              </g>
            </svg>
            <div className="mt-2 border-t border-hairline pt-3">
              <p className="label">What this optimisation builds</p>
              <div className="mt-2 space-y-2">
                {bars.map((b) => (
                  <div key={b.k} className="grid grid-cols-[64px_minmax(0,1fr)_96px] items-center gap-3 text-[13px]">
                    <span className="text-text-secondary">{b.k}</span>
                    <span className="relative h-2 overflow-hidden rounded-full bg-[rgb(255_255_255/0.06)]">
                      <span className="absolute inset-y-0 left-0 w-full origin-left rounded-full transition-transform duration-300"
                        style={{ background: b.color, transform: `scaleX(${b.v / maxBuild})`, transitionTimingFunction: "cubic-bezier(0.77,0,0.175,1)" }} />
                    </span>
                    <Odometer value={b.v} format={(v) => `${fmt.int(v)} ${b.unit}`} className="justify-end text-right text-foreground" />
                  </div>
                ))}
              </div>
            </div>
          </figure>
        </div>
      </div>
    </section>
  );
}
