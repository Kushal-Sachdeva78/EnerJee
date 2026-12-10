import { useEffect, useMemo, useState } from "react";
import { DrawCheck } from "@/components/ui/draw-check";
import { fmt } from "@/lib/energy";
import { prefersReducedMotion } from "@/lib/motion";
import type { ScenarioResult } from "@/lib/solver";
import { checkPlan } from "./derive";

const small = (mw: number) => (mw < 0.001 ? "under 0.001" : mw.toFixed(3));
const pct = (share: number) => `${Math.round(100 * share)}%`;

/**
 * The changed plan's constraints, measured on every modelled hour of its own dispatch. The checks draw
 * themselves, one after another, each time a new plan arrives; a cross shows if one ever fails.
 */
export function CityChecks({ result }: { result: ScenarioResult }) {
  const c = useMemo(() => checkPlan(result.after, result.series, result.region), [result]);
  const items = [
    { ok: c.balance.ok, title: `The changed demand is met in all ${fmt.int(c.hours)} modelled hours`, value: `largest gap ${small(c.balance.worstGapMW)} MW` },
    {
      ok: c.battery.ok,
      title: "The battery stays between empty and full, and its energy adds up from hour to hour",
      value: c.battery.built ? `up to ${pct(c.battery.maxSocMWh / c.battery.capacityMWh)} of ${fmt.int(c.battery.capacityMWh)} MWh` : "no battery built",
    },
    { ok: c.imports.ok, title: `Imports stay within the ${fmt.int(c.imports.limitMW)} MW connection`, value: `peak ${fmt.int(c.imports.peakMW)} MW` },
    { ok: c.weather.ok, title: "Solar and wind never run above what the weather allows", value: `largest excess ${small(c.weather.worstExcessMW)} MW` },
    {
      ok: c.build.ok,
      title: "New building stays within the region's limits",
      value: `solar ${pct(c.build.solarShare)}, wind ${pct(c.build.windShare)}, battery ${pct(c.build.batteryShare)}`,
    },
    {
      ok: c.balance.backupHours === 0,
      title: c.balance.backupHours === 0 ? "No diesel backup is needed" : "Diesel backup is needed in some hours",
      value: `${fmt.int(c.balance.backupHours)} hour${c.balance.backupHours === 1 ? "" : "s"} of backup`,
    },
    {
      ok: /optimal/i.test(result.after.solver.status),
      title: "HiGHS proved the plan optimal",
      value: `${fmt.int(result.after.solver.variables)} variables, ${fmt.int(result.after.solver.constraints)} constraints`,
    },
  ];

  // Each new plan is checked again: the marks clear, then draw in order.
  const [drawn, setDrawn] = useState(0);
  useEffect(() => {
    setDrawn(0);
    if (prefersReducedMotion()) { setDrawn(items.length); return; }
    const timers: number[] = [];
    for (let i = 1; i <= items.length; i++) timers.push(window.setTimeout(() => setDrawn(i), 90 + i * 70));
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  const passed = items.filter((i) => i.ok).length;
  return (
    <section aria-labelledby="checks-title" className="min-w-0">
      <h2 id="checks-title" className="text-[20px] font-light tracking-[-0.01em]">Checked on every hour</h2>
      <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
        Measured on the changed plan's own hourly rows, each time it is solved. {passed} of {items.length} hold.
      </p>
      <ul className="mt-3 divide-y divide-[var(--hairline)]">
        {items.map((it, i) => (
          <li key={it.title} className="flex items-start gap-3 py-2.5">
            <DrawCheck progress={i < drawn ? 1 : 0} ok={it.ok} size={20} className="mt-0.5" />
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] leading-5">{it.title}</span>
              <span className="block text-[12px] leading-4 text-muted-foreground tabular">{it.value}</span>
            </span>
            <span className="sr-only">{it.ok ? "Holds." : "Does not hold."}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
