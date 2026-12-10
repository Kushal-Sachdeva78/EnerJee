import { useMemo, useState } from "react";
import { Odometer } from "@/components/ui/odometer";
import { Capsule } from "@/components/ui/capsule";
import Equation from "@/components/Equation";
import { CHART, fmt } from "@/lib/energy";
import type { SiteData } from "@/lib/site-data";
import { type DemandProfile, MONTHS, hh } from "./data";
import { AMBER, Card, Disclosure, Knob, Readout, RegionSelect, XTicks, YGrid, linePath, useScrub, useWidth } from "./ui";

const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
const DAYS_SUN_FIRST = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const when = (ts: string) => {
  const d = new Date(ts.length <= 16 ? `${ts}:00Z` : ts);
  if (Number.isNaN(d.getTime())) return ts;
  const day = d.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
  return /T\d\d:\d\d/.test(ts) ? `${day} at ${ts.slice(11, 16)}` : day;
};

export const CSEP_URL = "https://carbontracker.in/";

/** The words beside the demand figures. */
export function DemandText({ profile }: { profile: DemandProfile | null | undefined }) {
  return (
    <div className="space-y-5">
      <div className="text-foreground">
        <Equation tex={String.raw`D_r(t) = P_r\,\frac{N(t)}{\max_{t'} N(t')}`} />
      </div>
      <p className="text-[15px] leading-7 text-text-secondary">
        <Equation inline tex="N(t)" /> is all-India demand in hour <Equation inline tex="t" /> and <Equation inline tex="P_r" /> is the region's
        peak, so every region keeps the national rhythm of days, weeks and seasons at its own size.
      </p>
      {profile && (
        <div className="flex flex-wrap gap-2.5">
          <Capsule size="sm" value={fmt.int(profile.peakGW)} unit="GW" label={`peak, ${when(profile.peakAt)}`} />
          <Capsule size="sm" value={fmt.int(profile.meanGW)} unit="GW" label="average" />
          <Capsule size="sm" value={fmt.int(profile.annualTWh)} unit="TWh" label={`in ${profile.year}`} />
        </div>
      )}
      <p className="text-[13px] leading-5 text-text-secondary">
        Source: <a className="text-foreground underline decoration-hairline-strong underline-offset-4 hover:decoration-foreground" href={CSEP_URL} target="_blank" rel="noreferrer">The CSEP Electricity and Carbon Tracker</a>,
        Centre for Social and Economic Progress.
      </p>
      <Disclosure summary="What the series covers">
        {profile ? (
          <div className="space-y-2">
            {profile.citation && <p>{profile.citation}</p>}
            <p>{profile.filledHours > 0 ? profile.fillMethod : "Every hour of the year has a reading."}</p>
            <p>
              Demand hours are Indian Standard Time and NASA's weather hours are local solar time. The model pairs them by clock hour, which
              keeps them within an hour of each other everywhere in India.
            </p>
            <p>
              The same national shape is used for every region, scaled to the region's peak. A hill town's winter heating or a port's
              round-the-clock industry is therefore not in it.
            </p>
          </div>
        ) : (
          <p>The national profile is not in this build of the site.</p>
        )}
      </Disclosure>
    </div>
  );
}

/**
 * The national profile in two figures: the average day (scrub along the hours) and the months
 * against the yearly mean. A region's demand in megawatts comes from the site data, which the model
 * builds from the same profile.
 */
export function DemandFigures({ profile, site, region, regions, onRegion }: {
  profile: DemandProfile | null | undefined; site: SiteData | null; region: string; regions: string[]; onRegion: (r: string) => void;
}) {
  if (profile === undefined) return <div className="glass-strong h-[520px]" aria-busy="true" />;
  if (profile === null) {
    return (
      <div className="glass-strong grid min-h-[200px] place-items-center p-6 text-center text-[14px] text-text-secondary">
        The all-India demand profile is not in this build of the site.
      </div>
    );
  }
  return <Figures profile={profile} site={site} region={region} regions={regions} onRegion={onRegion} />;
}

function Figures({ profile, site, region, regions, onRegion }: {
  profile: DemandProfile; site: SiteData | null; region: string; regions: string[]; onRegion: (r: string) => void;
}) {
  const [hour, setHour] = useState(() => profile.averageDay.indexOf(Math.max(...profile.averageDay)));
  const [month, setMonth] = useState<number | null>(null);
  const [ref, width] = useWidth<HTMLDivElement>();
  const day = profile.averageDay;
  const months = useMemo(() => { const m = mean(profile.monthlyMean); return profile.monthlyMean.map((v) => v / m); }, [profile]);

  // Region figures come from the model's own demand series, when the site data was built with this profile.
  const r = site && site.year === profile.year ? site.regions.find((x) => x.name === region) : undefined;
  const regionMW = r?.averageDay.demandMW[hour];

  // Average day
  const H = 220, pad = { l: 44, r: 12, t: 14, b: 28 };
  const iw = Math.max(10, width - pad.l - pad.r), ih = H - pad.t - pad.b;
  const lo = Math.floor(Math.min(...day) * 10) / 10, hi = Math.ceil(Math.max(...day) * 10) / 10;
  const x = (h: number) => pad.l + (h / 23) * iw;
  const y = (v: number) => pad.t + ih - ((v - lo) / (hi - lo)) * ih;
  const line = linePath(day.map((v, h) => [x(h), y(v)]));
  const area = `${line} L${x(23).toFixed(1)} ${(pad.t + ih).toFixed(1)} L${x(0).toFixed(1)} ${(pad.t + ih).toFixed(1)} Z`;
  const ticks: number[] = [];
  for (let t = lo; t <= hi + 1e-9; t += 0.1) ticks.push(Math.round(t * 10) / 10);

  const scrub = useScrub({
    value: hour, min: 0, max: 23, step: 1, onChange: setHour,
    label: "Hour of the day",
    valueText: `${hh(hour)}: ${day[hour].toFixed(2)} times the daily mean, ${Math.round(day[hour] * profile.meanGW)} gigawatts across India`,
  });

  // Months, against the yearly mean
  const MH = 150, mpad = { l: 44, r: 12, t: 10, b: 24 };
  const miw = Math.max(10, width - mpad.l - mpad.r), mih = MH - mpad.t - mpad.b;
  const mlo = Math.min(0.9, Math.floor(Math.min(...months) * 20) / 20), mhi = Math.max(1.1, Math.ceil(Math.max(...months) * 20) / 20);
  const my = (v: number) => mpad.t + mih - ((v - mlo) / (mhi - mlo)) * mih;
  const slot = miw / 12;
  const bw = Math.min(24, slot - 6);
  const shown = month ?? months.indexOf(Math.max(...months));
  // weekday[] starts on Sunday (the site data build uses getUTCDay, Sunday = 0).
  const weekday = useMemo(() => {
    const w = profile.weekday;
    if (!Array.isArray(w) || w.length !== 7) return null;
    const lo = w.indexOf(Math.min(...w));
    const rest = w.filter((_, i) => i !== lo);
    return `By day of the week, ${DAYS_SUN_FIRST[lo]}s run at ${w[lo].toFixed(2)}× the week's mean and the other days at ${Math.min(...rest).toFixed(2)} to ${Math.max(...rest).toFixed(2)}×.`;
  }, [profile]);
  const scrubM = useScrub({
    value: shown, min: 0, max: 11, step: 1, onChange: setMonth,
    label: "Month",
    valueText: `${MONTHS[shown]}: ${months[shown].toFixed(2)} times the yearly mean`,
  });

  return (
    <Card
      labelledBy="demand-title"
      title={`All-India demand on an average day of ${profile.year}`}
      aside={r ? <RegionSelect value={region} options={regions} onChange={onRegion} label="Region to scale the profile to" /> : undefined}
    >
      <div ref={ref} className="relative select-none">
        {width > 0 && (
          <svg width={width} height={H} className="block" role="img"
            aria-label={`All-India demand by hour of the day, as a multiple of the daily mean: lowest ${Math.min(...day).toFixed(2)} at ${hh(day.indexOf(Math.min(...day)))}, highest ${Math.max(...day).toFixed(2)} at ${hh(day.indexOf(Math.max(...day)))}.`}>
            <YGrid ticks={ticks} y={y} x0={pad.l} x1={pad.l + iw} format={(t) => `${t.toFixed(1)}×`} />
            <XTicks ticks={[0, 6, 12, 18, 23]} x={x} y={H - 8} format={(t) => hh(t)} anchorEnds />
            <path d={area} fill={CHART.ink} fillOpacity={0.08} />
            <path d={line} fill="none" stroke={CHART.ink} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            <line x1={x(hour)} x2={x(hour)} y1={pad.t} y2={pad.t + ih} stroke="rgb(255 255 255 / 0.35)" />
            <Knob cx={x(hour)} cy={y(day[hour])} />
          </svg>
        )}
        <div {...scrub} className="absolute cursor-ew-resize rounded-md" style={{ ...scrub.style, left: pad.l - 6, top: pad.t, width: iw + 12, height: ih }} />
      </div>

      <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-hairline pt-4 sm:grid-cols-3">
        <Readout label={`All India at ${hh(hour)}`}>
          <Odometer value={Math.round(day[hour] * profile.meanGW)} format={fmt.int} className="text-[34px] font-light leading-none" />
          <span className="text-[12px] text-muted-foreground">GW</span>
        </Readout>
        <Readout label="Against the daily mean">
          <Odometer value={Math.round(day[hour] * 100) / 100} format={(n) => `${n.toFixed(2)}×`} className="text-[22px] font-light leading-none" />
        </Readout>
        {r && regionMW !== undefined && (
          <Readout label={`${region} at ${hh(hour)}`} note={`peak ${fmt.int(r.peakDemandMW)} MW`} className="col-span-2 sm:col-span-1">
            <Odometer value={Math.round(regionMW)} format={fmt.int} className="text-[22px] font-light leading-none" />
            <span className="text-[12px] text-muted-foreground">MW</span>
          </Readout>
        )}
      </div>

      <div className="mt-6 border-t border-hairline pt-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-[15px] font-normal">Each month against the yearly mean</h3>
          <p className="text-[13px] text-text-secondary tabular" aria-live="polite">
            {MONTHS[shown]}: {months[shown].toFixed(2)}× the mean
          </p>
        </div>
        <div className="relative mt-3 select-none">
          {width > 0 && (
            <svg width={width} height={MH} className="block" role="img"
              aria-label={`Monthly mean demand against the yearly mean: ${months.map((v, m) => `${MONTHS[m]} ${v.toFixed(2)}`).join(", ")}.`}>
              <YGrid ticks={[mlo, 1, mhi]} y={my} x0={mpad.l} x1={mpad.l + miw} format={(t) => `${t.toFixed(2)}×`} />
              <line x1={mpad.l} x2={mpad.l + miw} y1={my(1)} y2={my(1)} stroke={CHART.zero} />
              {months.map((v, m) => {
                const cx = mpad.l + slot * (m + 0.5);
                const top = Math.min(my(v), my(1)), h = Math.abs(my(v) - my(1));
                const on = m === shown;
                return (
                  <g key={m}>
                    <rect x={cx - bw / 2} y={top} width={bw} height={Math.max(1, h)} rx={3} fill={on ? AMBER : "rgb(255 255 255 / 0.42)"} />
                    <text x={cx} y={MH - 6} fontSize={11} fill={on ? CHART.ink : CHART.muted} textAnchor="middle" aria-hidden>{MONTHS[m].slice(0, width < 420 ? 1 : 3)}</text>
                  </g>
                );
              })}
            </svg>
          )}
          <div {...scrubM} className="absolute cursor-ew-resize rounded-md" style={{ ...scrubM.style, left: mpad.l, top: mpad.t, width: miw, height: mih }} />
        </div>
        {weekday && <p className="mt-3 text-[13px] leading-5 text-text-secondary tabular">{weekday}</p>}
      </div>
    </Card>
  );
}
