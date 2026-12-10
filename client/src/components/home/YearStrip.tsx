import { useMemo, useState, type ReactNode } from "react";
import type { RegionSummary } from "@/lib/site-data";
import { SOURCES } from "@/lib/energy";

const WIND = SOURCES.find((s) => s.key === "wind")!.color;
const SOLAR = SOURCES.find((s) => s.key === "solar")!.color;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_START = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

function dayLabel(day: number, year: number) {
  const d = new Date(Date.UTC(year, 0, 1 + day));
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
}

/**
 * Every day of the model year at one place: daily mean wind output above the line, sunlight below, per MW
 * installed. Brackets mark the four weeks the planner models hour by hour. The strip stretches to
 * the space it is given, so it fits short screens.
 */
export function YearStrip({ region, year, lead }: { region: RegionSummary; year: number; lead?: ReactNode }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 1000, H = 100, mid = 62;
  const n = region.daily.windCF.length;
  const bw = W / n;
  const bars = useMemo(() => {
    const max = Math.max(0.6, ...region.daily.windCF, ...region.daily.solarCF);
    return region.daily.windCF.map((w, i) => ({ w: (w / max) * (mid - 8), s: (region.daily.solarCF[i] / max) * (mid - 8) }));
  }, [region]);

  return (
    <div className="w-full">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[12px]">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
          {lead}
          <span className="inline-flex items-center gap-3 text-muted-foreground">
            <span className="text-foreground">{year}, day by day</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px]" style={{ background: WIND }} />Wind</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px]" style={{ background: SOLAR }} />Sun</span>
            <span className="hidden items-center gap-1.5 xl:inline-flex"><span className="h-2 w-3 border-x border-t border-[rgba(255,255,255,0.55)]" />Weeks the planner models</span>
          </span>
        </div>
        <div className="tabular text-text-secondary" aria-live="polite">
          {hover !== null
            ? `${dayLabel(hover, year)}: wind ${(100 * region.daily.windCF[hover]).toFixed(0)}%, sun ${(100 * region.daily.solarCF[hover]).toFixed(0)}% of rated output`
            : "Daily mean output per MW installed"}
        </div>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="block h-[clamp(44px,10vh,104px)] w-full touch-none"
        role="img"
        aria-label={`Daily wind and solar output at ${region.name} through ${year}`}
        onPointerMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          setHover(Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - r.left) / r.width) * n))));
        }}
        onPointerLeave={() => setHover(null)}
      >
        {region.weeks.map((w) => (
          <path key={w.id} d={`M${w.startDay * bw} 6 v-5 h${7 * bw} v5`} fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        ))}
        {bars.map((b, i) => (
          <g key={i} opacity={hover === null || hover === i ? 1 : 0.55}>
            <rect x={i * bw + 0.15} y={mid - b.w} width={Math.max(0.6, bw - 0.3)} height={b.w} fill={WIND} />
            <rect x={i * bw + 0.15} y={mid + 1} width={Math.max(0.6, bw - 0.3)} height={b.s} fill={SOLAR} />
          </g>
        ))}
        {hover !== null && <line x1={hover * bw + bw / 2} x2={hover * bw + bw / 2} y1={0} y2={H} stroke="rgba(255,255,255,0.7)" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
      </svg>
      <div className="relative mt-1 h-4 text-[10px] text-muted-foreground" aria-hidden>
        {MONTH_START.map((m, i) => (
          <span key={m} className="absolute top-0" style={{ left: `${(m / n) * 100}%` }}>{MONTHS[i]}</span>
        ))}
      </div>
    </div>
  );
}
