import { useMemo, useState } from "react";
import { Odometer } from "@/components/ui/odometer";
import { Chip } from "@/components/ui/capsule";
import Equation from "@/components/Equation";
import { CHART, SOURCES } from "@/lib/energy";
import { type MethodsData, gridIndex, gridValue, pct } from "./data";
import { AMBER, Card, Disclosure, Key, Knob, Readout, RegionSelect, XTicks, YGrid, linePath, useScrub, useWidth } from "./ui";

const WIND = SOURCES.find((s) => s.key === "wind")!.color;
const X_MAX = 28;

export function WindText({ data }: { data: MethodsData }) {
  const w = data.wind;
  return (
    <div className="space-y-5">
      <div className="text-foreground">
        <Equation tex={String.raw`v = v_{${w.measuredAtM}}\left(\tfrac{${w.hubHeightM}}{${w.measuredAtM}}\right)^{1/7},\qquad P = ${w.losses}\cdot\frac{v^3 - ${w.cutInMS}^3}{${w.ratedMS}^3 - ${w.cutInMS}^3}\ \ \text{for } ${w.cutInMS} \le v < ${w.ratedMS}`} />
      </div>
      <p className="text-[15px] leading-7 text-text-secondary">
        Output starts at <Chip>{w.cutInMS} m/s</Chip>, reaches the rating at <Chip>{w.ratedMS} m/s</Chip> and stops at{" "}
        <Chip>{w.cutOutMS} m/s</Chip>, less <Chip>{(100 * (1 - w.losses)).toFixed(1)}%</Chip> for availability, wakes and wiring.
      </p>
      <Disclosure summary="Where these numbers come from">
        <p>
          NASA POWER gives the wind speed {w.measuredAtM} m above the ground. A power law with exponent 1/7 lifts it to a {w.hubHeightM} m hub,
          a factor of {w.shear.toFixed(3)}. The power curve is a generic one for a 3 MW-class onshore turbine. Between cut-in and rated speed the
          output follows the cube of the wind speed, because the power in moving air does. The {(100 * (1 - w.losses)).toFixed(1)}% is 97%
          availability multiplied by 90% for wakes and electrical losses.
        </p>
      </Disclosure>
    </div>
  );
}

export function WindModel({ data, region, regions, onRegion }: { data: MethodsData; region: string; regions: string[]; onRegion: (r: string) => void }) {
  const w = data.wind;
  const r = w.regions[region];
  const [v, setV] = useState(8);
  const [ref, width] = useWidth<HTMLDivElement>();

  const H = 210, pad = { l: 40, r: 12, t: 28, b: 8 };
  const HIST = 70;
  const iw = Math.max(10, width - pad.l - pad.r), ih = H - pad.t - pad.b;
  const x = (s: number) => pad.l + (s / X_MAX) * iw;
  const y = (o: number) => pad.t + ih - o * ih;

  const curve = useMemo(() => {
    const pts: [number, number][] = [];
    for (let i = 0; i < w.hubMS.n; i++) {
      const s = gridValue(w.hubMS, i);
      if (s > X_MAX + 1e-9) break;
      // The cut-out is a vertical drop at the cut-out speed, not a slope between grid points.
      if (i > 0 && w.out[i] === 0 && w.out[i - 1] > 0) pts.push([x(s), y(w.out[i - 1])]);
      pts.push([x(s), y(w.out[i])]);
    }
    return linePath(pts);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w, width]);

  const out = w.out[gridIndex(w.hubMS, v)];
  const at50 = v / w.shear;
  const bins = r?.hourShare ?? [];
  const bin = Math.min(Math.max(0, bins.length - 1), Math.floor(v));
  const maxShare = bins.length ? Math.max(...bins) : 0;
  const part =
    v < w.cutInMS ? "Below cut-in the blades do not turn."
      : v < w.ratedMS ? "Between cut-in and rated speed, output grows with the cube of the wind speed."
        : v < w.cutOutMS ? `From ${w.ratedMS} m/s the turbine holds its rated output, less the losses.`
          : `At ${w.cutOutMS} m/s and above the turbine stops to protect itself.`;

  const scrub = useScrub({
    value: v, min: 0, max: X_MAX, step: 0.1, onChange: setV,
    label: "Wind speed at hub height, metres per second",
    valueText: `${v.toFixed(1)} metres per second at the hub: ${out.toFixed(2)} MW per MW installed`,
  });

  return (
    <Card
      labelledBy="wind-title"
      title={`Output per MW against wind speed at ${w.hubHeightM} m`}
      aside={<RegionSelect value={region} options={regions} onChange={onRegion} label="Region for the wind model" />}
    >
      <div ref={ref} className="relative select-none">
        {width > 0 && (
          <svg width={width} height={H + HIST + 24} className="block" role="img"
            aria-label={`Wind power curve: no output below ${w.cutInMS} m/s, rising with the cube of the speed to ${w.losses} MW per MW at ${w.ratedMS} m/s, nothing from ${w.cutOutMS} m/s.${r ? ` ${region} averaged ${r.meanHubMS} m/s at the hub in ${data.year}, a capacity factor of ${pct(r.annualCF)}.` : ""}`}>
            <rect x={x(0)} y={pad.t} width={x(w.cutInMS) - x(0)} height={ih} fill="rgb(255 255 255 / 0.03)" />
            <rect x={x(w.cutOutMS)} y={pad.t} width={x(X_MAX) - x(w.cutOutMS)} height={ih} fill="rgb(255 255 255 / 0.03)" />
            <YGrid ticks={[0, 0.25, 0.5, 0.75, 1]} y={y} x0={pad.l} x1={pad.l + iw} format={(t) => (t === 0 ? "0" : t.toFixed(2))} />
            {[w.cutInMS, w.ratedMS, w.cutOutMS].map((s, i) => (
              <g key={s} aria-hidden>
                <line x1={x(s)} x2={x(s)} y1={pad.t} y2={pad.t + ih} stroke={CHART.zero} strokeWidth={1} />
                <text x={x(s) + (i === 2 ? -4 : 4)} y={pad.t - 10} fontSize={11} fill={CHART.muted} textAnchor={i === 2 ? "end" : "start"}>
                  {["cut-in", "rated", "cut-out"][i]}{width > 480 ? ` ${s} m/s` : ""}
                </text>
              </g>
            ))}
            <path d={curve} fill="none" stroke={WIND} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />

            {/* Hours of the year at each hub-height speed: a second panel on the same speed axis */}
            <g transform={`translate(0 ${H + 6})`}>
              {bins.map((s, b) => {
                const hgt = maxShare > 0 ? (s / maxShare) * (HIST - 8) : 0;
                const x0 = x(b) + 1, x1 = x(b + 1) - 1;
                if (x0 > pad.l + iw) return null;
                return <rect key={b} x={x0} y={HIST - hgt} width={Math.max(0, Math.min(x1, pad.l + iw) - x0)} height={hgt} rx={2}
                  fill={b === bin ? AMBER : "rgb(255 255 255 / 0.28)"} />;
              })}
              <line x1={pad.l} x2={pad.l + iw} y1={HIST + 0.5} y2={HIST + 0.5} stroke={CHART.zero} />
              <XTicks ticks={[0, 5, 10, 15, 20, 25]} x={x} y={HIST + 16} format={(t) => `${t}`} />
              <text x={pad.l + iw} y={HIST + 16} fontSize={11} fill={CHART.muted} textAnchor="end" aria-hidden>m/s</text>
            </g>

            <line x1={x(v)} x2={x(v)} y1={pad.t} y2={H + 6 + HIST} stroke="rgb(255 255 255 / 0.35)" strokeWidth={1} />
            <Knob cx={x(v)} cy={y(out)} />
          </svg>
        )}
        <div {...scrub} className="absolute cursor-ew-resize rounded-md" style={{ ...scrub.style, left: pad.l, top: pad.t, width: iw, height: H - pad.t + 6 + HIST }} />
      </div>

      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        <Key color={WIND}>Power curve</Key>
        <Key color="rgb(255 255 255 / 0.28)" kind="box">Hours of {data.year} at each speed, {region}</Key>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-hairline pt-4 sm:grid-cols-3">
        <Readout label="Output per MW installed">
          <Odometer value={Math.round(out * 100) / 100} format={(n) => n.toFixed(2)} className="text-[34px] font-light leading-none" />
          <span className="text-[12px] text-muted-foreground">MW</span>
        </Readout>
        <Readout label={`Wind at the ${w.hubHeightM} m hub`}>
          <Odometer value={Math.round(v * 10) / 10} format={(n) => n.toFixed(1)} className="text-[22px] font-light leading-none" />
          <span className="text-[12px] text-muted-foreground">m/s</span>
        </Readout>
        <Readout label={`Measured at ${w.measuredAtM} m`} className="col-span-2 sm:col-span-1">
          <Odometer value={Math.round(at50 * 10) / 10} format={(n) => n.toFixed(1)} className="text-[22px] font-light leading-none" />
          <span className="text-[12px] text-muted-foreground">m/s</span>
        </Readout>
      </div>
      <p className="mt-4 text-[13px] leading-5 text-text-secondary" aria-live="polite">
        {part}
        {r && ` ${region} spent ${pct(bins[bin] ?? 0)} of ${data.year}'s hours at ${bin === bins.length - 1 ? `${bin} m/s or more` : `${bin} to ${bin + 1} m/s`} at the hub.`}
      </p>
      {r && (
        <p className="mt-1 text-[13px] leading-5 text-muted-foreground tabular">
          Across the year: {pct(r.regimeShare.below)} of hours below cut-in, {pct(r.regimeShare.ramp)} on the rising part and{" "}
          {pct(r.regimeShare.rated)} at rated output; mean {r.meanHubMS.toFixed(1)} m/s, capacity factor {pct(r.annualCF)}.
        </p>
      )}
    </Card>
  );
}
