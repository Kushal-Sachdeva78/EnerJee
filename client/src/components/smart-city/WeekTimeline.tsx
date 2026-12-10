import { useEffect, useMemo, useRef, useState } from "react";
import { CHART, PLAN_COLORS, fmt } from "@/lib/energy";
import { cn } from "@/lib/utils";
import { niceDomain } from "./derive";
import { clockOf, dayName, dayOfMonth, shortDay } from "./format";

interface Props {
  /** Demand per hour of the week: the city as it is and with the changes, MW. */
  before: number[];
  after: number[];
  /** Solar output per MW for each hour: shades the hours with sunshine. */
  cf: number[];
  timestamps: string[];
  hour: number;
  /** How long the playhead takes to reach this hour (0: jump). */
  glideMs: number;
  onSeek: (hour: number) => void;
  /** Called when a drag starts and ends, so playback can hold while the pointer is down. */
  onScrub: (active: boolean) => void;
  onToggle: () => void;
  weekLabel: string;
  className?: string;
}

const H = 158;
const PAD = { l: 48, r: 10, t: 14, b: 24 };

/**
 * The week's demand, as it is (grey) and with the changes (amber), with the gap between them washed in
 * amber and the sunlit hours shaded. The amber playhead is the simulation's hour: drag along the
 * chart, or use the arrow keys, to move through the week.
 */
export function WeekTimeline({ before, after, cf, timestamps, hour, glideMs, onSeek, onScrub, onToggle, weekLabel, className }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const dragging = useRef(false);
  const n = after.length;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(Math.round(el.getBoundingClientRect().width));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const geo = useMemo(() => {
    if (width < 120 || n < 2) return null;
    const iw = width - PAD.l - PAD.r, ih = H - PAD.t - PAD.b;
    let lo = Infinity, hi = -Infinity;
    for (const v of [...before, ...after]) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    const dom = niceDomain(Math.max(0, lo - (hi - lo) * 0.1), hi, 3);
    const x = (i: number) => PAD.l + (i / (n - 1)) * iw;
    const y = (v: number) => PAD.t + (1 - (v - dom.lo) / (dom.hi - dom.lo)) * ih;
    const pts = (a: number[]) => a.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
    const pa = pts(after), pb = pts(before);
    const half = iw / (n - 1) / 2;
    const bands: { x: number; w: number }[] = [];
    let start = -1;
    for (let i = 0; i <= n; i++) {
      const sun = i < n && (cf[i] ?? 0) > 0.005;
      if (sun && start < 0) start = i;
      if (!sun && start >= 0) {
        const a = Math.max(PAD.l, x(start) - half), b = Math.min(PAD.l + iw, x(i - 1) + half);
        bands.push({ x: a, w: b - a });
        start = -1;
      }
    }
    const days = timestamps.map((ts, i) => ({ ts, i })).filter(({ ts }) => ts.endsWith("T00:00"));
    return {
      iw, ih, dom, x, y, bands, days,
      after: `M${pa.join("L")}`,
      before: `M${pb.join("L")}`,
      gap: `M${pa.join("L")}L${pb.slice().reverse().join("L")}Z`,
    };
  }, [width, n, before, after, cf, timestamps]);

  const hourAt = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return 0;
    const iw = r.width - PAD.l - PAD.r;
    return Math.max(0, Math.min(n - 1, Math.round(((clientX - r.left - PAD.l) / iw) * (n - 1))));
  };

  const end = () => {
    if (!dragging.current) return;
    dragging.current = false;
    onScrub(false);
  };

  const h = Math.max(0, Math.min(n - 1, hour));
  const move = glideMs > 0 ? `transform ${glideMs}ms linear` : undefined;
  const tip = hover ?? (dragging.current ? h : null);
  const peak = (a: number[]) => a.reduce((m, v) => Math.max(m, v), 0);
  const valueText = n ? `${dayName(timestamps[h])} ${clockOf(timestamps[h])}: demand ${fmt.int(after[h])} MW with the changes, ${fmt.int(before[h])} MW as it is` : "";
  const narrow = width > 0 && width < 520;

  return (
    <figure className={cn("min-w-0", className)}>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <figcaption className="text-[13px] text-text-secondary">Demand through the week, MW</figcaption>
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-text-secondary" aria-label="Legend">
          <li className="inline-flex items-center gap-1.5"><span className="h-[2px] w-3.5 rounded-full" style={{ background: PLAN_COLORS.optimized }} aria-hidden />With the changes</li>
          <li className="inline-flex items-center gap-1.5"><span className="h-[2px] w-3.5 rounded-full" style={{ background: PLAN_COLORS.baseline }} aria-hidden />As it is</li>
          <li className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-[rgb(255_255_255/0.08)]" aria-hidden />Hours with sunshine</li>
        </ul>
      </div>
      <div ref={box} className="relative" style={{ height: H }}>
        {geo && (
          <svg width={width} height={H} className="block overflow-visible" role="img"
            aria-label={`${weekLabel}: demand peaks at ${fmt.int(peak(after))} MW with the changes and ${fmt.int(peak(before))} MW as it is.`}>
            {geo.bands.map((b) => <rect key={b.x} x={b.x} y={PAD.t} width={b.w} height={geo.ih} fill="rgb(255 255 255 / 0.045)" />)}
            {geo.dom.ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.l} x2={width - PAD.r} y1={geo.y(t)} y2={geo.y(t)} stroke={CHART.grid} strokeWidth={1} />
                <text x={PAD.l - 7} y={geo.y(t) + 4} textAnchor="end" fontSize={11} fill={CHART.muted}>{fmt.int(t)}</text>
              </g>
            ))}
            {geo.days.map(({ ts, i }) => (
              <g key={i}>
                {i > 0 && <line x1={geo.x(i)} x2={geo.x(i)} y1={PAD.t} y2={PAD.t + geo.ih} stroke={CHART.grid} strokeWidth={1} />}
                <text x={geo.x(i) + 4} y={H - 7} fontSize={11} fill={CHART.muted}>{narrow ? shortDay(ts) : `${shortDay(ts)} ${dayOfMonth(ts)}`}</text>
              </g>
            ))}
            <path d={geo.gap} fill={PLAN_COLORS.optimized} fillOpacity={0.1} />
            <path d={geo.before} fill="none" stroke={PLAN_COLORS.baseline} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            <path d={geo.after} fill="none" stroke={PLAN_COLORS.optimized} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {tip !== null && tip !== h && (
              <line x1={geo.x(tip)} x2={geo.x(tip)} y1={PAD.t} y2={PAD.t + geo.ih} stroke={CHART.ink} strokeOpacity={0.3} strokeWidth={1} />
            )}
            <g style={{ transform: `translateX(${geo.x(h).toFixed(1)}px)`, transition: move }}>
              <line x1={0} x2={0} y1={PAD.t - 6} y2={PAD.t + geo.ih} stroke={PLAN_COLORS.optimized} strokeWidth={1.5} />
              <circle cx={0} cy={PAD.t - 6} r={5} fill={PLAN_COLORS.optimized} stroke="#0e1012" strokeWidth={2} />
            </g>
            <circle r={4} fill={PLAN_COLORS.baseline} stroke="#0e1012" strokeWidth={2}
              style={{ transform: `translate(${geo.x(h).toFixed(1)}px, ${geo.y(before[h]).toFixed(1)}px)`, transition: move }} />
            <circle r={4} fill={PLAN_COLORS.optimized} stroke="#0e1012" strokeWidth={2}
              style={{ transform: `translate(${geo.x(h).toFixed(1)}px, ${geo.y(after[h]).toFixed(1)}px)`, transition: move }} />
          </svg>
        )}
        <div
          role="slider"
          tabIndex={0}
          aria-label="Hour of the week"
          aria-valuemin={0}
          aria-valuemax={Math.max(0, n - 1)}
          aria-valuenow={h}
          aria-valuetext={valueText}
          className="absolute inset-0 cursor-ew-resize rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
          style={{ touchAction: "pan-y" }}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            dragging.current = true;
            onScrub(true);
            const to = hourAt(e.clientX);
            setHover(to);
            onSeek(to);
          }}
          onPointerMove={(e) => {
            const to = hourAt(e.clientX);
            setHover(to);
            if (dragging.current) onSeek(to);
          }}
          onPointerUp={end}
          onPointerCancel={() => { end(); setHover(null); }}
          onPointerLeave={() => { if (!dragging.current) setHover(null); }}
          onKeyDown={(e) => {
            let to: number | null = null;
            if (e.key === "ArrowRight" || e.key === "ArrowUp") to = h + 1;
            else if (e.key === "ArrowLeft" || e.key === "ArrowDown") to = h - 1;
            else if (e.key === "PageUp") to = h + 24;
            else if (e.key === "PageDown") to = h - 24;
            else if (e.key === "Home") to = 0;
            else if (e.key === "End") to = n - 1;
            else if (e.key === " ") { e.preventDefault(); onToggle(); return; }
            if (to !== null) { e.preventDefault(); onSeek(Math.max(0, Math.min(n - 1, to))); }
          }}
        />
        {geo && tip !== null && (
          <div
            className="pointer-events-none absolute top-0 z-10 min-w-[190px] rounded-xl border border-hairline-strong bg-[#1a1c1f]/95 px-3 py-2 text-[12px] shadow-xl"
            style={{ left: Math.min(Math.max(0, geo.x(tip) + 12), width - 200) }}
            aria-hidden
          >
            <p className="mb-1 text-text-secondary">{dayName(timestamps[tip])} {clockOf(timestamps[tip])}</p>
            <p className="flex items-center justify-between gap-3 tabular">
              <span className="flex items-center gap-1.5"><span className="h-[2px] w-3 rounded-full" style={{ background: PLAN_COLORS.optimized }} /><span className="text-[14px] text-foreground">{fmt.int(after[tip])} MW</span></span>
              <span className="text-muted-foreground">with the changes</span>
            </p>
            <p className="flex items-center justify-between gap-3 tabular">
              <span className="flex items-center gap-1.5"><span className="h-[2px] w-3 rounded-full" style={{ background: PLAN_COLORS.baseline }} /><span className="text-[14px] text-foreground">{fmt.int(before[tip])} MW</span></span>
              <span className="text-muted-foreground">as it is</span>
            </p>
            <p className="mt-1 text-muted-foreground tabular">
              {Math.abs(after[tip] - before[tip]) < 0.5
                ? "No change in this hour"
                : `${fmt.int(Math.abs(after[tip] - before[tip]))} MW ${after[tip] > before[tip] ? "more" : "less"} for the zone to serve`}
            </p>
          </div>
        )}
      </div>
    </figure>
  );
}
