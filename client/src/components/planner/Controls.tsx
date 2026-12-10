import { Link } from "wouter";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Slider } from "@/components/ui/slider";
import { REGIONS } from "@shared/model/regions";
import { impliedCarbonPrice } from "@shared/model/lp";
import type { Allowed } from "@shared/model/types";
import { fmt } from "@/lib/energy";
import { Odometer } from "@/components/ui/odometer";

const TECHNOLOGIES: { key: keyof Allowed; label: string; cost: string }[] = [
  { key: "solar", label: "Solar PV", cost: "₹4.0 crore per MW" },
  { key: "wind", label: "Onshore wind", cost: "₹6.5 crore per MW" },
  { key: "storage", label: "Battery storage", cost: "₹1.0 crore per MWh, 88% round trip" },
];

interface Props {
  region: string;
  onRegion: (r: string) => void;
  allowed: Allowed;
  onAllowed: (a: Allowed) => void;
  weight: number;
  onWeight: (w: number) => void;
  /** The model year, from the data. */
  year?: number;
}

export default function Controls({ region, onRegion, allowed, onAllowed, weight, onWeight, year }: Props) {
  const selected = REGIONS.find((r) => r.name === region)!;
  const toggle = (key: keyof Allowed) => {
    const next = { ...allowed, [key]: !allowed[key] };
    if (!next.solar && !next.wind && !next.storage) return; // keep at least one
    onAllowed(next);
  };

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <Label htmlFor="region" className="text-[13px] text-text-secondary">Region</Label>
        <Select value={region} onValueChange={onRegion}>
          <SelectTrigger id="region" className="h-10 bg-[rgb(255_255_255/0.05)]" data-testid="select-region">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {REGIONS.map((r) => (
              <SelectItem key={r.name} value={r.name} data-testid={`option-region-${r.name.toLowerCase()}`}>
                {r.name}, {r.state}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-[13px] leading-5 text-muted-foreground">
          {selected.note} Peak demand {fmt.mw(selected.peakDemandMW)}; imports up to {fmt.mw(selected.gridImportLimitMW)}.
        </p>
      </div>

      <fieldset className="space-y-3">
        <legend className="mb-3 text-[13px] text-text-secondary">May build</legend>
        {TECHNOLOGIES.map((t) => (
          <label key={t.key} htmlFor={`tech-${t.key}`} className="flex cursor-pointer items-start gap-3">
            <Checkbox
              id={`tech-${t.key}`}
              checked={allowed[t.key]}
              onCheckedChange={() => toggle(t.key)}
              className="mt-0.5"
              data-testid={`checkbox-${t.key}`}
            />
            <span className="leading-5">
              <span className="block text-[15px]">{t.label}</span>
              <span className="block text-[13px] text-muted-foreground">{t.cost}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <div className="space-y-3">
        <div className="flex items-baseline justify-between">
          <Label htmlFor="weight" className="text-[13px] text-text-secondary">Weigh cost against CO₂</Label>
          <span className="tabular text-[13px] text-muted-foreground">{weight.toFixed(2)}</span>
        </div>
        <Slider
          id="weight"
          value={[weight]}
          min={0}
          max={1}
          step={0.01}
          onValueChange={(v) => onWeight(v[0])}
          aria-label="Weight on cost; the rest goes to CO₂"
          data-testid="slider-cost-weight"
        />
        <div className="flex justify-between text-[13px] text-muted-foreground">
          <span>Cut CO₂</span>
          <span>Cut cost</span>
        </div>
        <div className="rounded-lg border border-hairline bg-[rgb(255_255_255/0.03)] px-3 py-2.5">
          <p className="label">CO₂ priced at</p>
          <p className="mt-1 text-[22px] font-light leading-none">
            <Odometer value={Math.round(impliedCarbonPrice(weight) / 10) * 10} format={(v) => `${fmt.rs(v)} a tonne`} />
          </p>
        </div>
      </div>

      <p className="text-[13px] leading-5 text-muted-foreground">
        Hourly weather{year ? ` for ${year}` : ""} from NASA POWER; demand shaped like India's hourly demand from the CSEP Electricity &amp; Carbon Tracker. Costs and limits are planning assumptions;{" "}
        <Link href="/methods" className="text-primary underline decoration-[rgb(255_178_36/0.5)] underline-offset-4 hover:decoration-current">see the methods</Link>.
      </p>
    </div>
  );
}
