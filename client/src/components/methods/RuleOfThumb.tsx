import { useState, type ReactNode } from "react";
import { REGIONS, VALUE_OF_LOST_LOAD } from "@shared/model/regions";
import { Chip } from "@/components/ui/capsule";
import { CHART, PLAN_COLORS, SOURCES, fmt } from "@/lib/energy";
import { type Flows, type MethodsData, type RuleRegion, hh, pct } from "./data";
import { Card, Key, RegionSelect, SURFACE, useScrub, useWidth } from "./ui";

const COLOR = Object.fromEntries(SOURCES.map((s) => [s.key, s.color])) as Record<string, string>;
const STACK = SOURCES.map((s) => s.key) as ("hydro" | "solar" | "wind" | "grid" | "batteryDischarge" | "backup")[];
const LABEL = Object.fromEntries(SOURCES.map((s) => [s.key, s.label])) as Record<string, string>;
const crore = (rs: number) => `₹${(rs / 1e7).toFixed(2)} crore`;
const gwh = (mwh: number) => `${fmt.int(Math.round(mwh / 1000))} GWh`;
const tech = (t: "solar" | "wind") => (t === "solar" ? "solar" : "wind");

/** One step of the worked example: a short name, then the sum with this region's numbers. */
function Step({ name, children, last }: { name: string; children: ReactNode; last?: boolean }) {
  return (
    <li className="relative grid gap-x-6 gap-y-1 pb-6 pl-6 md:grid-cols-[120px_minmax(0,1fr)] md:pl-0">
      <span className="absolute left-0 top-[7px] h-2.5 w-2.5 rounded-full border border-hairline-strong bg-[rgb(255_255_255/0.2)] md:left-[-21px]" aria-hidden />
      {!last && <span className="absolute bottom-0 left-[4.5px] top-[22px] w-px bg-[var(--hairline-strong)] md:left-[-16.5px]" aria-hidden />}
      <h3 className="text-[13px] font-normal leading-6 text-muted-foreground">{name}</h3>
      <div className="text-[15px] leading-7 text-text-secondary">{children}</div>
    </li>
  );
}

const N = ({ children }: { children: ReactNode }) => <span className="text-foreground tabular">{children}</span>;

export function RuleSteps({ data, region }: { data: MethodsData; region: string }) {
  const d = data.ruleOfThumb.regions[region];
  const R = REGIONS.find((r) => r.name === region);
  if (!d || !R) return null;
  const [first, second] = d.order;
  const perMW = (t: "solar" | "wind") => d.annualCF[t] * 8760;
  const builtFirst = first ? (first === "solar" ? d.built.solarMW : d.built.windMW) : 0;
  const builtSecond = second ? (second === "solar" ? d.built.solarMW : d.built.windMW) : 0;
  const capped = first ? builtFirst >= (first === "solar" ? d.limits.solarMW : d.limits.windMW) - 0.05 && d.gapMWh - builtFirst * perMW(first) > 1 : false;

  return (
    <ol className="md:ml-[21px] md:border-l-0">
      <Step name="Capacity factor">
        Across {data.year} in {region}, a MW of solar gave <Chip tone="solar">{pct(d.annualCF.solar)}</Chip> of its rating on average and a MW of
        wind <Chip tone="wind">{pct(d.annualCF.wind)}</Chip>.
      </Step>
      <Step name="Cost per MWh">
        <span className="block tabular">
          Solar: {crore(d.annualisedRsPerMW.solar)} a year ÷ ({pct(d.annualCF.solar)} × 8,760 h) = <N>{d.lcoeRsPerMWh.solar === null ? "no output" : `${fmt.rs(d.lcoeRsPerMWh.solar)} a MWh`}</N>
        </span>
        <span className="block tabular">
          Wind: {crore(d.annualisedRsPerMW.wind)} a year ÷ ({pct(d.annualCF.wind)} × 8,760 h) = <N>{d.lcoeRsPerMWh.wind === null ? "no output" : `${fmt.rs(d.lcoeRsPerMWh.wind)} a MWh`}</N>
        </span>
        {first && <span className="mt-1 block">So it builds {tech(first)} first.</span>}
      </Step>
      <Step name="Target">
        The optimised plan uses <N>{gwh(d.targetMWh)}</N> of solar and wind a year. The {fmt.int(R.existing.solarMW)} MW of solar and{" "}
        {fmt.int(R.existing.windMW)} MW of wind already there give <N>{gwh(d.existingMWh)}</N>, so the rule needs <N>{gwh(d.gapMWh)}</N> more.
      </Step>
      <Step name="Build">
        {first && d.gapMWh > 0 ? (
          <>
            <span className="block tabular">
              {gwh(capped ? builtFirst * perMW(first) : d.gapMWh)} ÷ ({pct(d.annualCF[first])} × 8,760 h) = <N>{fmt.int(builtFirst)} MW of {tech(first)}</N>
            </span>
            {capped && second && (
              <span className="mt-1 block">
                That reaches the {fmt.int(first === "solar" ? d.limits.solarMW : d.limits.windMW)} MW limit, so the rest goes to {tech(second)}:{" "}
                <N>{fmt.int(builtSecond)} MW</N>.
              </span>
            )}
            {d.unmetMWh > 0 && <span className="mt-1 block">{gwh(d.unmetMWh)} cannot be built within the limits.</span>}
          </>
        ) : (
          <>The fleet already there meets the target, so the rule builds nothing.</>
        )}
      </Step>
      <Step name="Run" last>
        Then hour by hour, with no look-ahead: sun and wind first, hydro spread evenly through each day, imports up to{" "}
        <N>{fmt.int(R.gridImportLimitMW)} MW</N>, and diesel at {fmt.rs(VALUE_OF_LOST_LOAD)} a MWh for the rest. It never builds a battery,
        because cost per MWh says nothing about when the energy comes.
      </Step>
    </ol>
  );
}

/** The two plans side by side: what each builds and what it costs, then their average modelled day. */
export function RuleResult({ data, region, regions, onRegion }: { data: MethodsData; region: string; regions: string[]; onRegion: (r: string) => void }) {
  const d = data.ruleOfThumb.regions[region];
  const [hour, setHour] = useState(19);
  const [ref, width] = useWidth<HTMLDivElement>();
  if (!d) return null;
  const o = d.metrics.optimized, b = d.metrics.baseline;
  const rows: [string, string, string][] = [
    ["New solar", `${fmt.int(d.built.solarMW)} MW`, `${fmt.int(d.optimizedBuild.solarMW)} MW`],
    ["New wind", `${fmt.int(d.built.windMW)} MW`, `${fmt.int(d.optimizedBuild.windMW)} MW`],
    ["Battery", "none", d.optimizedBuild.batteryMWh > 0.5 ? `${fmt.int(d.optimizedBuild.batteryMWh)} MWh` : "none"],
    ["Cost per MWh", fmt.rs(b.costPerMWh), fmt.rs(o.costPerMWh)],
    ["CO₂ a year", `${fmt.int(b.emissionsKt)} kt`, `${fmt.int(o.emissionsKt)} kt`],
    ["Renewable share", `${b.renewableSharePct.toFixed(0)}%`, `${o.renewableSharePct.toFixed(0)}%`],
    ["Solar and wind curtailed", `${b.curtailmentPct.toFixed(0)}%`, `${o.curtailmentPct.toFixed(0)}%`],
  ];

  const two = width >= 600;
  const panelW = two ? (width - 24) / 2 : width;
  // One scale for both panels: from the deepest charging to the tallest stack.
  const top = (f: Flows) => Math.max(...f.demand.map((_, h) => STACK.reduce((s, k) => s + f[k][h], 0)), ...f.demand);
  const bottom = (f: Flows) => Math.max(...f.batteryCharge);
  const yMax = Math.max(top(d.averageDay.optimized), top(d.averageDay.baseline));
  const yMin = -Math.max(bottom(d.averageDay.optimized), bottom(d.averageDay.baseline));

  return (
    <Card
      labelledBy="rule-title"
      title={`The two plans for ${region}`}
      aside={<RegionSelect value={region} options={regions} onChange={onRegion} label="Region for the worked example" />}
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[320px] text-[14px]">
          <thead>
            <tr className="text-[12px] text-muted-foreground">
              <th scope="col" className="pb-2 text-left font-normal"><span className="sr-only">Measure</span></th>
              <th scope="col" className="pb-2 text-right font-normal"><Key color={PLAN_COLORS.baseline} kind="dot">Rule of thumb</Key></th>
              <th scope="col" className="pb-2 text-right font-normal"><Key color={PLAN_COLORS.optimized} kind="dot">Optimised</Key></th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([k, rb, ro]) => (
              <tr key={k} className="border-t border-hairline">
                <th scope="row" className="py-2 pr-3 text-left font-normal text-text-secondary">{k}</th>
                <td className="py-2 text-right text-text-secondary">{rb}</td>
                <td className="py-2 text-right text-foreground">{ro}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-6 border-t border-hairline pt-5">
        <h3 className="text-[15px] font-normal">An average modelled day, hour by hour</h3>
        <div ref={ref} className={two ? "mt-3 grid grid-cols-2 gap-6" : "mt-3 space-y-5"}>
          {width > 0 && (["baseline", "optimized"] as const).map((k) => (
            <DayPanel key={k} title={k === "optimized" ? "Optimised" : "Rule of thumb"} flows={d.averageDay[k]} width={panelW}
              yMin={yMin} yMax={yMax} hour={hour} onHour={setHour} />
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
          {STACK.map((k) => <Key key={k} color={COLOR[k]} kind="box">{LABEL[k]}</Key>)}
          <Key color={COLOR.batteryDischarge} kind="box">Battery charging, below the line</Key>
          <Key color={CHART.ink}>Demand</Key>
        </div>
        <Readings d={d} hour={hour} />
      </div>
    </Card>
  );
}

function Readings({ d, hour }: { d: RuleRegion; hour: number }) {
  const at = (f: Flows) => STACK.filter((k) => f[k][hour] >= 0.5).map((k) => `${LABEL[k].toLowerCase()} ${fmt.int(f[k][hour])}`).join(", ");
  const o = d.averageDay.optimized, b = d.averageDay.baseline;
  return (
    <p className="mt-3 text-[13px] leading-5 text-text-secondary tabular" aria-live="polite">
      At {hh(hour)}, demand {fmt.int(o.demand[hour])} MW. Rule of thumb: {at(b) || "nothing"}. Optimised: {at(o) || "nothing"}
      {o.batteryCharge[hour] >= 0.5 ? `, and ${fmt.int(o.batteryCharge[hour])} MW into the battery` : ""}.
    </p>
  );
}

function DayPanel({ title, flows, width, yMin, yMax, hour, onHour }: {
  title: string; flows: Flows; width: number; yMin: number; yMax: number; hour: number; onHour: (h: number) => void;
}) {
  const H = 190, pad = { l: 44, r: 4, t: 22, b: 22 };
  const iw = Math.max(10, width - pad.l - pad.r), ih = H - pad.t - pad.b;
  const y = (v: number) => pad.t + ((yMax - v) / Math.max(1, yMax - yMin)) * ih;
  const slot = iw / 24, bw = Math.max(2, slot - 2);
  const xs = (h: number) => pad.l + h * slot + (slot - bw) / 2;
  const nice = (v: number) => { const p = 10 ** Math.floor(Math.log10(Math.max(1, v))); return Math.ceil(v / p) * p; };
  const tick = nice(yMax / 2);
  const demand = flows.demand.map((v, h) => `${h ? "L" : "M"}${(pad.l + h * slot).toFixed(1)} ${y(v).toFixed(1)} L${(pad.l + (h + 1) * slot).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const scrub = useScrub({
    value: hour, min: 0, max: 23, step: 1, onChange: onHour,
    label: `${title}: hour of the day`,
    valueText: `${hh(hour)}`,
  });

  return (
    <div>
      <div className="mb-1 text-[13px] text-text-secondary">{title}</div>
      <div className="relative select-none">
        <svg width={width} height={H} className="block" role="img"
          aria-label={`${title}: supply by source for each hour of an average modelled day, with demand peaking at ${fmt.int(Math.max(...flows.demand))} MW.`}>
          {[0, tick, 2 * tick].filter((t) => t <= yMax * 1.05).map((t) => (
            <g key={t} aria-hidden>
              <line x1={pad.l} x2={pad.l + iw} y1={y(t)} y2={y(t)} stroke={t === 0 ? CHART.zero : CHART.grid} />
              <text x={pad.l - 8} y={y(t) + 4} fontSize={11} fill={CHART.muted} textAnchor="end">{fmt.int(t)}</text>
            </g>
          ))}
          <text x={pad.l - 8} y={pad.t - 9} fontSize={11} fill={CHART.muted} textAnchor="end" aria-hidden>MW</text>
          <rect x={pad.l + hour * slot} y={pad.t - 4} width={slot} height={ih + 8} rx={3} fill="rgb(255 255 255 / 0.07)" />
          {flows.demand.map((_, h) => {
            let base = 0;
            const segs = STACK.map((k) => {
              const v = flows[k][h];
              const y0 = y(base), y1 = y(base + v);
              base += v;
              // A 2 px gap in the surface colour separates touching segments.
              return v > 0 && y0 - y1 > 2 ? <rect key={k} x={xs(h)} y={y1} width={bw} height={y0 - y1 - 1} rx={1.5} fill={COLOR[k]} /> : null;
            });
            const c = flows.batteryCharge[h];
            return (
              <g key={h}>
                {segs}
                {c > 0 && y(-c) - y(0) > 1 && <rect x={xs(h)} y={y(0) + 1} width={bw} height={y(-c) - y(0) - 1} rx={1.5} fill={COLOR.batteryDischarge} fillOpacity={0.5} />}
              </g>
            );
          })}
          {/* A ring of surface colour under the demand line keeps it legible where it crosses the columns. */}
          <path d={demand} fill="none" stroke={SURFACE} strokeWidth={5} strokeOpacity={0.7} strokeLinejoin="round" />
          <path d={demand} fill="none" stroke={CHART.ink} strokeWidth={2} strokeLinejoin="round" />
          {[0, 6, 12, 18].map((h) => (
            <text key={h} x={pad.l + h * slot} y={H - 6} fontSize={11} fill={CHART.muted} aria-hidden>{hh(h)}</text>
          ))}
        </svg>
        <div {...scrub} className="absolute cursor-ew-resize rounded-md" style={{ ...scrub.style, left: pad.l, top: pad.t, width: iw, height: ih }} />
      </div>
    </div>
  );
}
