import { useMemo, useState } from "react";
import { Odometer } from "@/components/ui/odometer";
import { Chip } from "@/components/ui/capsule";
import Equation from "@/components/Equation";
import { CHART, SOURCES, fmt } from "@/lib/energy";
import type { MethodsData } from "./data";
import { Card, Disclosure, Key, Knob, Readout, RegionSelect, SURFACE, XTicks, YGrid, linePath, useScrub, useWidth } from "./ui";

const SOLAR = SOURCES.find((s) => s.key === "solar")!.color;
const REF_C = 25;

/** The words beside the instrument: two sentences, the equation, the fine print behind a disclosure. */
export function PvText({ data }: { data: MethodsData }) {
  const pv = data.pv;
  const loss = Math.round((1 - pv.systemLosses) * 100);
  return (
    <div className="space-y-5">
      <div className="text-foreground">
        <Equation tex={String.raw`P = \min\!\Big(1,\ \tfrac{G}{1000}\,\big(1 ${pv.tempCoeff < 0 ? "-" : "+"} ${Math.abs(pv.tempCoeff)}\,(T_c - 25)\big)\cdot ${pv.systemLosses}\cdot ${pv.inverterLoadingRatio}\Big)`} />
        <Equation tex={String.raw`T_c = T_{\text{air}} + \tfrac{${pv.noctC} - 20}{800}\,G`} />
      </div>
      <p className="text-[15px] leading-7 text-text-secondary">
        <Chip>{(-100 * pv.tempCoeff).toFixed(2)}% per °C</Chip> lost above 25 °C, <Chip>{loss}%</Chip> system losses and{" "}
        <Chip>{pv.inverterLoadingRatio} MW</Chip> of panels on each MW of inverter.
      </p>
      <Disclosure summary="Where these numbers come from">
        <p>
          <Equation inline tex="G" /> is NASA POWER's sunlight on flat ground for the hour, in W/m². The cells run warmer than the air by an
          amount that grows with sunlight, set by a nominal operating cell temperature of {pv.noctC} °C, and mono PERC modules lose{" "}
          {(-100 * pv.tempCoeff).toFixed(2)}% of their output for every degree above 25 °C. The {loss}% covers soiling, wiring, mismatch and the
          inverter. Plants put {pv.inverterLoadingRatio} MW of panels on each MW of inverter, so on the brightest hours the inverter clips the
          output at its rating. The model does not tilt the panels towards the sun.
        </p>
      </Disclosure>
    </div>
  );
}

export function PvModel({ data, region, regions, onRegion }: { data: MethodsData; region: string; regions: string[]; onRegion: (r: string) => void }) {
  const pv = data.pv;
  const r = pv.regions[region];
  const [ghi, setGhi] = useState(800);
  // The thermometer starts at the region's typical cell temperature in bright hours, and moves there
  // again when the region changes.
  const typical = (name: string) => {
    const p50 = pv.regions[name]?.brightCellC?.p50;
    const step = pv.cellC[1] - pv.cellC[0];
    return p50 === undefined ? 50 : Math.min(pv.cellC[pv.cellC.length - 1], Math.max(pv.cellC[0], Math.round(p50 / step) * step));
  };
  const [cell, setCell] = useState(() => typical(region));
  const [shownFor, setShownFor] = useState(region);
  if (shownFor !== region) { setShownFor(region); setCell(typical(region)); }
  const [ref, width] = useWidth<HTMLDivElement>();

  const THERMO = 58; // width of the thermometer column
  const H = 250, pad = { l: 40, r: 14, t: 16, b: 30 };
  const plotW = Math.max(60, width - THERMO - 12);
  const iw = Math.max(10, plotW - pad.l - pad.r), ih = H - pad.t - pad.b;
  const G_MAX = pv.ghi[pv.ghi.length - 1];
  const G_STEP = pv.ghi[1] - pv.ghi[0];
  const Y_MAX = 1.1;
  const x = (g: number) => pad.l + (g / G_MAX) * iw;
  const y = (o: number) => pad.t + ih - (o / Y_MAX) * ih;

  const tMin = pv.cellC[0], tMax = pv.cellC[pv.cellC.length - 1], tStep = pv.cellC[1] - pv.cellC[0];
  const ty = (t: number) => pad.t + ih - ((t - tMin) / (tMax - tMin)) * ih;

  const ti = Math.max(0, pv.cellC.indexOf(cell));
  const refI = pv.cellC.indexOf(REF_C);
  const gi = Math.max(0, Math.min(pv.ghi.length - 1, Math.round(ghi / G_STEP)));
  const out = pv.out[ti][gi];
  const clip = pv.clipGhi[ti];
  const air = cell - pv.cellRisePerWm2 * ghi;

  const paths = useMemo(() => {
    const path = (row: number[]) => linePath(row.map((o, i) => [x(pv.ghi[i]), y(o)]));
    return { ref: path(pv.out[refI]), sel: path(pv.out[ti]) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pv, ti, refI, width]);

  const scrubG = useScrub({
    value: ghi, min: 0, max: G_MAX, step: G_STEP, onChange: setGhi,
    label: "Sunlight on the panels, watts per square metre",
    valueText: `${ghi} watts per square metre: ${out.toFixed(2)} MW per MW of inverter`,
  });
  const scrubT = useScrub({
    value: cell, min: tMin, max: tMax, step: tStep, onChange: setCell, vertical: true, hover: false,
    label: "Cell temperature, degrees Celsius",
    valueText: `${cell} degrees: ${out.toFixed(2)} MW per MW of inverter`,
  });

  const band = r?.brightCellC;

  return (
    <Card
      labelledBy="pv-title"
      title="Output per MW of inverter against sunlight"
      aside={<RegionSelect value={region} options={regions} onChange={onRegion} label="Region for the solar model" />}
    >
      <div ref={ref} className="relative select-none">
        {width > 0 && (
          <svg width={width} height={H} className="block" role="img"
            aria-label={`Solar output per MW rises with sunlight and is capped at 1 MW by the inverter. With cells at ${cell} °C it reaches the cap at ${fmt.int(clip)} W/m²; at ${REF_C} °C at ${fmt.int(pv.clipGhi[refI])} W/m².`}>
            <YGrid ticks={[0, 0.25, 0.5, 0.75, 1]} y={y} x0={pad.l} x1={pad.l + iw} format={(t) => (t === 0 ? "0" : t.toFixed(2))} />
            <text x={pad.l + 6} y={y(1) - 7} fontSize={11} fill={CHART.muted}>inverter limit</text>
            {/* On narrow screens the last tick gives way to the unit. */}
            <XTicks ticks={iw > 300 ? [0, 250, 500, 750, 1000] : [0, 250, 500, 750]} x={x} y={H - 8} format={(t) => fmt.int(t)} />
            <text x={pad.l + iw} y={H - 8} fontSize={11} fill={CHART.muted} textAnchor="end" aria-hidden>W/m²</text>
            <path d={paths.ref} fill="none" stroke={CHART.muted} strokeWidth={1.5} strokeLinejoin="round" />
            <path d={paths.sel} fill="none" stroke={SOLAR} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round"
              style={{ transition: "d 260ms cubic-bezier(0.77,0,0.175,1)" }} />
            <line x1={x(ghi)} x2={x(ghi)} y1={pad.t} y2={pad.t + ih} stroke="rgb(255 255 255 / 0.35)" strokeWidth={1} />
            <Knob cx={x(ghi)} cy={y(out)} />

            {/* The thermometer: a glass tube on the cell-temperature scale */}
            <g transform={`translate(${plotW + 12} 0)`}>
              <text x={THERMO / 2} y={pad.t - 4} fontSize={11} fill={CHART.muted} textAnchor="middle" aria-hidden>°C</text>
              <rect x={10} y={pad.t + 4} width={18} height={ih - 4} rx={9} fill="rgb(255 255 255 / 0.05)" stroke="rgb(255 255 255 / 0.16)" />
              <rect x={14} y={ty(cell)} width={10} height={Math.max(0, pad.t + ih - 4 - ty(cell))} rx={5} fill="rgb(255 255 255 / 0.72)" />
              {band && (
                <g aria-hidden>
                  <line x1={5} x2={5} y1={ty(Math.min(tMax, band.p90))} y2={ty(Math.max(tMin, band.p10))} stroke={SOLAR} strokeWidth={3} strokeLinecap="round" />
                  <line x1={2} x2={8} y1={ty(band.p50)} y2={ty(band.p50)} stroke={CHART.ink} strokeWidth={1.5} />
                </g>
              )}
              {[0, 20, 40, 60, 80].filter((t) => t >= tMin && t <= tMax).map((t) => (
                <text key={t} x={THERMO - 2} y={ty(t) + 4} fontSize={11} fill={CHART.muted} textAnchor="end" aria-hidden>{t}</text>
              ))}
              <circle cx={19} cy={ty(cell)} r={7} fill="#ffb224" stroke={SURFACE} strokeWidth={2} />
            </g>
          </svg>
        )}
        <div {...scrubG} className="absolute cursor-ew-resize rounded-md" style={{ ...scrubG.style, left: pad.l, top: pad.t, width: iw, height: ih }} />
        <div {...scrubT} className="absolute cursor-ns-resize rounded-full" style={{ ...scrubT.style, left: plotW + 12, top: pad.t, width: 40, height: ih }} />
      </div>

      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        <Key color={SOLAR}>Cells at {cell} °C</Key>
        <Key color={CHART.muted}>Cells at {REF_C} °C</Key>
        {band && <Key color={SOLAR} kind="box">{region}, middle 80% of bright hours</Key>}
      </div>

      <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-hairline pt-4 sm:grid-cols-3">
        <Readout label="Output per MW of inverter">
          <Odometer value={Math.round(out * 100) / 100} format={(n) => n.toFixed(2)} className="text-[34px] font-light leading-none" />
          <span className="text-[12px] text-muted-foreground">MW</span>
        </Readout>
        <Readout label="Heat factor" note={`1 at ${REF_C} °C`}>
          <Odometer value={pv.tempFactor[ti]} format={(n) => n.toFixed(3)} className="text-[22px] font-light leading-none" />
        </Readout>
        <Readout label="Air temperature for these cells" className="col-span-2 sm:col-span-1">
          <Odometer value={Math.round(air * 10) / 10} format={(n) => n.toFixed(1)} className="text-[22px] font-light leading-none" />
          <span className="text-[12px] text-muted-foreground">°C</span>
        </Readout>
      </div>
      <p className="mt-4 text-[13px] leading-5 text-text-secondary" aria-live="polite">
        {ghi >= clip
          ? `At ${fmt.int(ghi)} W/m² the panels would give more than the inverter can pass, so it clips at 1 MW. `
          : `With cells at ${cell} °C the inverter starts clipping at ${fmt.int(clip)} W/m². `}
        {r && band
          ? `In ${region}'s ${fmt.int(r.brightHours)} hours of ${data.year} with at least ${pv.brightWm2} W/m², the cells ran at ${band.p10.toFixed(0)} to ${band.p90.toFixed(0)} °C, typically ${band.p50.toFixed(0)} °C; the inverters clipped in ${r.clippedHours === 0 ? "none of them" : `${fmt.int(r.clippedHours)} hour${r.clippedHours === 1 ? "" : "s"}`}.`
          : null}
      </p>
    </Card>
  );
}
