import { useMemo, useState } from "react";
import type { SiteData } from "@/lib/site-data";
import { CHART, SOURCES } from "@/lib/energy";
import { type Trend, pct, trendOf } from "./data";
import { AMBER, Card, Key, SURFACE, useWidth } from "./ui";

const SOLAR = SOURCES.find((s) => s.key === "solar")!.color;
const WIND = SOURCES.find((s) => s.key === "wind")!.color;

interface Row { name: string; trend: Trend }

/**
 * How the model year compares with the other years on record, per region: a line spans the
 * lowest to the highest yearly capacity factor, a dot marks each year, and the model year's dot
 * is amber. Drawn only when the site data carries the trend.
 */
export function TrendFigure({ site, names }: { site: SiteData; names: string[] }) {
  const rows: Row[] = useMemo(
    () => names.map((n) => ({ name: n, trend: trendOf(site.regions.find((r) => r.name === n)) })).filter((r): r is Row => r.trend !== null),
    [site, names],
  );
  const [hover, setHover] = useState<string | null>(null);
  const [ref, width] = useWidth<HTMLDivElement>();
  if (!rows.length) return null;

  const years = rows[0].trend.years;
  const first = years[0], last = years[years.length - 1];
  const model = site.year;
  const two = width >= 720;
  const panelW = two ? (width - 32) / 2 : width;
  const shown = rows.find((r) => r.name === hover) ?? null;

  // Where the model year sits in each region's spread, as a sentence built from the numbers.
  const within = (k: "solarCF" | "windCF") => rows.filter(({ trend }) => {
    const i = trend.years.indexOf(model);
    if (i < 0) return false;
    const v = trend[k], m = v.reduce((s, x) => s + x, 0) / v.length;
    return Math.abs(v[i] - m) <= 0.01;
  }).length;
  const sunNear = within("solarCF"), windNear = within("windCF");

  return (
    <Card labelledBy="trend-title" title={`Each year from ${first} to ${last}, by region`}>
      <p className="-mt-1 mb-4 max-w-[44rem] text-[13px] leading-5 text-text-secondary">
        {model}'s capacity factor is within one percentage point of the {first} to {last} average at {sunNear} of {rows.length} places for sun
        and {windNear} of {rows.length} for wind.
      </p>
      <div ref={ref} className={two ? "grid grid-cols-2 gap-8" : "space-y-6"}>
        {width > 0 && (["solarCF", "windCF"] as const).map((k) => (
          <Panel key={k} k={k} rows={rows} width={panelW} model={model} hover={hover} onHover={setHover} />
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
        <Key color="rgb(255 255 255 / 0.55)" kind="dot">A year from {first} to {last}</Key>
        <Key color={AMBER} kind="dot">{model}, the year the model uses</Key>
      </div>
      <p className="mt-3 min-h-10 border-t border-hairline pt-3 text-[13px] leading-5 text-text-secondary tabular" aria-live="polite">
        {shown
          ? `${shown.name}: sun ${shown.trend.years.map((y, i) => `${y} ${pct(shown.trend.solarCF[i])}`).join(", ")}; wind ${shown.trend.years.map((y, i) => `${y} ${pct(shown.trend.windCF[i])}`).join(", ")}.`
          : "Point at a row to read each year's figures."}
      </p>
    </Card>
  );
}

function Panel({ k, rows, width, model, hover, onHover }: {
  k: "solarCF" | "windCF"; rows: Row[]; width: number; model: number; hover: string | null; onHover: (n: string | null) => void;
}) {
  const color = k === "solarCF" ? SOLAR : WIND;
  const all = rows.flatMap((r) => r.trend[k]);
  const lo = Math.max(0, Math.floor(Math.min(...all) * 20) / 20), hi = Math.ceil(Math.max(...all) * 20) / 20;
  const pad = { l: 96, r: 10 };
  const ROW = 24, H = rows.length * ROW + 24;
  const x = (v: number) => pad.l + ((v - lo) / Math.max(1e-9, hi - lo)) * (width - pad.l - pad.r);
  const ticks: number[] = [];
  for (let t = lo; t <= hi + 1e-9; t += hi - lo > 0.3 ? 0.1 : 0.05) ticks.push(Math.round(t * 100) / 100);
  return (
    <div>
      <div className="mb-1 text-[13px] text-text-secondary"><Key color={color} kind="dot">{k === "solarCF" ? "Sun" : "Wind"}, yearly capacity factor</Key></div>
      <svg width={width} height={H} className="block" role="img" onPointerLeave={() => onHover(null)}
        aria-label={`${k === "solarCF" ? "Sun" : "Wind"}: yearly capacity factor by region. ${rows.map((r) => { const i = r.trend.years.indexOf(model); return `${r.name} ${i >= 0 ? pct(r.trend[k][i]) : "n/a"} in ${model}, range ${pct(Math.min(...r.trend[k]))} to ${pct(Math.max(...r.trend[k]))}`; }).join("; ")}.`}>
        {ticks.map((t) => (
          <g key={t} aria-hidden>
            <line x1={x(t)} x2={x(t)} y1={0} y2={rows.length * ROW} stroke={CHART.grid} />
            <text x={x(t)} y={H - 6} fontSize={11} fill={CHART.muted} textAnchor="middle">{Math.round(t * 100)}%</text>
          </g>
        ))}
        {rows.map((r, i) => {
          const cy = i * ROW + ROW / 2;
          const v = r.trend[k];
          const mi = r.trend.years.indexOf(model);
          const on = hover === r.name;
          return (
            <g key={r.name} onPointerEnter={() => onHover(r.name)}>
              <rect x={0} y={cy - ROW / 2} width={width} height={ROW} fill={on ? "rgb(255 255 255 / 0.05)" : "transparent"} />
              <text x={pad.l - 10} y={cy + 4} fontSize={12} fill={on ? CHART.ink : CHART.muted} textAnchor="end">{r.name.length > 13 ? `${r.name.slice(0, 12)}…` : r.name}</text>
              <line x1={x(Math.min(...v))} x2={x(Math.max(...v))} y1={cy} y2={cy} stroke={color} strokeWidth={2} strokeLinecap="round" />
              {v.map((val, j) => j === mi ? null : <circle key={j} cx={x(val)} cy={cy} r={3} fill="rgb(255 255 255 / 0.7)" stroke={SURFACE} strokeWidth={1.5} />)}
              {mi >= 0 && <circle cx={x(v[mi])} cy={cy} r={5} fill={AMBER} stroke={SURFACE} strokeWidth={2} />}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
