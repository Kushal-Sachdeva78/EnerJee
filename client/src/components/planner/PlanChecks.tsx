import { useEffect, useMemo, useState } from "react";
import type { PlanResult } from "@shared/model/planner";
import { DrawCheck } from "@/components/ui/draw-check";
import { fmt } from "@/lib/energy";

/**
 * The plan's constraints, measured on every modelled hour of the plan on screen. Each check draws
 * itself when a new plan arrives; a cross shows if one ever fails.
 */
export default function PlanChecks({ plan }: { plan: PlanResult }) {
  const checks = useMemo(() => {
    const rows = plan.dispatch.optimized;
    const cap = plan.plan.optimized;
    let gap = 0, minSoc = Infinity, maxSoc = -Infinity, peak = 0, backupHours = 0;
    for (const r of rows) {
      const supply = r.solar + r.wind + r.hydro + r.grid + r.batteryDischarge + r.backup;
      gap = Math.max(gap, Math.abs(supply - r.batteryCharge - r.demand));
      minSoc = Math.min(minSoc, r.soc);
      maxSoc = Math.max(maxSoc, r.soc);
      peak = Math.max(peak, r.grid);
      if (r.backup > 0.5) backupHours++;
    }
    const tol = 1e-3;
    return [
      { ok: gap < 0.5, title: `Demand met in all ${fmt.int(rows.length)} modelled hours`, value: `largest gap ${gap < 0.001 ? "under 0.001" : gap.toFixed(3)} MW` },
      { ok: minSoc >= -tol && maxSoc <= cap.batteryMWh + tol, title: "Battery stays between empty and full", value: cap.batteryMWh > 1 ? `${Math.round((100 * Math.max(0, minSoc)) / cap.batteryMWh)} to ${Math.round((100 * maxSoc) / cap.batteryMWh)}% of ${fmt.int(cap.batteryMWh)} MWh` : "no battery built" },
      { ok: peak <= plan.region.gridImportLimitMW + tol, title: `Imports within the ${fmt.int(plan.region.gridImportLimitMW)} MW connection`, value: `peak ${fmt.int(peak)} MW` },
      { ok: backupHours === 0, title: "No diesel backup needed", value: `${backupHours} hour${backupHours === 1 ? "" : "s"} of backup` },
      { ok: /optimal/i.test(plan.solver.status), title: "HiGHS proved the plan optimal", value: `${fmt.int(plan.solver.variables)} variables` },
    ];
  }, [plan]);

  // Draw once per region: re-drawing on every slider step would be noise.
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    setDrawn(false);
    const t = requestAnimationFrame(() => requestAnimationFrame(() => setDrawn(true)));
    return () => cancelAnimationFrame(t);
  }, [plan.region.name]);

  return (
    <section aria-labelledby="checks-heading" className="min-w-0">
      <h2 id="checks-heading" className="text-[17px]">Checked on every hour</h2>
      <p className="text-[13px] text-muted-foreground">Measured on this plan, as it stands</p>
      <ul className="mt-3 divide-y divide-[var(--hairline)]">
        {checks.map((c, i) => (
          <li key={c.title} className="flex items-center gap-3 py-2.5">
            <span style={{ transitionDelay: `${i * 60}ms` }} className="contents">
              <DrawCheck progress={drawn ? 1 : 0} ok={c.ok} size={20} />
            </span>
            <span className="flex-1 text-[14px] leading-5">{c.title}</span>
            <span className="text-right text-[12px] text-muted-foreground tabular">{c.value}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
