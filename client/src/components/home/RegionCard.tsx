import { Link } from "wouter";
import type { RegionSummary } from "@/lib/site-data";
import { Capsule } from "@/components/ui/capsule";
import { SOURCES, fmt } from "@/lib/energy";
import { cn } from "@/lib/utils";

const WIND = SOURCES.find((s) => s.key === "wind")!.color;
const SOLAR = SOURCES.find((s) => s.key === "solar")!.color;

function coord(v: number, pos: string, neg: string) {
  return `${Math.abs(v).toFixed(2)}° ${v >= 0 ? pos : neg}`;
}

type Trend = { years: number[]; solarCF: number[]; windCF: number[] };

/** Five years of wind and sun at the place, so one year can be read against its neighbours. */
function TrendLines({ trend }: { trend: Trend }) {
  const W = 260, H = 64, pad = { l: 4, r: 4, t: 8, b: 16 };
  const all = [...trend.solarCF, ...trend.windCF];
  const max = Math.max(...all) * 1.1, min = Math.min(...all) * 0.85;
  const x = (i: number) => pad.l + (i / Math.max(1, trend.years.length - 1)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + ((max - v) / (max - min)) * (H - pad.t - pad.b);
  const line = (vals: number[]) => vals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img"
      aria-label={`Wind ${trend.windCF.map((v) => `${Math.round(100 * v)}%`).join(", ")} and sun ${trend.solarCF.map((v) => `${Math.round(100 * v)}%`).join(", ")} from ${trend.years[0]} to ${trend.years[trend.years.length - 1]}`}>
      <path d={line(trend.windCF)} fill="none" stroke={WIND} strokeWidth={2} />
      <path d={line(trend.solarCF)} fill="none" stroke={SOLAR} strokeWidth={2} />
      {trend.years.map((yr, i) => (
        <g key={yr}>
          <circle cx={x(i)} cy={y(trend.windCF[i])} r={2.5} fill={WIND} />
          <circle cx={x(i)} cy={y(trend.solarCF[i])} r={2.5} fill={SOLAR} />
          <text x={x(i)} y={H - 3} fontSize={9} fill="#8b9197" textAnchor={i === 0 ? "start" : i === trend.years.length - 1 ? "end" : "middle"}>{yr}</text>
        </g>
      ))}
    </svg>
  );
}

/** A slim card for the side of the map: one place's weather and its plan, in capsules. */
export function RegionCard({ region, year, className }: { region: RegionSummary; year?: number; className?: string }) {
  const opt = region.plan.optimized;
  const trend = (region as RegionSummary & { trend?: Trend }).trend;
  return (
    <div className={cn("glass w-[320px] overflow-hidden p-4", className)}>
      <div className="flex items-start justify-between gap-3 px-1">
        <div>
          <h2 className="text-[19px] font-light leading-6 tracking-[-0.01em]">{region.name}, {region.state}</h2>
          <p className="text-[11.5px] text-muted-foreground tabular">{coord(region.lat, "N", "S")}, {coord(region.lon, "E", "W")}</p>
        </div>
        {year && <span className="mt-0.5 rounded-full border border-hairline-strong px-2 py-0.5 text-[11px] text-text-secondary">{year}</span>}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Capsule size="sm" tone="wind" value={(100 * region.annualCF.wind).toFixed(1)} unit="%" label="wind" level={region.annualCF.wind / 0.5} />
        <Capsule size="sm" tone="solar" value={(100 * region.annualCF.solar).toFixed(1)} unit="%" label="sun" level={region.annualCF.solar / 0.35} />
      </div>
      <p className="mt-1.5 px-1 text-[11.5px] leading-4 text-muted-foreground">Output across the year, as a share of rated power</p>
      {trend && trend.years.length > 1 && (
        <div className="mt-3 rounded-[16px] border border-hairline px-3 pb-1 pt-2">
          <p className="text-[11.5px] text-text-secondary">{trend.years[0]} to {trend.years[trend.years.length - 1]}</p>
          <TrendLines trend={trend} />
        </div>
      )}
      <div className="mt-3 px-1">
        <p className="text-[11.5px] text-text-secondary">EnerJee would add, weighing cost and CO₂ equally</p>
        <dl className="mt-1.5 grid grid-cols-3 gap-2 text-[11.5px]">
          <div><dt className="text-muted-foreground">Solar</dt><dd className="text-[16px] font-light tabular">{fmt.int(opt.capacity.newSolarMW)}<span className="ml-0.5 text-[10px] text-muted-foreground">MW</span></dd></div>
          <div><dt className="text-muted-foreground">Wind</dt><dd className="text-[16px] font-light tabular">{fmt.int(opt.capacity.newWindMW)}<span className="ml-0.5 text-[10px] text-muted-foreground">MW</span></dd></div>
          <div><dt className="text-muted-foreground">Battery</dt><dd className="text-[16px] font-light tabular">{fmt.int(opt.capacity.batteryMWh)}<span className="ml-0.5 text-[10px] text-muted-foreground">MWh</span></dd></div>
        </dl>
      </div>
      <Link href={`/planner?region=${encodeURIComponent(region.name)}`} className="mt-4 flex h-10 items-center justify-center rounded-full bg-primary text-[13.5px] font-medium text-primary-foreground transition-colors hover:bg-primary-hover">
        Plan {region.name}
      </Link>
    </div>
  );
}
