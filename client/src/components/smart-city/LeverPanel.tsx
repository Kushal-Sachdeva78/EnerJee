import { useState, type ReactNode } from "react";
import * as SliderPrimitive from "@radix-ui/react-slider";
import { Link2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Odometer } from "@/components/ui/odometer";
import { FluidTabs } from "@/components/fluid-tabs";
import { REGIONS, type Region } from "@shared/model/regions";
import { impliedCarbonPrice } from "@shared/model/lp";
import { DEMAND_RESPONSE, type EvTiming, type ScenarioLevers } from "@shared/model/scenario";
import { fmt } from "@/lib/energy";
import { cn } from "@/lib/utils";
import { EV_TABS, leverRanges, windowText, type LeverRange } from "./levers";

/** A slider whose thumb carries its own name and spoken value. */
function LeverSlider({ label, value, range, onChange, valueText, className }: {
  label: string; value: number; range: LeverRange; onChange: (v: number) => void; valueText: string; className?: string;
}) {
  return (
    <SliderPrimitive.Root
      value={[value]} min={range.min} max={range.max} step={range.step}
      onValueChange={(v) => onChange(v[0])}
      className={cn("relative flex h-5 w-full touch-none select-none items-center", className)}
    >
      <SliderPrimitive.Track className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-[rgb(255_255_255/0.1)]">
        <SliderPrimitive.Range className="absolute h-full rounded-full bg-primary" />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        aria-label={label}
        aria-valuetext={valueText}
        className="block h-5 w-5 rounded-full border-2 border-primary bg-background shadow-[0_2px_8px_rgb(0_0_0/0.5)] transition-transform duration-150 hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      />
    </SliderPrimitive.Root>
  );
}

function Lever({ label, value, format, range, help, onChange, children }: {
  label: string; value: number; format: (v: number) => string; range: LeverRange; help: ReactNode;
  onChange: (v: number) => void; children?: ReactNode;
}) {
  return (
    <div className="border-t border-hairline pt-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] text-text-secondary">{label}</span>
        <span className="text-[15px] text-foreground"><Odometer value={value} format={format} /></span>
      </div>
      <LeverSlider label={label} value={value} range={range} onChange={onChange} valueText={format(value)} className="mt-2" />
      {children}
      <p className="mt-1.5 text-[12px] leading-[17px] text-muted-foreground">{help}</p>
    </div>
  );
}

interface Props {
  region: Region;
  onRegion: (name: string) => void;
  levers: ScenarioLevers;
  onLevers: (l: ScenarioLevers) => void;
  weight: number;
  onWeight: (w: number) => void;
  isExample: boolean;
  onExample: () => void;
  status: ReactNode;
  error: string | null;
  onRetry: () => void;
}

/** The levers: the region, four ways the city uses power differently, and how to weigh cost and CO₂. */
export function LeverPanel({ region, onRegion, levers, onLevers, weight, onWeight, isExample, onExample, status, error, onRetry }: Props) {
  const r = leverRanges(region);
  const set = (patch: Partial<ScenarioLevers>) => onLevers({ ...levers, ...patch });
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* clipboard blocked */ }
  };
  const ev = EV_TABS.find((t) => t.id === levers.evTiming) ?? EV_TABS[0];
  const carbon = Math.round(impliedCarbonPrice(weight) / 10) * 10;

  return (
    <section aria-labelledby="levers-title" className="glass p-5">
      <h2 id="levers-title" className="text-[17px]">Change the city</h2>
      <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
        {isExample
          ? "The levers start at an example. Move any of them and the region is planned again."
          : "These are your changes. Each one plans the region again."}
      </p>
      <p role="status" aria-live="polite" className="mt-2 text-[13px] leading-5 text-foreground tabular">{status}</p>
      {error && (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <span className="text-[13px] text-destructive">{error}</span>
          <Button variant="outline" size="sm" onClick={onRetry}>Try again</Button>
        </div>
      )}

      <div className="mt-4 space-y-2">
        <Label htmlFor="sc-region" className="text-[13px] font-normal text-text-secondary">Region</Label>
        <Select value={region.name} onValueChange={onRegion}>
          <SelectTrigger id="sc-region" className="h-10 rounded-full bg-[rgb(255_255_255/0.05)] px-4" data-testid="select-region">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {REGIONS.map((x) => (
              <SelectItem key={x.name} value={x.name}>{x.name}, {x.state}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-[12px] leading-[17px] text-muted-foreground">
          {region.note} Peak demand {fmt.mw(region.peakDemandMW)}; imports up to {fmt.mw(region.gridImportLimitMW)}.
        </p>
      </div>

      <div className="mt-4 space-y-3">
        <Lever
          label="Rooftop solar" value={levers.rooftopSolarMW} format={(v) => `${fmt.int(v)} MW`} range={r.rooftopSolarMW}
          onChange={(v) => set({ rooftopSolarMW: v })}
          help="Follows the region's sun; the buildings use it first."
        />
        <Lever
          label="Electric-vehicle charging" value={levers.evMWhPerDay} format={(v) => `${fmt.int(v)} MWh a day`} range={r.evMWhPerDay}
          onChange={(v) => set({ evMWhPerDay: v })}
          help={`${ev.long}, spread evenly.`}
        >
          <div className="mt-2.5">
            <FluidTabs size="sm" label="When the vehicles charge" value={levers.evTiming}
              onChange={(v) => set({ evTiming: v as EvTiming })} tabs={EV_TABS.map((t) => ({ id: t.id, label: t.label }))} />
          </div>
        </Lever>
        <Lever
          label="Demand response" value={levers.demandResponsePct} format={(v) => `${fmt.int(v)}%`} range={r.demandResponsePct}
          onChange={(v) => set({ demandResponsePct: v })}
          help={`Each day's demand from ${windowText(DEMAND_RESPONSE.from)} moves to ${windowText(DEMAND_RESPONSE.to)}.`}
        />
        <Lever
          label="Efficiency" value={levers.efficiencyPct} format={(v) => `${fmt.int(v)}%`} range={r.efficiencyPct}
          onChange={(v) => set({ efficiencyPct: v })}
          help="Less demand in every hour of the day."
        />
        <Lever
          label="Weigh cost against CO₂" value={Math.round(weight * 100)} format={(v) => `${v}% on cost`}
          range={{ min: 0, max: 100, step: 1 }} onChange={(v) => onWeight(v / 100)}
          help={<>Prices a tonne of CO₂ at <Odometer value={carbon} format={(v) => fmt.rs(v)} className="text-text-secondary" />.</>}
        />
      </div>

      <div className="mt-4 border-t border-hairline pt-3">
        <div className="flex flex-wrap gap-2">
          {!isExample && (
            <Button variant="secondary" size="sm" onClick={onExample}>
              <RotateCcw aria-hidden /> Back to the example
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={copy}>
            <Link2 aria-hidden /> {copied ? "Link copied" : "Copy a link to this city"}
          </Button>
        </div>
      </div>
    </section>
  );
}
