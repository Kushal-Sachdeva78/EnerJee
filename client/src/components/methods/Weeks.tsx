import { useMemo, useState } from "react";
import type { RegionSummary, SiteData } from "@/lib/site-data";
import { CHART, SOURCES } from "@/lib/energy";
import { Disclosure, Key, RegionSelect, Card, useScrub, useWidth } from "./ui";
import { cap, pct, spell, splitWeekLabel } from "./data";

const SOLAR = SOURCES.find((s) => s.key === "solar")!.color;
const WIND = SOURCES.find((s) => s.key === "wind")!.color;
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Days of the year inside the modelled weeks. */
function modelledDays(r: RegionSummary) {
  const s = new Set<number>();
  for (const w of r.weeks) for (let i = 0; i < 7; i++) s.add(w.startDay + i);
  return s;
}

export interface WeekStat { name: string; sunYear: number; sunWeeks: number; windYear: number; windWeeks: number }

/** The year's mean daily capacity factor against the modelled days' mean, for every region. */
export function weekStats(site: SiteData, names: string[]): WeekStat[] {
  return names.map((n) => site.regions.find((r) => r.name === n)).filter(Boolean).map((r) => {
    const days = [...modelledDays(r!)];
    return {
      name: r!.name,
      sunYear: mean(r!.daily.solarCF), sunWeeks: mean(days.map((d) => r!.daily.solarCF[d])),
      windYear: mean(r!.daily.windCF), windWeeks: mean(days.map((d) => r!.daily.windCF[d])),
    };
  });
}

/** What the data says about the weeks against the year, as sentences built from the numbers. */
export function weekFindings(stats: WeekStat[], weeks: number) {
  if (!stats.length) return "";
  const sunnier = stats.filter((s) => s.sunWeeks > s.sunYear).length;
  const calmer = stats.filter((s) => s.windWeeks < s.windYear).length;
  const worst = [...stats].sort((a, b) => a.windWeeks / Math.max(1e-9, a.windYear) - b.windWeeks / Math.max(1e-9, b.windYear))[0];
  const n = stats.length;
  const sun = sunnier === n ? `sunnier than the year at all ${n} places` : sunnier === 0 ? `less sunny than the year at all ${n} places` : `sunnier than the year at ${sunnier} of the ${n} places`;
  const wind = calmer === n ? `less windy at all ${n}` : calmer === 0 ? `windier at all ${n}` : `less windy at ${calmer} of the ${n}`;
  const tail = worst && worst.windWeeks < worst.windYear
    ? ` The largest gap is wind at ${worst.name}: ${pct(worst.windWeeks)} of rated output on the modelled days against ${pct(worst.windYear)} for the year.`
    : "";
  return `The ${spell(weeks)} weeks are ${sun}, and ${wind}.${tail}`;
}

/**
 * Every day of the year at one place: sun above the line, wind below it, on one capacity-factor
 * scale. The modelled weeks stay bright and the rest of the year is dimmed.
 */
export function YearRibbon({ site, region, regions, onRegion, hourWeight, modelledHours }: {
  site: SiteData; region: string; regions: string[]; onRegion: (r: string) => void; hourWeight: number; modelledHours: number;
}) {
  const r = site.regions.find((x) => x.name === region);
  const [ref, width] = useWidth<HTMLDivElement>();
  const [day, setDay] = useState<number | null>(null);
  const r0 = site.regions.find((x) => x.name === region);
  const scrub = useScrub({
    value: day ?? r0?.weeks[0]?.startDay ?? 0, min: 0, max: Math.max(0, (r0?.daily.solarCF.length ?? 365) - 1), step: 1, onChange: setDay,
    label: "Day of the year",
    valueText: r0 && day !== null ? `Day ${day + 1}: sun ${pct(r0.daily.solarCF[day])}, wind ${pct(r0.daily.windCF[day])}` : "Move along the year",
  });
  const stats = useMemo(() => weekStats(site, regions), [site, regions]);
  const monthStarts = useMonthStarts(site.year, r?.daily.solarCF.length ?? 365);
  if (!r) return null;
  const days = r.daily.solarCF.length;
  const set = modelledDays(r);

  const pad = { l: 40, r: 6, t: 30, b: 26 };
  const maxSun = Math.max(...r.daily.solarCF), maxWind = Math.max(...r.daily.windCF);
  const k = 150 / Math.max(0.05, maxSun + maxWind); // px per unit of capacity factor: one scale for both halves
  const top = pad.t, zero = top + maxSun * k, H = zero + maxWind * k + pad.b;
  const iw = Math.max(10, width - pad.l - pad.r);
  const x = (d: number) => pad.l + ((d + 0.5) / days) * iw;
  const bar = Math.max(1, iw / days - 0.6);

  let sunOn = "", sunOff = "", windOn = "", windOff = "";
  for (let d = 0; d < days; d++) {
    const xs = x(d).toFixed(1);
    const s = `M${xs} ${zero - 1}V${(zero - 1 - r.daily.solarCF[d] * k).toFixed(1)}`;
    const w = `M${xs} ${zero + 1}V${(zero + 1 + r.daily.windCF[d] * k).toFixed(1)}`;
    if (set.has(d)) { sunOn += s; windOn += w; } else { sunOff += s; windOff += w; }
  }
  const st = stats.find((s) => s.name === region);
  const date = (d: number) => new Date(Date.UTC(site.year, 0, 1 + d)).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

  const shown = day ?? r.weeks[0]?.startDay ?? 0;
  const inWeek = r.weeks.find((w) => shown >= w.startDay && shown < w.startDay + 7);

  return (
    <Card
      labelledBy="weeks-title"
      title={`Every day of ${site.year}: sun above the line, wind below`}
      aside={<RegionSelect value={region} options={regions} onChange={onRegion} label="Region for the year view" />}
    >
      <div ref={ref} className="relative select-none">
        {width > 0 && (
          <svg width={width} height={H} className="block" role="img"
            aria-label={`Daily capacity factors for ${region} through ${site.year}. The four modelled weeks average ${st ? pct(st.sunWeeks) : ""} for sun and ${st ? pct(st.windWeeks) : ""} for wind, against ${st ? pct(st.sunYear) : ""} and ${st ? pct(st.windYear) : ""} for the whole year.`}>
            {r.weeks.map((w) => {
              const x0 = x(w.startDay) - bar / 2 - 2, x1 = x(w.startDay + 6) + bar / 2 + 2;
              const { name } = splitWeekLabel(w.label);
              return (
                <g key={w.id}>
                  <rect x={x0} y={top - 6} width={x1 - x0} height={H - pad.b - top + 10} rx={4} fill="rgb(255 255 255 / 0.06)" />
                  <text x={(x0 + x1) / 2} y={top - 12} fontSize={11} fill={CHART.ink} textAnchor="middle">{width > 560 ? name : name.slice(0, 3)}</text>
                </g>
              );
            })}
            <text x={pad.l - 8} y={zero - maxSun * k + 4} fontSize={11} fill={CHART.muted} textAnchor="end">{Math.round(maxSun * 100)}%</text>
            <text x={pad.l - 8} y={zero + 4} fontSize={11} fill={CHART.muted} textAnchor="end">0</text>
            <text x={pad.l - 8} y={zero + maxWind * k + 4} fontSize={11} fill={CHART.muted} textAnchor="end">{Math.round(maxWind * 100)}%</text>
            <path d={sunOff} stroke={SOLAR} strokeOpacity={0.3} strokeWidth={bar} />
            <path d={windOff} stroke={WIND} strokeOpacity={0.3} strokeWidth={bar} />
            <path d={sunOn} stroke={SOLAR} strokeWidth={bar} />
            <path d={windOn} stroke={WIND} strokeWidth={bar} />
            <line x1={pad.l} x2={pad.l + iw} y1={zero} y2={zero} stroke={CHART.zero} />
            {monthStarts.map((d, m) => (
              <text key={m} x={pad.l + (d / days) * iw + 2} y={H - 8} fontSize={11} fill={CHART.muted}>{width > 560 ? MONTH_SHORT[m] : MONTH_SHORT[m][0]}</text>
            ))}
            {day !== null && <line x1={x(day)} x2={x(day)} y1={top - 6} y2={H - pad.b + 4} stroke="rgb(255 255 255 / 0.5)" />}
          </svg>
        )}
        {width > 0 && <div {...scrub} className="absolute cursor-ew-resize rounded-md" style={{ ...scrub.style, left: pad.l, top: top - 6, width: iw, height: H - pad.b - top + 10 }} />}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        <Key color={SOLAR} kind="box">Sun, daily capacity factor</Key>
        <Key color={WIND} kind="box">Wind, daily capacity factor</Key>
        <Key color="rgb(255 255 255 / 0.25)" kind="box">Modelled weeks</Key>
      </div>
      <p className="mt-3 min-h-5 text-[13px] leading-5 text-text-secondary tabular" aria-live="polite">
        {date(shown)}{inWeek ? `, in the ${splitWeekLabel(inWeek.label).name.toLowerCase()} week` : ""}: sun {pct(r.daily.solarCF[shown])}, wind {pct(r.daily.windCF[shown])} of rated output.
      </p>

      {st && (
        <div className="mt-4 overflow-x-auto border-t border-hairline pt-4">
          <table className="w-full min-w-[300px] text-[14px]">
            <thead>
              <tr className="text-left text-[12px] text-muted-foreground">
                <th scope="col" className="pb-2 font-normal">{region}</th>
                <th scope="col" className="pb-2 text-right font-normal">Whole year</th>
                <th scope="col" className="pb-2 text-right font-normal">{cap(spell(r.weeks.length))} weeks</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-hairline">
                <th scope="row" className="py-2 text-left font-normal"><Key color={SOLAR} kind="dot">Sun</Key></th>
                <td className="py-2 text-right">{pct(st.sunYear)}</td>
                <td className="py-2 text-right">{pct(st.sunWeeks)}</td>
              </tr>
              <tr className="border-t border-hairline">
                <th scope="row" className="py-2 text-left font-normal"><Key color={WIND} kind="dot">Wind</Key></th>
                <td className="py-2 text-right">{pct(st.windYear)}</td>
                <td className="py-2 text-right">{pct(st.windWeeks)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      <Disclosure summary="Every region, year against weeks" className="mt-4">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-[13px]">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th scope="col" className="py-2 pr-3 font-normal">Region</th>
                <th scope="col" className="py-2 pr-3 text-right font-normal">Sun, year</th>
                <th scope="col" className="py-2 pr-3 text-right font-normal">Sun, weeks</th>
                <th scope="col" className="py-2 pr-3 text-right font-normal">Wind, year</th>
                <th scope="col" className="py-2 text-right font-normal">Wind, weeks</th>
              </tr>
            </thead>
            <tbody className="text-foreground">
              {stats.map((s) => (
                <tr key={s.name} className="border-t border-hairline">
                  <th scope="row" className="py-2 pr-3 text-left font-normal">{s.name}</th>
                  <td className="py-2 pr-3 text-right">{pct(s.sunYear)}</td>
                  <td className="py-2 pr-3 text-right">{pct(s.sunWeeks)}</td>
                  <td className="py-2 pr-3 text-right">{pct(s.windYear)}</td>
                  <td className="py-2 text-right">{pct(s.windWeeks)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3">
          Each modelled hour counts for {hourWeight.toFixed(2)} hours of the year ({modelledHours} hours in all), so the plan's yearly costs and
          emissions are the weeks' totals scaled up.
        </p>
      </Disclosure>
    </Card>
  );
}

/** Day of the year on which each month starts, for the year shown. */
function useMonthStarts(year: number, days: number) {
  return useMemo(() => Array.from({ length: 12 }, (_, m) => Math.round((Date.UTC(year, m, 1) - Date.UTC(year, 0, 1)) / 864e5)).filter((d) => d < days), [year, days]);
}
