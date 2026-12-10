import { useEffect, useMemo, useRef, useState } from "react";
import type { Carpet, RegionSummary, WindRose } from "@/lib/site-data";
import { FluidTabs } from "@/components/fluid-tabs";
import { CHART, SOURCES } from "@/lib/energy";

const SOLAR = SOURCES.find((s) => s.key === "solar")!.color;
const WIND = SOURCES.find((s) => s.key === "wind")!.color;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_START = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

const cache = new Map<string, Promise<Carpet | null>>();
function loadCarpet(region: string): Promise<Carpet | null> {
  const key = region.toLowerCase();
  let p = cache.get(key);
  if (!p) {
    p = fetch(`${import.meta.env.BASE_URL}data/site/carpet/${key}.json`).then((r) => (r.ok ? (r.json() as Promise<Carpet>) : null)).catch(() => null);
    cache.set(key, p);
  }
  return p;
}

const cell = (grid: string[], d: number, h: number) => parseInt(grid[d].slice(2 * h, 2 * h + 2), 16);

/** Mixes the panel colour toward the series colour: one hue, dark to light, for magnitude. */
function ramp(hex: string, t: number) {
  const c = (i: number) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
  const base = [23, 25, 28];
  const k = Math.max(0, Math.min(1, t));
  return [0, 1, 2].map((i) => Math.round(base[i] + (c(i) - base[i]) * (0.12 + 0.88 * k)));
}

/**
 * A carpet plot: every hour of the year as one cell, days across and hours down, so the season and
 * the daily rhythm read at a glance. Drawn on a canvas (8,760 cells), with a hover readout.
 */
function CarpetPlot({ grid, year, color, label, unit = "%" }: { grid: string[]; year: number; color: string; label: string; unit?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState<{ d: number; h: number } | null>(null);
  const days = grid.length;
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = days;
    c.height = 24;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const img = ctx.createImageData(days, 24);
    for (let d = 0; d < days; d++) {
      for (let h = 0; h < 24; h++) {
        const [r, g, b] = ramp(color, cell(grid, d, h) / 100);
        const i = (h * days + d) * 4;
        img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [grid, days, color]);

  const date = (d: number) => new Date(Date.UTC(year, 0, 1 + d)).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  return (
    <figure className="min-w-0">
      <figcaption className="mb-2 flex flex-wrap items-baseline justify-between gap-2 text-[12.5px]">
        <span className="text-foreground">{label}</span>
        <span className="text-text-secondary tabular" aria-live="polite">
          {hover ? `${date(hover.d)}, ${String(hover.h).padStart(2, "0")}:00: ${cell(grid, hover.d, hover.h)}${unit} of rated output` : "Point at an hour"}
        </span>
      </figcaption>
      <div className="grid grid-cols-[28px_minmax(0,1fr)] gap-x-2">
        <div className="relative text-[10px] text-muted-foreground" aria-hidden>
          {[0, 6, 12, 18].map((h) => <span key={h} className="absolute right-0" style={{ top: `${(h / 24) * 100}%` }}>{String(h).padStart(2, "0")}h</span>)}
        </div>
        <canvas
          ref={ref}
          className="block h-[132px] w-full cursor-crosshair rounded-[6px] [image-rendering:pixelated]"
          role="img"
          aria-label={`${label}: every hour of ${year}, days left to right and hours of the day top to bottom`}
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const d = Math.max(0, Math.min(days - 1, Math.floor(((e.clientX - r.left) / r.width) * days)));
            const h = Math.max(0, Math.min(23, Math.floor(((e.clientY - r.top) / r.height) * 24)));
            setHover({ d, h });
          }}
          onPointerLeave={() => setHover(null)}
        />
        <div />
        <div className="relative mt-1 h-4 text-[10px] text-muted-foreground" aria-hidden>
          {MONTH_START.map((m, i) => <span key={m} className="absolute" style={{ left: `${(m / days) * 100}%` }}>{MONTHS[i]}</span>)}
        </div>
      </div>
    </figure>
  );
}

/** Where the wind came from: 16 compass sectors, by hours or by the energy a turbine would have made. */
function WindRoseFigure({ rose }: { rose: WindRose }) {
  const [mode, setMode] = useState<"hours" | "output">("output");
  const vals = mode === "hours" ? rose.hourShare : rose.outputShare;
  const max = Math.max(...vals, 0.01);
  const R = 96, cx = 120, cy = 120;
  const n = rose.sectors.length;
  const wedge = (i: number, v: number) => {
    const a0 = ((i - 0.42) / n) * 2 * Math.PI - Math.PI / 2;
    const a1 = ((i + 0.42) / n) * 2 * Math.PI - Math.PI / 2;
    const r = 6 + (v / max) * (R - 6);
    const p = (a: number, rr: number) => `${(cx + rr * Math.cos(a)).toFixed(1)},${(cy + rr * Math.sin(a)).toFixed(1)}`;
    return `M${p(a0, 6)} L${p(a0, r)} A${r},${r} 0 0 1 ${p(a1, r)} L${p(a1, 6)} A6,6 0 0 0 ${p(a0, 6)} Z`;
  };
  const top = vals.indexOf(Math.max(...vals));
  return (
    <figure className="min-w-0">
      <figcaption className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
        <span className="text-foreground">Where the wind came from</span>
        <FluidTabs size="sm" label="Wind rose measure" value={mode} onChange={(v) => setMode(v as "hours" | "output")}
          tabs={[{ id: "output", label: "Energy" }, { id: "hours", label: "Hours" }]} />
      </figcaption>
      <svg viewBox="0 0 240 240" className="mx-auto block h-auto w-full max-w-[260px]" role="img"
        aria-label={`Wind rose: most ${mode === "hours" ? "hours" : "wind energy"} came from the ${rose.sectors[top]}, ${Math.round(100 * vals[top])}%`}>
        {[0.33, 0.66, 1].map((f) => <circle key={f} cx={cx} cy={cy} r={6 + f * (R - 6)} fill="none" stroke={CHART.grid} />)}
        {rose.sectors.map((s, i) => (
          <path key={s} d={wedge(i, vals[i])} fill={WIND} fillOpacity={i === top ? 0.95 : 0.6}>
            <title>{`${s}: ${Math.round(100 * vals[i])}% of ${mode === "hours" ? "hours" : "energy"}, mean ${rose.meanSpeedMS[i].toFixed(1)} m/s`}</title>
          </path>
        ))}
        {["N", "E", "S", "W"].map((l, i) => {
          const a = (i / 4) * 2 * Math.PI - Math.PI / 2;
          return <text key={l} x={cx + (R + 14) * Math.cos(a)} y={cy + (R + 14) * Math.sin(a) + 4} fontSize={11} fill={CHART.muted} textAnchor="middle">{l}</text>;
        })}
      </svg>
      <p className="mt-1 text-center text-[12px] text-text-secondary tabular">
        Most {mode === "hours" ? "hours" : "of the energy"} from the {rose.sectors[top]} ({Math.round(100 * vals[top])}%)
      </p>
    </figure>
  );
}

/** The region's whole model year, hour by hour: sun and wind carpets and the wind rose. */
export default function RegionData({ region, year }: { region: RegionSummary; year: number }) {
  const [carpet, setCarpet] = useState<Carpet | null>(null);
  useEffect(() => {
    let live = true;
    setCarpet(null);
    loadCarpet(region.name).then((c) => { if (live) setCarpet(c); });
    return () => { live = false; };
  }, [region.name]);
  const hasRose = !!region.windRose;
  const ok = useMemo(() => carpet && carpet.solarPct?.length && carpet.windPct?.length, [carpet]);
  if (!ok && !hasRose) return null;
  return (
    <section aria-labelledby="region-data-title" className="min-w-0">
      <h2 id="region-data-title" className="text-[17px]">{region.name} in {year}, every hour</h2>
      <p className="text-[13px] text-muted-foreground">What one MW of panels or turbines would have made in each of the year's {carpet ? (carpet.days * 24).toLocaleString("en-IN") : "8,760"} hours, from NASA POWER weather.</p>
      <div className="mt-4 grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_240px]">
        {ok && carpet && <CarpetPlot grid={carpet.solarPct} year={carpet.year} color={SOLAR} label="Sun: solar output per MW" />}
        {ok && carpet && <CarpetPlot grid={carpet.windPct} year={carpet.year} color={WIND} label="Wind: turbine output per MW" />}
        {region.windRose && <WindRoseFigure rose={region.windRose} />}
      </div>
    </section>
  );
}
