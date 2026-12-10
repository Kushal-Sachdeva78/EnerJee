// Small SVG charts drawn from the plan's own hourly rows: the side panels' week and battery charge,
// and the figures under answers. Series take their colour from SOURCES; text stays in text inks.
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { COST_PARTS, type CostBreakdown, type MentorContext } from "@shared/mentor";
import { CHART, PLAN_COLORS, SOURCES, fmt } from "@/lib/energy";
import { prefersReducedMotion } from "@/lib/motion";
import { averageDay, days, hourOf, niceCeil, stamp, weekday, type Row } from "./derive";

type SourceKey = (typeof SOURCES)[number]["key"];
export const COLOR = Object.fromEntries(SOURCES.map((s) => [s.key, s.color])) as Record<SourceKey, string>;
const LABEL = Object.fromEntries(SOURCES.map((s) => [s.key, s.label])) as Record<SourceKey, string>;
const PART_COLOR: Record<keyof CostBreakdown, string> = {
  solar: COLOR.solar, wind: COLOR.wind, battery: COLOR.batteryDischarge, grid: COLOR.grid, hydro: COLOR.hydro, backup: COLOR.backup,
};
const SURFACE = "rgb(16 18 21)";
const pt = (x: number, y: number) => `${x.toFixed(1)},${y.toFixed(1)}`;

/** A column from the baseline y0 to y1, square at the baseline and rounded at the data end. */
function column(x: number, w: number, y0: number, y1: number) {
  const h = Math.abs(y1 - y0);
  const r = Math.min(2, h / 2, w / 2);
  if (y1 < y0) return `M${x},${y0}V${y1 + r}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}V${y0}Z`;
  return `M${x},${y0}V${y1 - r}q0,${r} ${r},${r}h${w - 2 * r}q${r},0 ${r},${-r}V${y0}Z`;
}

/** A horizontal bar from x0, square at the baseline and rounded at the data end. */
function hbar(x0: number, y: number, len: number, h: number) {
  const r = Math.min(4, len / 2, h / 2);
  return `M${x0},${y}h${len - r}q${r},0 ${r},${r}v${h - 2 * r}q0,${r} ${-r},${r}h${-(len - r)}Z`;
}

/** The element's width, kept up to date. */
function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(Math.round(el.getBoundingClientRect().width));
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/**
 * A chart draws the data it has just received: a clip sweeps left to right when `key` changes (a new
 * region, week or answer), not on every slider step. Written to the element, not through state.
 */
function useReveal(key: string) {
  const ref = useRef<SVGRectElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion()) return;
    el.style.transition = "none";
    el.style.transform = "scaleX(0)";
    let b = 0;
    const a = requestAnimationFrame(() => {
      b = requestAnimationFrame(() => {
        el.style.transition = "transform 650ms cubic-bezier(0.32,0.72,0,1)";
        el.style.transform = "scaleX(1)";
      });
    });
    return () => { cancelAnimationFrame(a); cancelAnimationFrame(b); el.style.transform = "scaleX(1)"; };
  }, [key]);
  return ref;
}

function RevealClip({ id, width, height, revealKey }: { id: string; width: number; height: number; revealKey: string }) {
  const ref = useReveal(revealKey);
  return (
    <clipPath id={id}>
      <rect ref={ref} x={0} y={0} width={width} height={height} style={{ transformOrigin: "0px 0px" }} />
    </clipPath>
  );
}

export interface LegendItem { label: string; color: string; line?: boolean; faint?: boolean }

export function Legend({ items, className }: { items: LegendItem[]; className?: string }) {
  return (
    <ul className={`flex flex-wrap gap-x-3 gap-y-1 text-[12px] leading-4 text-text-secondary ${className ?? ""}`} aria-label="Legend">
      {items.map((it) => (
        <li key={it.label} className="flex items-center gap-1.5">
          {it.line
            ? <span className="inline-block h-[2px] w-3 rounded-full" style={{ background: it.color }} aria-hidden />
            : <span className="inline-block h-2 w-2 rounded-[2px]" style={{ background: it.color, opacity: it.faint ? 0.5 : 1 }} aria-hidden />}
          {it.label}
        </li>
      ))}
    </ul>
  );
}

function Readout({ children, lines = 2 }: { children: ReactNode; lines?: 1 | 2 }) {
  return <p className={`${lines === 1 ? "min-h-[23px]" : "min-h-[40px]"} pt-1.5 text-[12px] leading-[17px] text-muted-foreground tabular`} aria-live="off">{children}</p>;
}

// ---- Side panel: the week hour by hour ---------------------------------------------------------------

/** The week's supply stacked by source (charging below zero) with demand as a line. */
export function WeekDispatch({ rows, revealKey, id }: { rows: Row[]; revealKey: string; id: string }) {
  const [box, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const H = 112, L = 38, R = 4, T = 6, B = 18;
  const n = rows.length;
  const model = useMemo(() => {
    const supply = rows.map((r) => SOURCES.reduce((s, src) => s + (r[src.key] as number), 0));
    const top = niceCeil(Math.max(1, ...supply, ...rows.map((r) => r.demand)));
    const maxCharge = Math.max(0, ...rows.map((r) => r.batteryCharge));
    const bottom = maxCharge > top * 0.02 ? -niceCeil(maxCharge) : 0;
    return { top, bottom };
  }, [rows]);
  const pw = Math.max(10, W - L - R), ph = H - T - B;
  const x = (i: number) => L + (n > 1 ? (i / (n - 1)) * pw : 0);
  const y = (v: number) => T + ((model.top - v) / (model.top - model.bottom)) * ph;
  const area = (lo: number[], hi: number[]) =>
    `M${hi.map((v, i) => pt(x(i), y(v))).join("L")}L${lo.map((v, i) => pt(x(i), y(v))).reverse().join("L")}Z`;

  const cum = new Array(n).fill(0);
  const layers = SOURCES.map((s) => {
    const lo = cum.slice();
    rows.forEach((r, i) => { cum[i] += r[s.key] as number; });
    return { key: s.key, label: s.label, color: s.color, any: rows.some((r) => (r[s.key] as number) > 0.5), d: area(lo, cum.slice()) };
  });
  const charging = rows.some((r) => r.batteryCharge > 0.5);
  const chargeD = area(new Array(n).fill(0), rows.map((r) => -r.batteryCharge));
  const demandD = `M${rows.map((r, i) => pt(x(i), y(r.demand))).join("L")}`;
  const dayStarts = rows.map((r, i) => (hourOf(r.timestamp) === 0 ? i : -1)).filter((i) => i >= 0);
  const peak = rows.reduce((bi, r, i) => (r.demand > rows[bi].demand ? i : bi), 0);
  const row = hover !== null ? rows[hover] : null;

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const r = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left) / Math.max(1, r.width)) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };

  const legend: LegendItem[] = [
    ...layers.filter((l) => l.any).map((l) => ({ label: l.label, color: l.color })),
    ...(charging ? [{ label: "Charging", color: COLOR.batteryDischarge, faint: true }] : []),
    { label: "Demand", color: CHART.ink, line: true },
  ];
  const total = rows.length ? rows.reduce((s, r) => s + r.demand, 0) : 0;

  return (
    <div>
      <div ref={box} className="w-full">
        {W > 0 && (
          <svg width={W} height={H} role="img"
            aria-label={`Hourly supply over the week by source, with demand as a line; demand peaks at ${fmt.mw(rows[peak]?.demand ?? 0)} on ${rows[peak] ? stamp(rows[peak].timestamp) : ""}, ${fmt.int(total / 1000)} GWh in the week.`}>
            <defs><RevealClip id={id} width={W} height={H} revealKey={revealKey} /></defs>
            {[model.top, model.top / 2].map((v) => (
              <g key={v}>
                <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={CHART.grid} strokeWidth={1} />
                <text x={L - 6} y={y(v) + 3.5} textAnchor="end" fontSize={10.5} fill={CHART.muted}>{fmt.int(v)}</text>
              </g>
            ))}
            {model.bottom < 0 && (
              <text x={L - 6} y={y(model.bottom) + 3.5} textAnchor="end" fontSize={10.5} fill={CHART.muted}>{fmt.int(model.bottom)}</text>
            )}
            <g clipPath={`url(#${id})`}>
              {layers.map((l) => l.any && <path key={l.key} d={l.d} fill={l.color} fillOpacity={0.88} stroke={SURFACE} strokeWidth={0.6} />)}
              {charging && <path d={chargeD} fill={COLOR.batteryDischarge} fillOpacity={0.42} />}
              <path d={demandD} fill="none" stroke={CHART.ink} strokeWidth={1.5} strokeLinejoin="round" />
            </g>
            <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} stroke={CHART.zero} strokeWidth={1} />
            <text x={L - 6} y={y(0) + 3.5} textAnchor="end" fontSize={10.5} fill={CHART.muted}>0</text>
            {dayStarts.map((i) => (
              <text key={i} x={x(Math.min(n - 1, i + 11.5))} y={H - 4} textAnchor="middle" fontSize={10.5} fill={CHART.muted}>{weekday(rows[i].timestamp)}</text>
            ))}
            {row && <line x1={x(hover!)} x2={x(hover!)} y1={T} y2={T + ph} stroke={CHART.ink} strokeOpacity={0.45} strokeWidth={1} />}
            <rect x={L} y={T} width={pw} height={ph} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
          </svg>
        )}
      </div>
      <Readout>
        {row ? (
          <>
            <span className="text-foreground">{stamp(row.timestamp)}</span>: demand {fmt.mw(row.demand)}
            {SOURCES.filter((s) => (row[s.key] as number) > 0.5).map((s) => `; ${LABEL[s.key].toLowerCase()} ${fmt.mw(row[s.key] as number)}`).join("")}
            {row.batteryCharge > 0.5 ? `; charging ${fmt.mw(row.batteryCharge)}` : ""}
          </>
        ) : rows[peak] ? (
          <>MW, local solar time. Peak demand {fmt.mw(rows[peak].demand)}, {stamp(rows[peak].timestamp)}.</>
        ) : null}
      </Readout>
      <Legend items={legend} className="mt-1" />
    </div>
  );
}

// ---- Side panel: the battery's state of charge, day by hour ----------------------------------------------

/** Each day of the week as a row of 24 hours, shaded by how full the battery is. */
export function SocStrip({ rows, capacity, revealKey, id }: { rows: Row[]; capacity: number; revealKey: string; id: string }) {
  const [box, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<Row | null>(null);
  const ds = useMemo(() => days(rows), [rows]);
  const L = 30, cellH = 12, gap = 2, top = 0, axis = 14;
  const H = top + ds.length * (cellH + gap) + axis;
  const cw = Math.max(1, (W - L) / 24);
  const frac = (r: Row) => (capacity > 0 ? Math.max(0, Math.min(1, r.soc / capacity)) : 0);
  const fill = (f: number) => `rgb(152 135 239 / ${(0.08 + 0.92 * f).toFixed(3)})`;
  const max = rows.reduce((m, r) => Math.max(m, frac(r)), 0);
  const fullAt = rows.find((r) => frac(r) >= max - 1e-6);

  return (
    <div>
      <div ref={box} className="w-full">
        {W > 0 && (
          <svg width={W} height={H} role="img"
            aria-label={`Battery state of charge for each hour of the week; it is fullest, ${Math.round(max * 100)}%, on ${fullAt ? stamp(fullAt.timestamp) : ""}.`}
            onPointerLeave={() => setHover(null)}>
            <defs><RevealClip id={id} width={W} height={H} revealKey={revealKey} /></defs>
            <g clipPath={`url(#${id})`}>
              {ds.map((d, di) => d.rows.map((r) => {
                const h = hourOf(r.timestamp);
                return (
                  <rect key={r.timestamp} x={L + h * cw + 1} y={top + di * (cellH + gap)} width={Math.max(1, cw - 2)} height={cellH} rx={2}
                    fill={fill(frac(r))} stroke={hover === r ? CHART.ink : "none"} strokeWidth={1}
                    onPointerEnter={() => setHover(r)} />
                );
              }))}
            </g>
            {ds.map((d, di) => (
              <text key={d.label + di} x={0} y={top + di * (cellH + gap) + cellH - 2} fontSize={10.5} fill={CHART.muted}>{d.label}</text>
            ))}
            {[0, 6, 12, 18].map((h) => (
              <text key={h} x={L + h * cw + 1} y={H - 2} fontSize={10.5} fill={CHART.muted}>{String(h).padStart(2, "0")}:00</text>
            ))}
          </svg>
        )}
      </div>
      <Readout lines={1}>
        {hover ? (
          <><span className="text-foreground">{stamp(hover.timestamp)}</span>: {Math.round(frac(hover) * 100)}% full, {fmt.mwh(hover.soc)}</>
        ) : (
          <span className="flex items-center gap-2">
            Empty
            <span className="inline-block h-2 w-20 rounded-full" style={{ background: `linear-gradient(90deg, ${fill(0)}, ${fill(1)})` }} aria-hidden />
            Full, of {fmt.mwh(capacity)}
          </span>
        )}
      </Readout>
    </div>
  );
}

// ---- Under answers ------------------------------------------------------------------------------------

function FigureFrame({ title, legend, children, readout }: { title: string; legend?: LegendItem[]; children: ReactNode; readout?: ReactNode }) {
  return (
    <figure className="rounded-[18px] border border-hairline bg-[rgb(0_0_0/0.16)] px-4 pb-2 pt-3">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="text-[13px] text-text-secondary">{title}</span>
        {legend && <Legend items={legend} />}
      </figcaption>
      <div className="mt-2">{children}</div>
      {readout !== undefined && <Readout>{readout}</Readout>}
    </figure>
  );
}

const sumParts = (b: CostBreakdown) => Object.values(b).reduce((s, v) => s + v, 0);

/** The year's cost of both plans, split by what the money pays for, on one scale. */
export function CostSplit({ ctx, revealKey }: { ctx: MentorContext; revealKey: string }) {
  const [box, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<{ plan: string; key: keyof CostBreakdown } | null>(null);
  const o = ctx.costBreakdown!, b = ctx.baselineCostBreakdown!;
  const plans = [{ label: "Optimised", data: o }, { label: "Rule of thumb", data: b }];
  const max = Math.max(sumParts(o), sumParts(b), 1);
  const labelW = 92, valueW = 96, barH = 20, rowGap = 12;
  const bw = Math.max(10, W - labelW - valueW);
  const H = plans.length * (barH + rowGap);
  const parts = COST_PARTS.filter((p) => o[p.key] > 0.05 || b[p.key] > 0.05);
  const id = `cost-${revealKey.replace(/\W/g, "")}`;
  const hovered = hover && plans.find((p) => p.label === hover.plan);
  return (
    <FigureFrame title="Cost a year, ₹ crore, by what it pays for"
      legend={parts.map((p) => ({ label: p.short, color: PART_COLOR[p.key] }))}
      readout={hovered && hover
        ? `${hover.plan}: ${COST_PARTS.find((p) => p.key === hover.key)!.short.toLowerCase()} ₹${fmt.int(hovered.data[hover.key])} crore a year, ${fmt.one((100 * hovered.data[hover.key]) / sumParts(hovered.data))}% of its cost`
        : `Optimised ₹${fmt.int(sumParts(o))} crore a year; rule of thumb ₹${fmt.int(sumParts(b))} crore.`}>
      <div ref={box} className="w-full">
        {W > 0 && (
          <svg width={W} height={H} role="img" aria-label={`Cost a year: optimised plan ₹${fmt.int(sumParts(o))} crore, rule of thumb ₹${fmt.int(sumParts(b))} crore, split into ${parts.map((p) => p.short.toLowerCase()).join(", ")}.`}
            onPointerLeave={() => setHover(null)}>
            <defs><RevealClip id={id} width={W} height={H} revealKey={revealKey} /></defs>
            {plans.map((p, pi) => {
              let x0 = labelW;
              const yy = pi * (barH + rowGap) + 2;
              return (
                <g key={p.label}>
                  <text x={0} y={yy + barH / 2 + 4} fontSize={12} fill={CHART.ink}>{p.label}</text>
                  <g clipPath={`url(#${id})`}>
                    {parts.map((part) => {
                      const w = (p.data[part.key] / max) * bw;
                      const x = x0;
                      x0 += w;
                      if (w < 0.5) return null;
                      const on = hover?.plan === p.label && hover.key === part.key;
                      return (
                        <rect key={part.key} x={x} y={yy} width={Math.max(0.5, w - 2)} height={barH} rx={3}
                          fill={PART_COLOR[part.key]} fillOpacity={hover && !on ? 0.55 : 0.95}
                          onPointerEnter={() => setHover({ plan: p.label, key: part.key })} />
                      );
                    })}
                  </g>
                  <text x={labelW + (sumParts(p.data) / max) * bw + 8} y={yy + barH / 2 + 4} fontSize={12} fill={CHART.ink} className="tabular">
                    ₹{fmt.int(sumParts(p.data))}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </div>
    </FigureFrame>
  );
}

/** The average modelled day: when solar and wind arrive against demand. */
export function MixDay({ rows, revealKey }: { rows: Row[]; revealKey: string }) {
  const [box, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const solar = useMemo(() => averageDay(rows, (r) => r.solar), [rows]);
  const wind = useMemo(() => averageDay(rows, (r) => r.wind), [rows]);
  const demand = useMemo(() => averageDay(rows, (r) => r.demand), [rows]);
  const H = 130, L = 38, R = 6, T = 6, B = 18;
  const top = niceCeil(Math.max(1, ...solar, ...wind, ...demand));
  const pw = Math.max(10, W - L - R), ph = H - T - B;
  const x = (h: number) => L + (h / 23) * pw;
  const y = (v: number) => T + ((top - v) / top) * ph;
  const line = (vs: number[]) => `M${vs.map((v, h) => pt(x(h), y(v))).join("L")}`;
  const id = `mix-${revealKey.replace(/\W/g, "")}`;
  const series = [
    { label: "Solar used", color: COLOR.solar, vs: solar },
    { label: "Wind used", color: COLOR.wind, vs: wind },
  ].filter((s) => s.vs.some((v) => v > 0.5));
  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const r = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    setHover(Math.max(0, Math.min(23, Math.round(((e.clientX - r.left) / Math.max(1, r.width)) * 23))));
  };
  return (
    <FigureFrame title="Average modelled day, MW (local solar time)"
      legend={[...series.map((s) => ({ label: s.label, color: s.color, line: true })), { label: "Demand", color: CHART.ink, line: true }]}
      readout={hover !== null
        ? `${String(hover).padStart(2, "0")}:00: solar ${fmt.mw(solar[hover])}, wind ${fmt.mw(wind[hover])}, demand ${fmt.mw(demand[hover])}`
        : `Solar used peaks at ${fmt.mw(Math.max(...solar))} around ${String(solar.indexOf(Math.max(...solar))).padStart(2, "0")}:00; wind used averages ${fmt.mw(wind.reduce((a, v) => a + v, 0) / 24)}.`}>
      <div ref={box} className="w-full">
        {W > 0 && (
          <svg width={W} height={H} role="img"
            aria-label={`Average modelled day: solar used peaks at ${fmt.mw(Math.max(...solar))}, wind used ranges from ${fmt.mw(Math.min(...wind))} to ${fmt.mw(Math.max(...wind))}, demand peaks at ${fmt.mw(Math.max(...demand))}.`}>
            <defs><RevealClip id={id} width={W} height={H} revealKey={revealKey} /></defs>
            {[top, top / 2, 0].map((v) => (
              <g key={v}>
                <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={v === 0 ? CHART.zero : CHART.grid} strokeWidth={1} />
                <text x={L - 6} y={y(v) + 3.5} textAnchor="end" fontSize={10.5} fill={CHART.muted}>{fmt.int(v)}</text>
              </g>
            ))}
            {[0, 6, 12, 18, 23].map((h) => (
              <text key={h} x={x(h)} y={H - 4} textAnchor="middle" fontSize={10.5} fill={CHART.muted}>{String(h).padStart(2, "0")}:00</text>
            ))}
            <g clipPath={`url(#${id})`}>
              {series.map((s) => <path key={s.label} d={line(s.vs)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />)}
              <path d={line(demand)} fill="none" stroke={CHART.ink} strokeWidth={1.5} strokeLinejoin="round" />
            </g>
            {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={T + ph} stroke={CHART.ink} strokeOpacity={0.45} />}
            <rect x={L} y={T} width={pw} height={ph} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
          </svg>
        )}
      </div>
    </FigureFrame>
  );
}

/** The average modelled day of the battery: giving back above the line, charging below. */
export function BatteryDay({ rows, revealKey }: { rows: Row[]; revealKey: string }) {
  const [box, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const out = useMemo(() => averageDay(rows, (r) => r.batteryDischarge), [rows]);
  const inn = useMemo(() => averageDay(rows, (r) => r.batteryCharge), [rows]);
  const H = 132, L = 38, R = 4, T = 6, B = 18;
  const up = niceCeil(Math.max(1, ...out)), down = niceCeil(Math.max(1, ...inn));
  const pw = Math.max(10, W - L - R), ph = H - T - B;
  const slot = pw / 24, bw = Math.min(16, slot - 3);
  const y = (v: number) => T + ((up - v) / (up + down)) * ph;
  const id = `bat-${revealKey.replace(/\W/g, "")}`;
  const peakOut = out.indexOf(Math.max(...out)), peakIn = inn.indexOf(Math.max(...inn));
  return (
    <FigureFrame title="Battery on the average modelled day, MW"
      legend={[{ label: "Giving back", color: COLOR.batteryDischarge }, { label: "Charging", color: COLOR.batteryDischarge, faint: true }]}
      readout={hover !== null
        ? `${String(hover).padStart(2, "0")}:00: giving back ${fmt.mw(out[hover])}, charging ${fmt.mw(inn[hover])}`
        : `Charging peaks around ${String(peakIn).padStart(2, "0")}:00; giving back peaks around ${String(peakOut).padStart(2, "0")}:00.`}>
      <div ref={box} className="w-full">
        {W > 0 && (
          <svg width={W} height={H} role="img"
            aria-label={`Battery on the average modelled day: charging peaks at ${String(peakIn).padStart(2, "0")}:00 at ${fmt.mw(inn[peakIn])}; giving back peaks at ${String(peakOut).padStart(2, "0")}:00 at ${fmt.mw(out[peakOut])}.`}
            onPointerLeave={() => setHover(null)}>
            <defs><RevealClip id={id} width={W} height={H} revealKey={revealKey} /></defs>
            {[up, -down].map((v) => (
              <g key={v}>
                <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={CHART.grid} strokeWidth={1} />
                <text x={L - 6} y={y(v) + 3.5} textAnchor="end" fontSize={10.5} fill={CHART.muted}>{fmt.int(v)}</text>
              </g>
            ))}
            <g clipPath={`url(#${id})`}>
              {out.map((v, h) => {
                const xx = L + h * slot + (slot - bw) / 2;
                const dim = hover !== null && hover !== h;
                return (
                  <g key={h} opacity={dim ? 0.55 : 1}>
                    {v > 0.5 && <path d={column(xx, bw, y(0), y(v))} fill={COLOR.batteryDischarge} />}
                    {inn[h] > 0.5 && <path d={column(xx, bw, y(0), y(-inn[h]))} fill={COLOR.batteryDischarge} fillOpacity={0.45} />}
                    <rect x={L + h * slot} y={T} width={slot} height={ph} fill="transparent" onPointerEnter={() => setHover(h)} />
                  </g>
                );
              })}
            </g>
            <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} stroke={CHART.zero} strokeWidth={1} />
            <text x={L - 6} y={y(0) + 3.5} textAnchor="end" fontSize={10.5} fill={CHART.muted}>0</text>
            {[0, 6, 12, 18].map((h) => (
              <text key={h} x={L + h * slot + slot / 2} y={H - 4} textAnchor="middle" fontSize={10.5} fill={CHART.muted}>{String(h).padStart(2, "0")}:00</text>
            ))}
          </svg>
        )}
      </div>
    </FigureFrame>
  );
}

/** Every modelled hour's import, largest first, against the connection limit. */
export function GridDuration({ rows, limit, revealKey }: { rows: Row[]; limit: number; revealKey: string }) {
  const [box, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const sorted = useMemo(() => rows.map((r) => r.grid).sort((a, b) => b - a), [rows]);
  const n = sorted.length;
  const H = 124, L = 42, R = 6, T = 8, B = 18;
  const top = niceCeil(Math.max(limit, ...sorted, 1));
  const pw = Math.max(10, W - L - R), ph = H - T - B;
  const x = (i: number) => L + (n > 1 ? (i / (n - 1)) * pw : 0);
  const y = (v: number) => T + ((top - v) / top) * ph;
  const lineD = `M${sorted.map((v, i) => pt(x(i), y(v))).join("L")}`;
  const areaD = `${lineD}L${pt(x(n - 1), y(0))}L${pt(x(0), y(0))}Z`;
  const id = `grid-${revealKey.replace(/\W/g, "")}`;
  const share = (i: number) => Math.round(((i + 1) / n) * 100);
  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const r = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / Math.max(1, r.width)) * (n - 1)))));
  };
  const atLimit = sorted.filter((v) => v >= limit - Math.max(0.5, limit * 1e-3)).length;
  return (
    <FigureFrame title="Imports in every modelled hour, largest first, MW"
      readout={hover !== null
        ? `In ${share(hover)}% of modelled hours imports are ${fmt.mw(sorted[hover])} or more.`
        : `At the limit in ${Math.round((100 * atLimit) / Math.max(1, n))}% of modelled hours; none in ${Math.round((100 * sorted.filter((v) => v < 0.5).length) / Math.max(1, n))}%.`}>
      <div ref={box} className="w-full">
        {W > 0 && (
          <svg width={W} height={H} role="img"
            aria-label={`Import duration curve: imports reach the ${fmt.mw(limit)} limit in ${Math.round((100 * atLimit) / Math.max(1, n))}% of modelled hours and are zero in ${Math.round((100 * sorted.filter((v) => v < 0.5).length) / Math.max(1, n))}%.`}>
            <defs><RevealClip id={id} width={W} height={H} revealKey={revealKey} /></defs>
            {[top / 2, 0].map((v) => (
              <g key={v}>
                <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={v === 0 ? CHART.zero : CHART.grid} strokeWidth={1} />
                <text x={L - 6} y={y(v) + 3.5} textAnchor="end" fontSize={10.5} fill={CHART.muted}>{fmt.int(v)}</text>
              </g>
            ))}
            <line x1={L} x2={W - R} y1={y(limit)} y2={y(limit)} stroke={CHART.ink} strokeOpacity={0.55} strokeWidth={1} />
            <text x={W - R} y={y(limit) - 4} textAnchor="end" fontSize={10.5} fill={CHART.ink}>Connection limit {fmt.mw(limit)}</text>
            <text x={L - 6} y={y(limit) + 3.5} textAnchor="end" fontSize={10.5} fill={CHART.muted}>{fmt.int(limit)}</text>
            <g clipPath={`url(#${id})`}>
              <path d={areaD} fill={COLOR.grid} fillOpacity={0.12} />
              <path d={lineD} fill="none" stroke={COLOR.grid} strokeWidth={2} strokeLinejoin="round" />
            </g>
            {[0, 50, 100].map((p) => (
              <text key={p} x={L + (p / 100) * pw} y={H - 4} textAnchor={p === 0 ? "start" : p === 100 ? "end" : "middle"} fontSize={10.5} fill={CHART.muted}>{p}% of hours</text>
            ))}
            {hover !== null && <circle cx={x(hover)} cy={y(sorted[hover])} r={4} fill={COLOR.grid} stroke={SURFACE} strokeWidth={2} />}
            <rect x={L} y={T} width={pw} height={ph} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
          </svg>
        )}
      </div>
    </FigureFrame>
  );
}

/** Share of possible solar and wind output left unused in each modelled week; the worst in amber. */
export function CurtailmentWeeks({ weekly, revealKey }: { weekly: NonNullable<MentorContext["weekly"]>; revealKey: string }) {
  const [box, W] = useWidth<HTMLDivElement>();
  const labelW = 104, barH = 14, gap = 10, valueW = 52;
  const H = weekly.length * (barH + gap);
  const max = Math.max(1, ...weekly.map((w) => w.curtailmentPct));
  const worst = weekly.reduce((bi, w, i) => (w.curtailmentPct > weekly[bi].curtailmentPct ? i : bi), 0);
  const bw = Math.max(10, W - labelW - valueW);
  const id = `curt-${revealKey.replace(/\W/g, "")}`;
  return (
    <FigureFrame title="Share of possible solar and wind output not used, by modelled week">
      <div ref={box} className="w-full">
        {W > 0 && (
          <svg width={W} height={H} role="img" aria-label={`Curtailment by week: ${weekly.map((w) => `${w.label.split(" (")[0]} ${fmt.one(w.curtailmentPct)}%`).join(", ")}.`}>
            <defs><RevealClip id={id} width={W} height={H} revealKey={revealKey} /></defs>
            {weekly.map((w, i) => {
              const yy = i * (barH + gap) + 2;
              const len = (w.curtailmentPct / max) * bw;
              return (
                <g key={w.label}>
                  <text x={0} y={yy + barH - 3} fontSize={12} fill={CHART.ink}>{w.label.split(" (")[0]}</text>
                  <g clipPath={`url(#${id})`}>
                    {len >= 1 && <path d={hbar(labelW, yy, len, barH)} fill={i === worst ? PLAN_COLORS.optimized : PLAN_COLORS.baseline} />}
                  </g>
                  <text x={labelW + Math.max(0, len) + 6} y={yy + barH - 3} fontSize={12} fill={CHART.ink} className="tabular">{fmt.one(w.curtailmentPct)}%</text>
                </g>
              );
            })}
          </svg>
        )}
      </div>
    </FigureFrame>
  );
}
