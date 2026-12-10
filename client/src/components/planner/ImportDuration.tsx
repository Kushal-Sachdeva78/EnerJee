import { useMemo, useState } from "react";
import type { PlanResult } from "@shared/model/planner";
import { CHART, PLAN_COLORS, fmt } from "@/lib/energy";

/**
 * A duration curve: grid imports in every modelled hour, sorted from the busiest hour to the
 * quietest, for both plans. The area under each curve is the energy bought from the grid.
 */
export default function ImportDuration({ plan }: { plan: PlanResult }) {
  const W = 560, H = 260, pad = { l: 52, r: 12, t: 10, b: 34 };
  const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  const [hover, setHover] = useState<number | null>(null);

  const data = useMemo(() => {
    const sorted = (k: "optimized" | "baseline") => plan.dispatch[k].map((r) => r.grid).sort((a, b) => b - a);
    const o = sorted("optimized"), b = sorted("baseline");
    const max = Math.max(1, plan.region.gridImportLimitMW, o[0], b[0]) * 1.05;
    const x = (i: number) => pad.l + (i / (o.length - 1)) * iw;
    const y = (v: number) => pad.t + ((max - v) / max) * ih;
    const path = (a: number[]) => a.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
    const zeroShare = (a: number[]) => a.filter((v) => v < 0.5).length / a.length;
    return { o, b, max, x, y, po: path(o), pb: path(b), zo: zeroShare(o), zb: zeroShare(b) };
  }, [plan, iw, ih, pad.l, pad.t]);

  // Round tick steps (1, 2 or 5 times a power of ten), so small regions get sensible, distinct ticks.
  const ticks = (() => {
    const raw = data.max / 4;
    const p10 = 10 ** Math.floor(Math.log10(Math.max(1, raw)));
    const step = [1, 2, 5, 10].map((m) => m * p10).find((s) => s >= raw) ?? 10 * p10;
    const out: number[] = [];
    for (let v = 0; v <= data.max + 1e-9; v += step) out.push(v);
    return out;
  })();
  const n = data.o.length;

  return (
    <figure className="min-w-0">
      <figcaption>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[17px]">How hard the grid is leaned on</h2>
          <span className="flex gap-3.5 text-[12px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5"><span className="h-[2px] w-3" style={{ background: PLAN_COLORS.optimized }} />Optimised</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-[2px] w-3" style={{ background: PLAN_COLORS.baseline }} />Rule of thumb</span>
          </span>
        </div>
        <p className="text-[13px] text-muted-foreground">
          Grid imports in each of the {fmt.int(n)} modelled hours, busiest first. The optimised plan imports nothing in {Math.round(100 * data.zo)}% of hours; the rule of thumb in {Math.round(100 * data.zb)}%.
        </p>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 block h-auto w-full touch-none" role="img"
        aria-label={`Sorted hourly grid imports: optimised plan peaks at ${fmt.int(data.o[0])} MW, rule of thumb at ${fmt.int(data.b[0])} MW.`}
        onPointerMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          setHover(Math.max(0, Math.min(n - 1, Math.round(((px - pad.l) / iw) * (n - 1)))));
        }}
        onPointerLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={data.y(t)} y2={data.y(t)} stroke={t === 0 ? CHART.zero : CHART.grid} />
            <text x={pad.l - 8} y={data.y(t) + 4} fontSize={11} fill={CHART.muted} textAnchor="end">{fmt.int(t)}</text>
          </g>
        ))}
        <line x1={pad.l} x2={W - pad.r} y1={data.y(plan.region.gridImportLimitMW)} y2={data.y(plan.region.gridImportLimitMW)} stroke="#f1f2f3" strokeOpacity={0.5} strokeDasharray="4 4" />
        <text x={W - pad.r} y={data.y(plan.region.gridImportLimitMW) - 6} fontSize={11} fill={CHART.muted} textAnchor="end">Connection limit {fmt.int(plan.region.gridImportLimitMW)} MW</text>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <text key={f} x={pad.l + f * iw} y={H - 16} fontSize={11} fill={CHART.muted} textAnchor={f === 0 ? "start" : f === 1 ? "end" : "middle"}>{Math.round(f * 100)}%</text>
        ))}
        <text x={pad.l + iw / 2} y={H - 2} fontSize={11} fill={CHART.muted} textAnchor="middle">share of hours</text>
        <path d={data.pb} fill="none" stroke={PLAN_COLORS.baseline} strokeWidth={2} />
        <path d={data.po} fill="none" stroke={PLAN_COLORS.optimized} strokeWidth={2} />
        {hover !== null && (
          <g>
            <line x1={data.x(hover)} x2={data.x(hover)} y1={pad.t} y2={pad.t + ih} stroke="rgba(255,255,255,0.5)" />
            <circle cx={data.x(hover)} cy={data.y(data.o[hover])} r={3.5} fill={PLAN_COLORS.optimized} />
            <circle cx={data.x(hover)} cy={data.y(data.b[hover])} r={3.5} fill={PLAN_COLORS.baseline} />
          </g>
        )}
      </svg>
      <p className="mt-1 min-h-5 text-[12.5px] text-text-secondary tabular" aria-live="polite">
        {hover !== null
          ? `In ${Math.round((100 * (hover + 1)) / n)}% of hours imports exceed ${fmt.int(data.o[hover])} MW with the optimised plan and ${fmt.int(data.b[hover])} MW with the rule of thumb.`
          : "MW imported; point at the curves to read them."}
      </p>
    </figure>
  );
}
