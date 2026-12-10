// The plan the conversation is about, with compact controls to change it: region, cost weight and
// what may be built. Every change re-solves in the browser and updates the answers' figures.
import { REGIONS } from "@shared/model/regions";
import { impliedCarbonPrice } from "@shared/model/lp";
import type { Allowed } from "@shared/model/types";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Odometer } from "@/components/ui/odometer";
import { fmt } from "@/lib/energy";
import { cn } from "@/lib/utils";
import { litRing, useLit } from "./highlight";
import type { MentorPlan } from "./use-mentor-plan";

const TECHS: { key: keyof Allowed; label: string }[] = [
  { key: "solar", label: "Solar" },
  { key: "wind", label: "Wind" },
  { key: "storage", label: "Storage" },
];

export function PlanBar({ mentor }: { mentor: MentorPlan }) {
  const { request, solved, solving, offline } = mentor;
  const litWeight = useLit("weight");
  const price = Math.round(impliedCarbonPrice(request.weight) / 10) * 10;
  const year = solved?.plan.dispatch.optimized[0]?.timestamp.slice(0, 4);
  const status = offline
    ? "Answering from this plan's saved figures."
    : solving || !solved
      ? `Solving ${request.region} in your browser…`
      : `Solved in your browser in ${fmt.int(Math.max(1, solved.plan.solver.solveMs))} ms: ${fmt.int(solved.plan.solver.variables)} variables, ${year} weather.`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="flex items-center gap-2">
          <label htmlFor="mentor-region" className="sr-only">Region</label>
          <Select value={request.region} onValueChange={mentor.setRegion}>
            <SelectTrigger id="mentor-region" data-testid="select-mentor-region"
              className="h-9 w-auto min-w-[188px] gap-2 rounded-full border-hairline-strong bg-[rgb(255_255_255/0.05)] px-4 text-[13.5px] focus:ring-offset-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {REGIONS.map((r) => <SelectItem key={r.name} value={r.name}>{r.name}, {r.state}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        <div className={cn("flex min-w-[260px] flex-1 items-center gap-3 rounded-full px-1 py-1", litRing(litWeight))}>
          <span className="shrink-0 text-[12.5px] text-text-secondary" aria-hidden>Cut CO₂</span>
          <Slider value={[request.weight]} min={0} max={1} step={0.05} onValueChange={(v) => mentor.setWeight(v[0])}
            aria-label="Cost weight: 0 cuts CO₂ only, 1 cuts cost only"
            className="min-w-[90px] flex-1" data-testid="slider-mentor-weight" />
          <span className="shrink-0 text-[12.5px] text-text-secondary" aria-hidden>Cut cost</span>
        </div>

        <div role="group" aria-label="May build" className="flex items-center gap-1">
          {TECHS.map((t) => {
            const on = request.allowed[t.key];
            return (
              <button key={t.key} type="button" aria-pressed={on}
                onClick={() => mentor.setAllowed({ ...request.allowed, [t.key]: !on })}
                className={cn("h-8 rounded-full border px-3 text-[12.5px] transition-colors duration-150",
                  on ? "border-hairline-strong bg-[rgb(255_255_255/0.08)] text-foreground" : "border-hairline text-muted-foreground line-through decoration-[rgb(255_255_255/0.35)] hover:text-text-secondary")}>
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Two lines whatever the status says, so the conversation below does not move when solving ends */}
      <div className="grid gap-y-1 text-[12.5px] text-muted-foreground">
        <p className="tabular" role="status" aria-live="polite">{status}</p>
        <p className="tabular">
          Cost weight {request.weight.toFixed(2)}, so CO₂ is priced at{" "}
          <span className="text-foreground"><Odometer value={price} format={(v) => `${fmt.rs(v)} a tonne`} /></span>
        </p>
      </div>
    </div>
  );
}
