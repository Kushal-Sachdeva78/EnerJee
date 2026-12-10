import { useState } from "react";
import { HYDRO_MONTHLY_CF, REGIONS } from "@shared/model/regions";
import { Odometer } from "@/components/ui/odometer";
import { CHART, SOURCES, fmt } from "@/lib/energy";
import { MONTHS } from "./data";
import { Card, Knob, Readout, XTicks, YGrid, useScrub, useWidth } from "./ui";

const HYDRO = SOURCES.find((s) => s.key === "hydro")!.color;

/** Each hydro plant's daily water budget through the year, from the monsoon curve in shared/model/regions.ts. */
export function HydroBudget() {
  const peak = HYDRO_MONTHLY_CF.indexOf(Math.max(...HYDRO_MONTHLY_CF));
  const [month, setMonth] = useState(peak);
  const [ref, width] = useWidth<HTMLDivElement>();
  const plants = REGIONS.filter((r) => r.existing.hydroMW > 0);

  const H = 170, pad = { l: 40, r: 8, t: 10, b: 24 };
  const iw = Math.max(10, width - pad.l - pad.r), ih = H - pad.t - pad.b;
  const slot = iw / 12;
  const y = (v: number) => pad.t + ih - v * ih;
  const cf = HYDRO_MONTHLY_CF[month];
  const step = HYDRO_MONTHLY_CF.map((v, m) => `${m ? "L" : "M"}${(pad.l + slot * m).toFixed(1)} ${y(v).toFixed(1)} L${(pad.l + slot * (m + 1)).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");

  const scrub = useScrub({
    value: month, min: 0, max: 11, step: 1, onChange: setMonth,
    label: "Month",
    valueText: `${MONTHS[month]}: ${Math.round(cf * 100)} per cent of capacity each day`,
  });

  return (
    <Card labelledBy="hydro-title" title="Each day's water, as a share of the plant's capacity">
      <div ref={ref} className="relative select-none">
        {width > 0 && (
          <svg width={width} height={H} className="block" role="img"
            aria-label={`Daily hydro water budget by month, as a share of capacity: ${HYDRO_MONTHLY_CF.map((v, m) => `${MONTHS[m]} ${Math.round(v * 100)}%`).join(", ")}.`}>
            <YGrid ticks={[0, 0.25, 0.5, 0.75, 1]} y={y} x0={pad.l} x1={pad.l + iw} format={(t) => `${Math.round(t * 100)}%`} />
            {/* A water level that steps month by month */}
            <path d={`${step} L${(pad.l + iw).toFixed(1)} ${y(0).toFixed(1)} L${pad.l} ${y(0).toFixed(1)} Z`} fill={HYDRO} fillOpacity={0.14} />
            <path d={step} fill="none" stroke={HYDRO} strokeWidth={2} strokeLinejoin="round" />
            <rect x={pad.l + slot * month} y={pad.t} width={slot} height={ih} fill="rgb(255 255 255 / 0.05)" />
            <line x1={pad.l} x2={pad.l + iw} y1={y(0) + 0.5} y2={y(0) + 0.5} stroke={CHART.zero} />
            <Knob cx={pad.l + slot * (month + 0.5)} cy={y(cf)} />
            <XTicks ticks={Array.from({ length: 12 }, (_, m) => m)} x={(m) => pad.l + slot * (m + 0.5)} y={H - 6} format={(m) => MONTHS[m].slice(0, width < 420 ? 1 : 3)} />
          </svg>
        )}
        <div {...scrub} className="absolute cursor-ew-resize rounded-md" style={{ ...scrub.style, left: pad.l, top: pad.t, width: iw, height: ih }} />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-hairline pt-4 sm:grid-cols-3">
        <Readout label={`Water in ${MONTHS[month]}`}>
          <Odometer value={Math.round(cf * 100)} format={(n) => `${n}%`} className="text-[30px] font-light leading-none" />
          <span className="text-[12px] text-muted-foreground">of capacity</span>
        </Readout>
        {plants.map((r) => (
          <Readout key={r.name} label={`${r.name}, ${fmt.int(r.existing.hydroMW)} MW`}>
            <Odometer value={Math.round(r.existing.hydroMW * 24 * cf)} format={fmt.int} className="text-[22px] font-light leading-none" />
            <span className="text-[12px] text-muted-foreground">MWh a day</span>
          </Readout>
        ))}
      </div>
    </Card>
  );
}
