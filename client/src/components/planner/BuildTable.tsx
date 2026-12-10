import type { PlanResult } from "@shared/model/planner";
import { PLAN_COLORS, fmt } from "@/lib/energy";
import { Odometer } from "@/components/ui/odometer";

/** What to build, optimised against the rule of thumb, as paired bars on one scale per unit. */
export default function BuildTable({ plan }: { plan: PlanResult }) {
  const o = plan.plan.optimized;
  const b = plan.plan.baseline;
  const e = plan.region.existing;
  const hours = o.batteryMW > 0 ? o.batteryMWh / o.batteryMW : 0;
  const rows = [
    { label: "New solar", unit: "MW", o: o.newSolarMW, b: b.newSolarMW, today: e.solarMW },
    { label: "New wind", unit: "MW", o: o.newWindMW, b: b.newWindMW, today: e.windMW },
    { label: "Battery energy", unit: "MWh", o: o.batteryMWh, b: b.batteryMWh, today: 0 },
    { label: "Battery power", unit: "MW", o: o.batteryMW, b: b.batteryMW, today: 0 },
  ];
  const maxMW = Math.max(1, ...rows.filter((r) => r.unit === "MW").flatMap((r) => [r.o, r.b]));
  const maxMWh = Math.max(1, ...rows.filter((r) => r.unit === "MWh").flatMap((r) => [r.o, r.b]));
  const bar = (v: number, unit: string) => Math.max(0, v / (unit === "MWh" ? maxMWh : maxMW));
  return (
    <section className="min-w-0" aria-labelledby="build-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="build-title" className="text-[17px]">What to build</h2>
        <span className="flex gap-3.5 text-[12px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px]" style={{ background: PLAN_COLORS.optimized }} />Optimised</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px]" style={{ background: PLAN_COLORS.baseline }} />Rule of thumb</span>
        </span>
      </div>
      <p className="text-[13px] text-muted-foreground">On top of what the region has today</p>
      <ul className="mt-4 space-y-4">
        {rows.map((r) => (
          <li key={r.label}>
            <div className="flex items-baseline justify-between gap-3 text-[14px]">
              <span>{r.label} <span className="text-[12px] text-muted-foreground">{r.unit}{r.today > 0 ? `, ${fmt.int(r.today)} today` : ""}</span></span>
              <span className="text-[17px] font-light"><Odometer value={Math.round(r.o)} format={fmt.int} /></span>
            </div>
            <div className="mt-1.5 space-y-1" aria-hidden>
              {[{ v: r.o, c: PLAN_COLORS.optimized }, { v: r.b, c: PLAN_COLORS.baseline }].map((x, i) => (
                <div key={i} className="h-1.5 overflow-hidden rounded-full bg-[rgb(255_255_255/0.05)]">
                  <div className="h-full w-full origin-left rounded-full transition-transform duration-300"
                    style={{ background: x.c, transform: `scaleX(${bar(x.v, r.unit)})`, transitionTimingFunction: "cubic-bezier(0.77,0,0.175,1)" }} />
                </div>
              ))}
            </div>
            <p className="mt-1 text-right text-[12px] text-muted-foreground tabular">rule of thumb {fmt.int(r.b)}</p>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-[13px] leading-5 text-text-secondary">
        {o.batteryMWh > 1
          ? `The battery stores ${hours.toFixed(1)} hours at full power. The rule of thumb ranks technologies by levelised cost alone, which gives storage no value, so it builds none.`
          : "No battery is worth building at this weighting."}
      </p>
    </section>
  );
}
