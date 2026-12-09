import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Slider } from "@/components/ui/slider";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { CloudSun, Loader2, MapPin, Zap } from "lucide-react";
import type { RegionsResponse } from "@shared/api-types";
import { TECHNOLOGIES, fmt } from "@/lib/energy";

interface ConfigSidebarProps {
  onRunOptimization: (config: OptimizationConfig) => void;
  isLoading?: boolean;
}

export interface OptimizationConfig {
  region: string;
  forecastMethod: string;
  energyFocus: string[];
  costWeight: number;
}

// Mirrors server/model/lp.ts: the slider's left end keeps a small cost weight.
const KAPPA_RS_PER_TONNE = (4500 / 1e7 / (0.72 / 1e3)) * 1e4;
function impliedCarbonPrice(slider: number) {
  const wc = 0.02 + 0.98 * slider;
  return ((1 - wc) / wc) * KAPPA_RS_PER_TONNE;
}

export default function ConfigSidebar({ onRunOptimization, isLoading = false }: ConfigSidebarProps) {
  const { data } = useQuery<RegionsResponse>({ queryKey: ["/api/regions"] });
  const [region, setRegion] = useState("Jodhpur");
  const [technologies, setTechnologies] = useState<string[]>(["solar", "wind", "storage"]);
  const [costWeight, setCostWeight] = useState([0.5]);

  const selected = useMemo(() => data?.regions.find((r) => r.name === region), [data, region]);
  const carbonPrice = impliedCarbonPrice(costWeight[0]);

  const toggle = (value: string) => {
    setTechnologies((prev) => {
      if (prev.includes(value)) return prev.length === 1 ? prev : prev.filter((v) => v !== value);
      return [...prev, value];
    });
  };

  return (
    <Card className="xl:sticky xl:top-24">
      <CardHeader className="pb-4">
        <CardTitle className="flex items-center gap-2">
          <Zap className="w-5 h-5 text-primary" />
          Plan a region
        </CardTitle>
        <CardDescription>
          Choose a zone, what may be built and how to weigh cost against emissions.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="region">Region</Label>
          <Select value={region} onValueChange={setRegion}>
            <SelectTrigger id="region" data-testid="select-region">
              <SelectValue placeholder="Choose a region" />
            </SelectTrigger>
            <SelectContent>
              {(data?.regions ?? []).map((r) => (
                <SelectItem key={r.name} value={r.name} data-testid={`option-region-${r.name.toLowerCase()}`}>
                  {r.name}, {r.state}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {selected && (
            <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3 text-xs text-muted-foreground space-y-1">
              <p className="flex items-center gap-1.5 text-foreground"><MapPin className="w-3.5 h-3.5" />{selected.note}</p>
              <p>Peak demand {fmt.mw(selected.peakDemandMW)}; grid imports up to {fmt.mw(selected.gridImportLimitMW)}.</p>
              <p>
                Installed today: {fmt.mw(selected.existing.solarMW)} solar, {fmt.mw(selected.existing.windMW)} wind
                {selected.existing.hydroMW > 0 ? `, ${fmt.mw(selected.existing.hydroMW)} hydro` : ""}.
              </p>
            </div>
          )}
        </div>

        <div className="flex items-start gap-2 rounded-lg border border-white/[0.06] bg-white/[0.02] p-3 text-xs">
          <CloudSun className="w-4 h-4 mt-0.5 text-primary shrink-0" />
          <div>
            <p className="font-medium text-foreground">Weather: NASA POWER, 2023, hourly</p>
            <p className="text-muted-foreground">Sun, wind at 50 m and temperature for this location; four representative weeks.</p>
          </div>
        </div>

        <Separator />

        <div className="space-y-3">
          <div>
            <Label>The plan may add</Label>
            <p className="text-xs text-muted-foreground mt-1">Existing plants stay; untick a technology to rule it out.</p>
          </div>
          {TECHNOLOGIES.map((t) => (
            <div key={t.value} className="flex items-start gap-2">
              <Checkbox
                id={`tech-${t.value}`}
                checked={technologies.includes(t.value)}
                onCheckedChange={() => toggle(t.value)}
                data-testid={`checkbox-${t.value}`}
              />
              <label htmlFor={`tech-${t.value}`} className="text-sm leading-tight cursor-pointer">
                {t.label}
                <span className="block text-xs text-muted-foreground">{t.hint}</span>
              </label>
            </div>
          ))}
        </div>

        <Separator />

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <Label>Cost vs emissions</Label>
            <span className="text-sm font-semibold tabular-nums" data-testid="text-cost-weight">{costWeight[0].toFixed(2)}</span>
          </div>
          <Slider value={costWeight} onValueChange={setCostWeight} min={0} max={1} step={0.05} data-testid="slider-cost-weight" />
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Cut emissions</span>
            <span>Cut cost</span>
          </div>
          <p className="text-xs text-muted-foreground">
            Equivalent to a carbon price of{" "}
            <span className="font-semibold text-foreground tabular-nums">{fmt.rs(carbonPrice)}</span> per tonne of CO₂.
          </p>
        </div>

        <Button
          onClick={() => onRunOptimization({ region, forecastMethod: "NASA POWER 2023 (hourly)", energyFocus: technologies, costWeight: costWeight[0] })}
          disabled={isLoading || !data}
          className="w-full font-semibold bg-gradient-to-r from-emerald-400 to-teal-400 text-emerald-950 hover:from-emerald-300 hover:to-teal-300 shadow-[0_0_24px_-4px_hsl(158_64%_48%/0.6)]"
          size="lg"
          data-testid="button-run-optimization"
        >
          {isLoading ? (<><Loader2 className="w-4 h-4 mr-2 animate-spin" />Solving…</>) : "Run optimisation"}
        </Button>
      </CardContent>
    </Card>
  );
}
